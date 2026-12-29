// ChitthiAI service worker: the only part of the extension that talks to the backend.

const DEFAULT_BACKEND = "https://chitthiai.onrender.com";
const DEFAULT_TIMEOUT_MS = 15000;

function getBackend() {
  return new Promise((resolve) => {
    if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get({ backend: DEFAULT_BACKEND }, (settings) => {
        const raw = settings && settings.backend ? String(settings.backend) : DEFAULT_BACKEND;
        resolve(raw.trim().replace(/\/+$/, "") || DEFAULT_BACKEND);
      });
    } else {
      resolve(DEFAULT_BACKEND);
    }
  });
}

async function fetchJson(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let payload = null;
    try {
      payload = await response.json();
    } catch (_) {
      payload = null;
    }
    return { status: response.status, ok: response.ok, payload };
  } finally {
    clearTimeout(timer);
  }
}

function errorFromResult(result, fallback) {
  if (result.payload && typeof result.payload.error === "string" && result.payload.error.trim()) {
    return result.payload.error;
  }
  return `${fallback} (HTTP ${result.status})`;
}

async function handleMessage(msg, options = {}) {
  const timeoutMs = options.timeoutMs || DEFAULT_TIMEOUT_MS;
  const backend = await getBackend();

  try {
    if (msg.type === "health") {
      const result = await fetchJson(`${backend}/health`, { method: "GET" }, timeoutMs);
      if (!result.ok) {
        return { ok: false, status: result.status, error: errorFromResult(result, "Service unavailable") };
      }
      return { ok: true, data: result.payload || {} };
    }

    if (msg.type === "analyze" || msg.type === "drill") {
      const isDrill = msg.type === "drill";
      const body = isDrill
        ? { message: String(msg.text || ""), channel: msg.channel || "sms", n: msg.n || 3 }
        : { message: String(msg.text || ""), channel: msg.channel || "sms" };
      const result = await fetchJson(
        `${backend}/${isDrill ? "drill" : "analyze"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
        timeoutMs
      );

      if (!result.ok) {
        return {
          ok: false,
          status: result.status,
          error: errorFromResult(result, isDrill ? "Practice unavailable" : "Review service unavailable"),
        };
      }

      const data = result.payload;
      const valid = isDrill
        ? data && Array.isArray(data.drill)
        : data && typeof data.risk_score === "number" && typeof data.label === "string";
      if (!valid) {
        return { ok: false, error: "Unexpected response from the review service." };
      }
      return { ok: true, data };
    }

    return { ok: false, error: "Unknown request type." };
  } catch (err) {
    const message =
      err && err.name === "AbortError"
        ? "Request timed out. Please try again."
        : `Could not reach the review service (${(err && err.message) || "network error"}).`;
    return { ok: false, error: message };
  }
}

if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    handleMessage(msg).then(sendResponse);
    return true; // keep the message channel open for async sendResponse
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { DEFAULT_BACKEND, handleMessage };
}
