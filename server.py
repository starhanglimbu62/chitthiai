"""
server.py — ChitthiAI HTTP layer.

Wires together:
  engine.py     — detection / teach / drill logic, provider-agnostic
  grounding.py  — Nepal-first red flags, channel biases, mock messages
  guardrails.py — input injection guard + output guard
  heuristic.py  — deterministic shared rule scorer (rules.json)

Serves the web UI, the demo inbox, and the JSON API that the Chrome
extension calls from inside Gmail / WhatsApp Web.

Run:  uvicorn server:app --host 127.0.0.1 --port 8000
"""

import logging
import os
import time
from collections import deque
from functools import lru_cache
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, field_validator

import engine
import grounding
import guardrails
import heuristic

HERE = Path(__file__).parent
load_dotenv(HERE / ".env")

app = FastAPI(
    title="ChitthiAI",
    version="2.0.0",
    docs_url=None,
    redoc_url=None,
)
app.mount(
    "/static",
    StaticFiles(directory=HERE / "static"),
    name="static",
)

# The extension calls this API from mail.google.com / web.whatsapp.com /
# chrome-extension:// origins. No cookies or credentials are ever used.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        origin.strip()
        for origin in os.getenv("CHITTHIAI_CORS_ORIGINS", "*").split(",")
        if origin.strip()
    ],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

MAX_REQUEST_BYTES = 64 * 1024
RATE_WINDOW_SECONDS = 60
RATE_LIMIT_PER_WINDOW = 60
RATE_LIMITED_PATHS = {"/analyze", "/drill"}
NO_STORE_PATHS = {"/analyze", "/drill", "/health"}
_request_times: dict[tuple[str, str], deque] = {}


def _set_security_headers(response, path: str) -> None:
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    if path in NO_STORE_PATHS:
        response.headers["Cache-Control"] = "no-store"
    if path in {"/", "/inbox"}:
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self'; "
            "img-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'"
        )


@app.middleware("http")
async def request_guards(request: Request, call_next):
    path = request.url.path
    content_length = request.headers.get("content-length")
    if content_length:
        try:
            if int(content_length) > MAX_REQUEST_BYTES:
                resp = JSONResponse(
                    status_code=413,
                    content={"error": "Request body too large."},
                )
                _set_security_headers(resp, path)
                return resp
        except ValueError:
            resp = JSONResponse(status_code=400, content={"error": "Invalid request body."})
            _set_security_headers(resp, path)
            return resp

    if path in RATE_LIMITED_PATHS:
        client = request.client.host if request.client else "unknown"
        key = (client, path)
        now = time.monotonic()
        times = _request_times.setdefault(key, deque())
        while times and now - times[0] > RATE_WINDOW_SECONDS:
            times.popleft()
        if len(times) >= RATE_LIMIT_PER_WINDOW:
            resp = JSONResponse(
                status_code=429,
                content={"error": "Too many requests. Please wait before trying again."},
                headers={"Retry-After": str(RATE_WINDOW_SECONDS)},
            )
            _set_security_headers(resp, path)
            return resp
        times.append(now)
        if len(_request_times) > 200:
            stale = []
            for bucket_key, dq in _request_times.items():
                while dq and now - dq[0] > RATE_WINDOW_SECONDS:
                    dq.popleft()
                if not dq:
                    stale.append(bucket_key)
            for bucket_key in stale:
                _request_times.pop(bucket_key, None)

    response = await call_next(request)
    _set_security_headers(response, path)
    return response


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError):
    safe_details = []
    for error in exc.errors():
        safe_details.append({
            "type": error.get("type"),
            "location": error.get("loc", []),
            "message": error.get("msg"),
        })
    return JSONResponse(
        status_code=422,
        content={"error": "Invalid request.", "details": safe_details},
    )

# ---------------------------------------------------------------------------
# Multi-provider LLM — Groq primary, Gemini fallback, OpenAI last.
# engine.py only ever sees a plain (system, user) -> str callable.
# Total provider wall time per request is bounded by TOTAL_LLM_BUDGET_SECONDS.
# ---------------------------------------------------------------------------

GROQ_MODEL = os.getenv("CHITTHIAI_GROQ_MODEL", "llama-3.1-8b-instant")
GEMINI_MODEL = os.getenv("CHITTHIAI_GEMINI_MODEL", "gemini-2.0-flash")
OPENAI_MODEL = os.getenv("CHITTHIAI_OPENAI_MODEL", "gpt-4o-mini")
TOTAL_LLM_BUDGET_SECONDS = 15.0
PER_PROVIDER_TIMEOUT_SECONDS = 8.0

logger = logging.getLogger("chitthiai")


@lru_cache(maxsize=4)
def _groq_client(api_key: str):
    from groq import Groq

    return Groq(api_key=api_key)


@lru_cache(maxsize=4)
def _openai_client(api_key: str):
    from openai import OpenAI

    return OpenAI(api_key=api_key)


@lru_cache(maxsize=16)
def _gemini_model(api_key: str, system: str):
    import google.generativeai as genai

    genai.configure(api_key=api_key)
    return genai.GenerativeModel(GEMINI_MODEL, system_instruction=system)


def _groq(system: str, user: str, timeout: float) -> str:
    client = _groq_client(os.environ["GROQ_API_KEY"])
    resp = client.chat.completions.create(
        model=GROQ_MODEL,
        messages=[{"role": "system", "content": system},
                  {"role": "user", "content": user}],
        temperature=0,
        max_tokens=1200,
        response_format={"type": "json_object"},
        timeout=timeout,
    )
    return resp.choices[0].message.content


def _gemini(system: str, user: str, timeout: float) -> str:
    model = _gemini_model(os.environ["GEMINI_API_KEY"], system)
    resp = model.generate_content(
        user,
        generation_config={"temperature": 0, "response_mime_type": "application/json"},
        request_options={"timeout": timeout},
    )
    return resp.text


def _openai(system: str, user: str, timeout: float) -> str:
    client = _openai_client(os.environ["OPENAI_API_KEY"])
    resp = client.chat.completions.create(
        model=OPENAI_MODEL,
        messages=[{"role": "system", "content": system},
                  {"role": "user", "content": user}],
        temperature=0,
        response_format={"type": "json_object"},
        timeout=timeout,
    )
    return resp.choices[0].message.content


_PROVIDERS = [("groq", "GROQ_API_KEY", _groq),
              ("gemini", "GEMINI_API_KEY", _gemini),
              ("openai", "OPENAI_API_KEY", _openai)]


def llm_fn(system: str, user: str, meta: dict | None = None) -> str:
    """Try each configured provider in order within a 15s total time budget."""
    deadline = time.monotonic() + TOTAL_LLM_BUDGET_SECONDS
    tried = []
    for name, env_key, fn in _PROVIDERS:
        if not os.getenv(env_key):
            continue
        remaining = deadline - time.monotonic()
        if remaining <= 0.5:
            break
        tried.append(name)
        timeout = min(PER_PROVIDER_TIMEOUT_SECONDS, remaining)
        try:
            out = fn(system, user, timeout)
            if meta is not None:
                meta["provider"] = name
            return out
        except Exception as exc:
            # Log provider name and error type only — never log message text.
            logger.warning("LLM provider %s failed (%s)", name, type(exc).__name__)
    raise RuntimeError(
        "all configured providers failed"
        if tried
        else "no LLM API key configured"
    )


# ---------------------------------------------------------------------------
# Request models
# ---------------------------------------------------------------------------

class AnalyzeIn(BaseModel):
    message: str = Field(min_length=1, max_length=5000)
    channel: Literal["email", "sms", "whatsapp"] = "sms"

    @field_validator("message")
    @classmethod
    def message_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message must not be blank.")
        return value


class DrillIn(BaseModel):
    message: str = Field(min_length=1, max_length=5000)
    channel: Literal["email", "sms", "whatsapp"] = "sms"
    n: int = Field(default=3, ge=1, le=6)

    @field_validator("message")
    @classmethod
    def message_must_not_be_blank(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message must not be blank.")
        return value


# ---------------------------------------------------------------------------
# Static pages
# ---------------------------------------------------------------------------

@app.get("/")
def home() -> FileResponse:
    return FileResponse(HERE / "index.html")


@app.get("/inbox")
def demo_inbox() -> FileResponse:
    return FileResponse(HERE / "demo-inbox.html")


@app.get("/rules.js", include_in_schema=False)
def shared_rules_js() -> FileResponse:
    return FileResponse(HERE / "extension" / "rules.js", media_type="application/javascript")


@app.get("/health")
def health() -> dict:
    configured = [n for n, k, _ in _PROVIDERS if os.getenv(k)]
    return {
        "status": "ok",
        "service": "chitthiai",
        "providers": configured,
        "fallback": "heuristic",
    }


# ---------------------------------------------------------------------------
# API
# ---------------------------------------------------------------------------

@app.post("/analyze")
def analyze(body: AnalyzeIn):
    guard = guardrails.guard_input(body.message)
    if not guard["ok"]:
        return JSONResponse(status_code=400, content={"error": guard["error"]})

    # Original message text with only zero-width characters removed. Never
    # redact spans out of it — offsets and rules run on this exact string.
    text = guard["clean_text"]
    t0 = time.time()
    rule = heuristic.analyze(text, body.channel)
    meta: dict = {}

    analysis = engine.analyze_message(
        text, body.channel, llm_fn=lambda s, u: llm_fn(s, u, meta)
    )
    latency_ms = int((time.time() - t0) * 1000)

    if analysis.get("_fallback"):
        # Offline / LLM unavailable: deterministic rules are the full result.
        analysis = rule
        provider = "heuristic"
    else:
        # Code owns score and label. Never lower a risky verdict (AI or rules)
        # down to Safe: take the higher signal and merge locatable flags.
        ai_score = analysis.get("risk_score", 0)
        analysis["risk_score"] = max(ai_score, rule["risk_score"])

        flags = list(analysis.get("flags") or [])
        seen = {f["phrase"].lower() for f in flags if isinstance(f, dict)}
        for f in rule["flags"]:
            if f["phrase"].lower() not in seen:
                flags.append(f)
                seen.add(f["phrase"].lower())
        analysis["flags"] = flags
        if analysis["risk_score"] <= rule["risk_score"]:
            analysis["score_breakdown"] = rule.get("score_breakdown", [])
        provider = meta.get("provider", "groq")

    analysis = guardrails.guard_output(analysis, guard)

    # Locate non-overlapping spans once, then build flags and highlights from
    # that SAME list so their counts and order can never disagree.
    teach = engine.build_teach_layer(analysis, text)
    highlighted = teach["highlighted_flags"]
    analysis["flags"] = [
        {k: h[k] for k in ("phrase", "category", "severity", "why")}
        for h in highlighted
    ]

    return {
        **analysis,
        "message_examined": text,
        "highlighted_flags": highlighted,
        "teach_tips": teach["teach_tips"],
        "category_colors": grounding.CATEGORY_COLORS,
        "provider": provider,
        "latency_ms": latency_ms,
    }


@app.post("/drill")
def drill(body: DrillIn):
    guard = guardrails.guard_input(body.message)
    if not guard["ok"]:
        return JSONResponse(status_code=400, content={"error": guard["error"]})
    return engine.generate_drill(guard["clean_text"], body.channel, body.n, llm_fn=llm_fn)
