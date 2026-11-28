// ChitthiAI review service worker.

const DEFAULT_BACKEND = "https://chitthiai.onrender.com";

function getBackend(callback) {
  if (chrome.storage && chrome.storage.sync) {
    chrome.storage.sync.get({ backend: DEFAULT_BACKEND }, (settings) => {
      callback(String(settings.backend || "").replace(/\/+$/, ""));
    });
  } else {
    callback(DEFAULT_BACKEND);
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "analyze") {
    getBackend((backend) => {
      if (!backend) {
        sendResponse({ ok: false, error: "No review service URL configured." });
        return;
      }
      fetch(`${backend}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: msg.text, channel: msg.channel || "sms" }),
      })
        .then((r) => r.json())
        .then((data) => sendResponse({ ok: true, data }))
        .catch((e) => sendResponse({ ok: false, error: String(e) }));
    });
    return true; // async response
  }
  if (msg.type === "health") {
    getBackend((backend) => {
      if (!backend) {
        sendResponse({ ok: false });
        return;
      }
      fetch(`${backend}/health`)
        .then((r) => r.json())
        .then(() => sendResponse({ ok: true }))
        .catch(() => sendResponse({ ok: false }));
    });
    return true;
  }
});
