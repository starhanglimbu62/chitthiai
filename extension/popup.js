// ChitthiAI popup logic. External script per Manifest V3 rules.

const enabledEl = document.getElementById("enabled");
const radios = document.querySelectorAll('input[name="mode"]');
const statusEl = document.getElementById("status");
const statusText = document.getElementById("statusText");
const backendEl = document.getElementById("backend");

const DEFAULT_BACKEND = "https://chitthiai.onrender.com";
const BUILT_IN_ORIGINS = [
  "https://chitthiai.onrender.com",
  "http://localhost:8000",
  "http://127.0.0.1:8000",
];

function paintModes(mode) {
  document.getElementById("modePrivate").classList.toggle("active", mode === "private");
  document.getElementById("modeCloud").classList.toggle("active", mode === "cloud");
}

function setStatus(kind, text) {
  statusEl.classList.remove("is-online", "is-warn", "is-offline");
  statusEl.classList.add(`is-${kind}`);
  statusText.textContent = text;
}

function updateBackendStatus(mode, backend) {
  if (mode !== "cloud") {
    setStatus("online", "On-device check active — no network calls");
    return;
  }
  if (!backend) {
    setStatus("warn", "Set a review service URL under Advanced");
    return;
  }
  setStatus("warn", "Checking connection…");
  chrome.runtime.sendMessage({ type: "health" }, (resp) => {
    if (chrome.runtime.lastError) {
      setStatus("offline", "Unreachable — badges use on-device rules");
      return;
    }
    if (resp && resp.ok) {
      setStatus("online", "Connected — cloud AI check available");
    } else {
      setStatus("offline", "Unreachable — badges use on-device rules");
    }
  });
}

function saveBackend(rawValue) {
  const trimmed = String(rawValue || "").trim().replace(/\/+$/, "");
  let origin = "";
  if (trimmed) {
    try {
      const parsed = new URL(trimmed);
      const isLocalHttp =
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1");
      if (parsed.protocol !== "https:" && !isLocalHttp) throw new Error("bad protocol");
      if (parsed.pathname !== "/" || parsed.search || parsed.hash) throw new Error("path not allowed");
      origin = parsed.origin;
    } catch (_) {
      setStatus("warn", "Enter an https:// URL (or http://localhost:8000)");
      backendEl.value = "";
      chrome.storage.sync.set({ backend: "" });
      return;
    }
  }

  const persist = () => {
    chrome.storage.sync.set({ backend: origin }, () => {
      chrome.storage.sync.get({ mode: "private" }, (settings) => {
        updateBackendStatus(settings.mode, origin);
      });
    });
  };

  if (!origin || BUILT_IN_ORIGINS.includes(origin)) {
    persist();
    return;
  }

  chrome.permissions.request({ origins: [`${origin}/*`] }, (granted) => {
    if (chrome.runtime.lastError || !granted) {
      chrome.storage.sync.get({ backend: DEFAULT_BACKEND }, (settings) => {
        backendEl.value = settings.backend || DEFAULT_BACKEND;
        setStatus("warn", "Server permission not granted — kept previous URL");
      });
      return;
    }
    persist();
  });
}

chrome.storage.sync.get({ enabled: true, mode: "private", backend: DEFAULT_BACKEND }, (s) => {
  enabledEl.checked = Boolean(s.enabled);
  backendEl.value = s.backend || DEFAULT_BACKEND;
  const mode = s.mode === "cloud" ? "cloud" : "private";
  for (const r of radios) r.checked = r.value === mode;
  paintModes(mode);
  updateBackendStatus(mode, s.backend || DEFAULT_BACKEND);
});

enabledEl.addEventListener("change", () => {
  chrome.storage.sync.set({ enabled: enabledEl.checked });
});

backendEl.addEventListener("change", () => {
  saveBackend(backendEl.value);
});

for (const r of radios) {
  r.addEventListener("change", () => {
    if (!r.checked) return;
    chrome.storage.sync.set({ mode: r.value }, () => {
      paintModes(r.value);
      chrome.storage.sync.get({ backend: DEFAULT_BACKEND }, (settings) => {
        updateBackendStatus(r.value, settings.backend || DEFAULT_BACKEND);
      });
    });
  });
}
