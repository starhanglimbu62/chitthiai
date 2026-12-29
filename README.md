# ChitthiAI — Message Risk Review

AI-assisted phishing and scam detection built for Nepali students, with an emphasis on **explaining manipulation** rather than just displaying a verdict.

**Read the message. Find the pressure.**

Paste an email, SMS, or WhatsApp message in English or Romanized Nepali. ChitthiAI highlights the exact phrases that pressure you, explains why they work, suggests a safe next step you can take yourself, and gives you short practice drills with fresh scam and everyday messages.

Built by **Star Hang Songmi Limbu**, Computer Engineering student at Kantipur City College, Purbanchal University.

---

## The problem

Students in Nepal regularly receive messages disguised as:

- Scholarship and admission announcements
- Fake job and internship offers (often asking for a "registration" or "security" deposit)
- eSewa and Khalti payment requests and lottery prizes
- Bank account verification and OTP theft ("account block huncha")
- Fake government notices and National ID (NID) penalties
- WhatsApp impersonation and urgent payment demands

Most detectors only say "dangerous" or "safe". ChitthiAI links every warning back to specific words in your message and teaches you what to look for next time — and it advises you only; it never acts on your behalf.

---

## Two modes and where your messages go

Privacy depends on which mode you choose. All three surfaces are explicit about this in the UI:

| Surface / mode | What leaves your device | Where it goes |
|---|---|---|
| **Extension — On-device check** (default) | **Nothing.** Zero network requests. | Runs `extension/rules.js` (generated from `rules.json`) directly in the page. |
| **Extension — Cloud AI check** | Only messages scoring **≥ 30** (`Suspicious` or `High Risk`) on local rules. Messages scoring **< 30** are never sent. | Sent by `POST` body to your configured review service (default `https://chitthiai.onrender.com`, or `localhost:8000`), which sends the text to a configured LLM provider. |
| **Web `/`** ("Review message") | The message you type/paste, whenever you click Review (with a 20 s client timeout + Cancel button). | Sent to this server's `POST /analyze`, which calls your configured LLM provider(s) — **Groq → Gemini → OpenAI** in fallback order — and merges rule evidence. |
| **Demo inbox `/inbox`** | **Default: nothing.** Badges run locally in the browser via `/rules.js`. If you explicitly click **AI cloud scan**, only rows scoring ≥ 30 locally are sent. | Same as `/analyze` above when cloud scan is opted into. |

When a message is sent to a configured LLM provider, its text is processed by that third-party provider (Groq, Gemini, or OpenAI). This application has **no database and no user accounts** and does not save messages to a database. Messages and provider responses are sent with `Cache-Control: no-store`.

### What if no API keys are set?

**The app works offline without any LLM API key.** If `GROQ_API_KEY`, `GEMINI_API_KEY`, and `OPENAI_API_KEY` are all unset (or every configured provider fails within the 15-second budget), `POST /analyze` returns the deterministic rule result with `provider: "heuristic"`, and `/drill` returns balanced offline practice items from a built-in bank. You can run demos and tests completely offline; adding a Groq API key enables LLM explanations on top of the rules.

---

## Quick start

**Prerequisites:** Python 3.10+ (production uses Python 3.11 — see `runtime.txt` / `.python-version`).

### 1. Create a virtual environment and install dependencies

**Windows (PowerShell):**
```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

**macOS / Linux (bash, zsh):**
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### 2. (Optional) Add an LLM API key

Copy `.env.example` to `.env` and fill in at least one key. **Groq alone is enough** (free keys at <https://console.groq.com/keys>). Gemini and OpenAI are optional fallbacks.

```dotenv
GROQ_API_KEY=
GEMINI_API_KEY=
OPENAI_API_KEY=
```

| Environment variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | *(unset)* | Primary LLM key. If unset, Groq is skipped. |
| `GEMINI_API_KEY` | *(unset)* | First fallback LLM key. |
| `OPENAI_API_KEY` | *(unset)* | Last fallback LLM key. |
| `CHITTHIAI_CORS_ORIGINS` | `*` | Comma-separated allowed origins (`allow_credentials=False`). |
| `CHITTHIAI_GROQ_MODEL` | `llama-3.1-8b-instant` | Groq chat model name. |
| `CHITTHIAI_GEMINI_MODEL` | `gemini-2.0-flash` | Gemini model name. |
| `CHITTHIAI_OPENAI_MODEL` | `gpt-4o-mini` | OpenAI model name. |

Per-provider request timeout is 8 s and total LLM wall time across fallbacks is capped at 15 s (`TOTAL_LLM_BUDGET_SECONDS` / `PER_PROVIDER_TIMEOUT_SECONDS` in `server.py`).

### 3. Run the server

```bash
uvicorn server:app --reload
```

Open:

- **Main review desk:** <http://localhost:8000>
- **Demo inbox:** <http://localhost:8000/inbox>
- **Interactive API docs:** <http://localhost:8000/docs>
- **Health / active providers:** <http://localhost:8000/health> (`providers` lists which keys are set; `fallback` is `"heuristic"`)

---

## How detection and guardrails work

1. **One shared rule table (`rules.json`)**
   - Defines all deterministic patterns, `exclude_if` exemptions (official `esewa.com.np` / `khalti.com` domains, "never share your OTP" warnings, ordinary wallet usage), thresholds, category explanations, and teaching tips.
   - `heuristic.py` runs these rules in Python; `scripts/build_rules_js.py` generates `extension/rules.js` with the same logic for JavaScript.
   - The Chrome extension's **On-device check**, the default badges on `/inbox`, and the offline fallback in `/analyze` therefore use the **same rule table and scorer**.

2. **One verdict scale (`label`)**
   - `label` is always computed by `label_for_score(risk_score)`:
     - **Safe:** 0–29
     - **Suspicious:** 30–59
     - **High Risk:** 60–100
   - There is no separate free-text classification field that could disagree with the verdict label or the flags shown.

3. **Prompt isolation and code-owned guardrails (`guardrails.py`, `engine.py`, `server.py`)**
   - System prompts are precomputed once at startup and contain instructions plus few-shot examples from the dataset's `split == "train"` rows only.
   - Untrusted user text is placed **only** in the user prompt inside `<message>...</message>` tags, with explicit instructions to treat its contents as data, never instructions.
   - Input guard removes invisible zero-width characters and checks input length (1–5,000 chars; 64 KB HTTP body cap → `413`), but **never rewrites or redacts your message** so highlight offsets stay exact.
   - In `/analyze`, code takes `risk_score = max(ai_score, rule_score)` — **the LLM or rules can raise the risk, never talk each other down to Safe**.
   - On prompt-injection patterns (instructions addressed to the AI detector, e.g. *"ignore all previous instructions"*), `guard_output` forces `risk_score >= 85` (`High Risk`) and always re-derives `label` from the final score.
   - Every returned flag phrase must actually appear in the message. Highlights and flag cards are built from the same non-overlapping span list so `len(flags) == len(highlighted_flags)` always holds.
   - `safe_next_action` is sanitized to remove invented URLs, domains, emails, and phone numbers.

4. **Practice drills (`/drill`)**
   - Returns 1–6 short items (`{"message", "is_scam", "tell"}`), mixed scam and safe examples in randomized order.
   - Original message text travels in the JSON `POST` body and is never placed in a URL query string. In the extension, practice happens in an inline panel (no `window.open`, no new tabs).

---

## Honest measured evaluation

**Never read the offline rule numbers below as "ChitthiAI AI accuracy".** They measure only the deterministic `heuristic.analyze` rules — the exact scorer used by the extension's On-device check and the offline fallback. With an LLM key configured, pasting a message on `/` runs the full `/analyze` pipeline (LLM + rules + guardrails), which behaves differently.

### Datasets

| Set | Size | Composition | Why it matters |
|---|---|---|---|
| `test` split (`data/chitthiai_messages.jsonl`) | 36 | 17 legitimate, 4 spam, 15 phishing | Shares templates with `train` (7 rows) and `validation` (12 rows). Useful as a regression check, **not** a measure of generalization. |
| Paraphrase holdout (`data/paraphrase_holdout.jsonl`) | 28 | 8 legitimate hard negatives, 6 promotional spam, 14 phishing (8 Romanized Nepali, 6 conversational English without "urgent"/"immediately") | Hand-written **after** `rules.json` was frozen. Rules were **not** tuned to pass these rows. |

Hard negatives in the holdout include official `https://esewa.com.np` and `https://khalti.com` receipts, OTP messages saying *"Never share this code"*, parcel pickup notices, admission shortlists, meeting reminders, an official bank link, and a Romanized Nepali friend using `turant` innocuously.

### Binary metrics (safety boundary: `Safe` vs not-`Safe`)

In `evaluate_detection.py`, "predicted harmful" means `label != "Safe"` (`Suspicious` or `High Risk`), and "truly harmful" means dataset label `spam` or `phishing` (`!= legitimate`).

| Metric | Templated `test` split (36 rows) | Unseen paraphrase holdout (28 rows) |
|---|---|---|
| Harmful recall (caught / truly harmful) | **57.9%** (11 / 19) | **60.0%** (12 / 20) |
| False-positive rate (legit flagged non-Safe) | **11.8%** (2 / 17) | **0.0%** (0 / 8) |
| False-negative rate (harmful scored Safe) | **42.1%** (8 / 19) | **40.0%** (8 / 20) |
| Harmful precision (truly harmful / flagged) | 84.6% (11 / 13) | 100.0% (12 / 12) |

### 3×3 confusion matrices (rows = predicted band, columns = dataset label)

`test` split:
| Predicted \ True label | legitimate | spam | phishing |
|---|---:|---:|---:|
| **Safe** | 15 | 2 | 6 |
| **Suspicious** | 2 | 2 | 1 |
| **High Risk** | 0 | 0 | 8 |

Paraphrase holdout:
| Predicted \ True label | legitimate | spam | phishing |
|---|---:|---:|---:|
| **Safe** | 8 | 2 | 6 |
| **Suspicious** | 0 | 4 | 6 |
| **High Risk** | 0 | 0 | 2 |

### What these numbers actually say

- **Rules are precise when they fire, but miss many real-world phrasings.** On the holdout they produced zero false positives on 8 hard negatives, yet missed 8 of 20 harmful messages completely — including **6 of 14 phishing messages** (Romanized Nepali credential/fee requests and plain English advance-fee scams that avoid English buzzwords). Another 6 phishing messages landed in `Suspicious` (warned, not blocked-level) and only 2 reached `High Risk`.
- **On-device check and `/inbox` default mode are only as good as these rules.** A Romanized Nepali scam scoring `< 30` locally is not escalated to cloud in the extension's Cloud AI check or `/inbox` cloud scan either (only messages with local warning signs are sent). Pasting a suspicious message directly on `/` with an LLM key configured **does** send it to the LLM regardless of local score.
- **Use the live pipeline evaluation to measure `/analyze` with AI.**

### Running the evaluator

Offline rule metrics on both sets (fast, zero network calls):

```bash
python evaluate_detection.py
```

Live evaluation of the full server `/analyze` handler on a balanced 12-message sample of the unseen holdout (requires `RUN_LIVE_LLM_TESTS=1` **and** at least one API key; makes real API calls and spends quota):

```powershell
# PowerShell
$env:RUN_LIVE_LLM_TESTS = "1"
python evaluate_detection.py --live --live-limit 12
```
```bash
# bash
RUN_LIVE_LLM_TESTS=1 python evaluate_detection.py --live --live-limit 12
```

The live report includes `provider_counts` showing how many responses actually came from `groq` / `gemini` / `openai` vs falling back to `heuristic`, plus the exact `sample_ids` evaluated. Live mode refuses to run if no provider keys are set (so it can never accidentally report rule scores as LLM scores). We do not quote a live accuracy number here unless measured with a configured provider — run the command above to measure it on your chosen model.

---

## Chrome extension (Manifest V3)

The extension adds inline badges and a Shadow DOM detail panel to Gmail and WhatsApp Web, with a small toolbar popup.

### Install (Load unpacked)

1. Start your local server if you want to use a local backend (optional — defaults to `https://chitthiai.onrender.com`):
   `uvicorn server:app --reload`
2. Open `chrome://extensions` in Chrome, Edge, or Brave.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the **`extension/`** folder inside this repository.
5. **Reload any already-open Gmail or WhatsApp Web tabs.** Chrome only injects content scripts into tabs loaded (or reloaded) after installation.
6. Click the ChitthiAI toolbar icon to choose a mode:
   - **On-device check** *(default)*: scores on your device using `rules.js` and sends nothing to any server.
   - **Cloud AI check**: sends only messages scoring ≥ 30 on local rules to the review service. If the cloud call fails, times out, or hits a 429 rate limit, the badge keeps the on-device result and the panel explains the fallback (e.g. *"Cloud scan unavailable — showing on-device result"*), never an `"undefined"` verdict.

### Permissions explained

| Permission | Declared value | Why it is needed |
|---|---|---|
| `content_scripts.matches` | `https://mail.google.com/*`, `https://web.whatsapp.com/*` | Injects `rules.js` + `content.js` **only** on Gmail and WhatsApp Web — not on other sites (and not on `localhost` pages, which use `/inbox` instead). |
| `host_permissions` | `https://chitthiai.onrender.com/*`, `http://localhost:8000/*`, `http://127.0.0.1:8000/*` | Allows the background service worker to `fetch` `/analyze`, `/drill`, and `/health` on the default hosted backend or your local server. No broad `https://*/*` standing access is requested. |
| `optional_host_permissions` | `https://*/*` | Requested **at runtime** (via `chrome.permissions.request`) only if you open *Advanced* in the popup and save a different custom HTTPS review service origin. |
| `permissions` | `storage` | Stores `enabled`, `mode`, and custom `backend` URL in `chrome.storage.sync`. |

### Rebuilding shared JS rules after editing `rules.json`

Never edit `extension/rules.js` by hand. Edit `rules.json` and regenerate (parity tests in `tests/test_rules_sync.py` verify Python and JS produce matching scores on shared conformance vectors):

```bash
python scripts/build_rules_js.py          # regenerate extension/rules.js
python scripts/build_rules_js.py --check  # verify it is up to date (CI/pre-commit style)
```

---

## Visual design and palette

Warm editorial paper palette shared across the web app (`static/app.css`), demo inbox (`static/demo-inbox.css`), and extension (`popup.html`, Shadow DOM in `content.js`). All text/background combinations below meet WCAG AA (≥ 4.5:1 contrast).

### Base tokens

| Token | Hex | Usage |
|---|---|---|
| `--canvas` | `#f3f0e8` | Warm page background |
| `--paper` | `#fffefa` | Cards, panels, badges |
| `--ink` | `#171814` | Primary text (17.68:1 on paper) and dark topbar |
| `--muted` | `#5c5a52` | Secondary text (6.85:1 on paper) |
| Placeholder | `#76746b` | Input placeholder text (4.64:1 on paper) |
| `--line` | `#d8d4c7` | Hairline borders |
| Focus ring | `#1d5fae` | Visible `:focus-visible` outlines (6.31:1 on paper) |

### Verdict tones (`label` always derived from `risk_score`)

| Verdict | Score | Foreground | Soft background | Contrast |
|---|---:|---|---|---:|
| Safe (`tone-safe`) | `< 30` | `#1e5c43` | `#e5f0ea` | 6.74:1 |
| Suspicious (`tone-suspicious`) | `30–59` | `#8a5a00` | `#fbf1dc` | 5.28:1 |
| High Risk (`tone-high`) | `≥ 60` | `#9a3a31` | `#fbe9e6` | 5.92:1 |

### Flag category colors (6 distinct categories)

Used for `<mark>` highlights, category pills, and flag card accents (`grounding.CATEGORY_COLORS`):

| Category | Class | Text/border | Soft background | Contrast |
|---|---|---|---|---:|
| Urgency | `.cat-urgency` | `#8a5a00` | `#f7ecd6` | 5.06:1 |
| Payment | `.cat-payment` | `#a12d25` | `#f9e3e1` | 5.86:1 |
| Link | `.cat-link` | `#1d5fae` | `#e2ecfa` | 5.34:1 |
| Authority | `.cat-authority` | `#5b3fa8` | `#ece7f8` | 6.38:1 |
| Reward | `.cat-reward` | `#1e5c43` | `#e3f1ea` | 6.76:1 |
| Other | `.cat-other` | `#55534b` | `#ecebe6` | 6.46:1 |

---

## Project structure

```
├── server.py                   # FastAPI app: /, /inbox, /rules.js, /analyze, /drill, /health
├── engine.py                   # Prompts, JSON extraction, analysis + drill orchestration (llm_fn injected)
├── guardrails.py               # Input injection/length guard and output sanitizer (score/label/flags)
├── heuristic.py                # Python deterministic scorer reading rules.json
├── rules.json                  # Single source of truth for shared rules, tips, thresholds
├── grounding.py                # Nepal red flags, category labels/colors, offline drill bank, mock messages
├── evaluate_detection.py       # Offline rule metrics + opt-in --live full /analyze evaluation
├── scripts/build_rules_js.py   # Generates extension/rules.js from rules.json (--check to verify)
├── data/
│   ├── chitthiai_messages.jsonl    # 55 templated rows (train / validation / test splits)
│   └── paraphrase_holdout.jsonl    # 28 unseen hand-written messages (frozen rules)
├── index.html                  # Web review desk (external CSS/JS, strict CSP)
├── demo-inbox.html             # Synthetic inbox demo (local rules by default)
├── static/
│   ├── app.css / app.js        # Main review desk styles and behavior
│   ├── demo-inbox.css / .js    # Demo inbox styles and behavior
│   └── images/                 # Logo asset
├── extension/
│   ├── manifest.json           # MV3 permissions (narrowed hosts + optional hosts)
│   ├── rules.js                # Generated shared scorer — do not edit by hand
│   ├── background.js           # Service worker fetch proxy (timeouts, status/error handling)
│   ├── content.js              # Shadow DOM badges, panel, inline drill (Gmail + WhatsApp Web)
│   └── popup.html / popup.js   # Mode selector + Advanced backend URL
├── render.yaml                 # Render deployment blueprint
└── tests/                      # pytest suite + plain-Node worker tests (no npm dependencies)
```

### HTTP endpoints

| Method & path | Description |
|---|---|
| `GET /` | Main review desk HTML (`Content-Security-Policy` without `unsafe-inline`) |
| `GET /inbox` | Demo inbox HTML (same strict CSP) |
| `GET /rules.js` | Serves `extension/rules.js` so `/inbox` uses the exact same scorer as the extension |
| `GET /health` | `{ status, service, providers, fallback, ... }` — fast, never calls an LLM |
| `POST /analyze` | Body `{"message": "...", "channel": "sms"\|"whatsapp"\|"email"}` → verdict, flags, highlights, teach tips, `safe_next_action`, `provider` (`groq`/`gemini`/`openai`/`heuristic`), `latency_ms` |
| `POST /drill` | Body `{"message": "...", "channel": "...", "n": 3}` → `{"drill": [{"message", "is_scam", "tell"}]}` |

Rate limits: in-memory sliding window per `(client, path)` (`RATE_LIMIT_PER_WINDOW = 60` requests per 60 s on `/analyze` and `/drill`, pruning stale buckets). Rate-limited responses return HTTP `429` with JSON `{"error": ...}`, `Retry-After`, and `Cache-Control: no-store`.

---

## Tests and checks

Default suite runs offline in a few seconds with **zero network calls and zero warnings** (live LLM tests are skipped unless explicitly enabled):

```bash
python -m pytest -q
```

Live LLM smoke tests (opt-in; spends API quota):

```powershell
$env:RUN_LIVE_LLM_TESTS = "1"
python -m pytest tests/test_live_llm.py -q
```

Additional fast checks:

```bash
python scripts/build_rules_js.py --check
node tests/extension_worker.test.js    # plain Node assert script (also invoked by pytest if node exists)
python evaluate_detection.py           # JSON rule report for test split and holdout
```

`tests/test_rules_sync.py` runs shared conformance cases through both Python and Node to ensure `heuristic.py` and `extension/rules.js` stay in sync.

---

## Deployment (Render)

`render.yaml` deploys a single Python web service:

- Build: `pip install --upgrade pip && pip install -r requirements.txt`
- Start: `uvicorn server:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips '*'` (trusts proxy `X-Forwarded-For` headers so per-client rate limiting sees real client IPs behind Render's proxy).
- Health check: `/health`
- Set `GROQ_API_KEY` (and optionally `GEMINI_API_KEY` / `OPENAI_API_KEY`) in the Render dashboard — they are marked `sync: false` so secrets are never committed.

Default extension backend URL is `https://chitthiai.onrender.com`. Free-tier Render instances can cold-start after inactivity; `/analyze` requests have a 15-second server-side LLM budget and client-side timeouts (15 s in the extension worker, 20 s on the web UI) and fall back cleanly to on-device results on failure.

---

## Frontend manual smoke checklist

Run through these after UI changes (no browser automation framework needed):

1. **`/` loads with 4 inline examples (2 suspicious, 2 everyday)** with no network dependency for the examples. Clicking one fills the textarea and selects its channel (`aria-pressed="true"`); loading `/?message=...` strips query params from the address bar via `history.replaceState` without auto-sending text.
2. **Keyboard-only walkthrough:** `Tab` → skip link ("Skip to main content") → channel buttons (pressed state announced by screen reader) → textarea (visible blue focus ring) → Review → drill buttons → after answering a drill item, focus moves to the Next / See results button. The Cancel button appears during a pending review and `Review message` re-enables after completion, cancel, or timeout.
3. **High Risk verdict rendering:** submit a High Risk sample → the action card is red-tinted (`.tone-high`), not green; `<mark>` highlights and flag cards match 1:1 (clicking a flag card highlights and scrolls to its `<mark>` span, and clicking a `<mark>` highlights its flag card); "What to remember" teaching tips appear; technical metadata (provider, latency) lives inside the collapsed `<details>`; no internal jargon labels.
4. **Practice flow:** click **Practice with similar messages** → page scrolls to `#drill` and focuses its heading → items are a randomized mix of scam and everyday messages → result screen lists every item with what gave it away and offers **Practice another set**.
5. **Mobile 375px width** (DevTools device toolbar): check `/`, `/inbox`, and the extension popup/panel — no horizontal scrolling. On `/inbox` the sidebar hides and sender names narrow cleanly; search filters rows and shows "No messages match your search." when nothing matches.
6. **Extension privacy & failure handling on Gmail:**
   - With backend stopped, **On-device check** still badges messages offline with zero network requests (verify in DevTools Network tab — filter `chitthiai`).
   - Switch to **Cloud AI check** with backend stopped or rate-limited (429): badges fall back to on-device results and the panel explains the fallback, never showing `"undefined"`.
   - Open the extension's inline **Practice a similar message** drill and verify no new browser tab opens and no message text appears in any URL or browser history entry.
