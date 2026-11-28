// ChitthiAI Guard — popup logic. MV3 forbids inline scripts, hence this file.

const enabledEl = document.getElementById("enabled");
const radios = document.querySelectorAll('input[name="mode"]');
const statusEl = document.getElementById("status");
const backendEl = document.getElementById("backend");
const DEFAULT_BACKEND = "https://chitthiai.onrender.com";

function paintModes(mode) {
  document.getElementById("modePrivate").classList.toggle("active", mode === "private");
  document.getElementById("modeCloud").classList.toggle("active", mode === "cloud");
}

function updateBackendStatus(mode, backend) {
  if (mode !== "cloud") {
    statusEl.innerHTML =
      '<span class="dot" style="background:#4ADE8B"></span>PRIVACY SHIELD ACTIVE — ON-DEVICE ONLY';
    return;
  }
  if (!backend) {
    statusEl.innerHTML =
      '<span class="dot" style="background:#FFB84D"></span>SET A REVIEW SERVICE URL FOR AI DEEP SCAN';
    return;
  }
  chrome.runtime.sendMessage({ type: "health" }, (resp) => {
    const ok = resp && resp.ok;
    statusEl.innerHTML = ok
      ? '<span class="dot" style="background:#4ADE8B"></span>BACKEND ONLINE — AI DEEP SCAN AVAILABLE'
      : '<span class="dot" style="background:#FFB84D"></span>BACKEND OFFLINE — CHECK SERVICE URL';
  });
}

chrome.storage.sync.get({ enabled: true, mode: "private", backend: DEFAULT_BACKEND }, (s) => {
  enabledEl.checked = s.enabled;
  backendEl.value = s.backend;
  for (const r of radios) r.checked = r.value === s.mode;
  paintModes(s.mode);
  updateBackendStatus(s.mode, s.backend);
});

enabledEl.addEventListener("change", () => {
  chrome.storage.sync.set({ enabled: enabledEl.checked });
});

backendEl.addEventListener("change", () => {
  const value = backendEl.value.trim().replace(/\/+$/, "");
  let backend = value;
  if (!/^https:\/\//i.test(value) && !/^http:\/\/localhost(?::\d+)?$/i.test(value)) {
    backendEl.value = "";
    backend = "";
  }
  chrome.storage.sync.set({ backend });
  chrome.storage.sync.get({ mode: "private" }, (settings) => {
    updateBackendStatus(settings.mode, backend);
  });
});

for (const r of radios) {
  r.addEventListener("change", () => {
    if (r.checked) {
      chrome.storage.sync.set({ mode: r.value });
      paintModes(r.value);
      chrome.storage.sync.get({ backend: DEFAULT_BACKEND }, (settings) => {
        updateBackendStatus(r.value, settings.backend);
      });
    }
  });
}

