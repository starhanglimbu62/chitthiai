// Plain-Node tests for extension/background.js (no npm dependencies).
// Run: node tests/extension_worker.test.js
"use strict";

const assert = require("node:assert/strict");

globalThis.chrome = {
  storage: {
    sync: {
      get(_defaults, cb) {
        cb({ backend: "https://backend.test/" });
      },
    },
  },
};

const { DEFAULT_BACKEND, handleMessage } = require("../extension/background.js");

function mockFetch(handler) {
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return handler(url, options);
  };
  return calls;
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

async function main() {
  assert.equal(DEFAULT_BACKEND, "https://chitthiai.onrender.com");

  // 1. Healthy analyze response is forwarded and URL has no message in query string.
  let calls = mockFetch(async () => jsonResponse(200, { risk_score: 88, label: "High Risk", flags: [] }));
  let res = await handleMessage({ type: "analyze", text: "Pay Rs. 999 now", channel: "sms" });
  assert.equal(res.ok, true);
  assert.equal(res.data.risk_score, 88);
  assert.equal(calls[0].url, "https://backend.test/analyze");
  assert.equal(new URL(calls[0].url).search, "");
  assert.deepEqual(JSON.parse(calls[0].options.body), { message: "Pay Rs. 999 now", channel: "sms" });

  // 2. 429 rate limit surfaces server error text and never returns ok:true.
  mockFetch(async () => jsonResponse(429, { error: "Too many requests. Please wait before trying again." }));
  res = await handleMessage({ type: "analyze", text: "Pay Rs. 999 now" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 429);
  assert.match(res.error, /Too many requests/);

  // 3. 500 with non-JSON body does not throw and returns clean error.
  mockFetch(async () => ({
    ok: false,
    status: 500,
    json: async () => {
      throw new SyntaxError("Unexpected token < in JSON");
    },
  }));
  res = await handleMessage({ type: "analyze", text: "hello" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 500);
  assert.match(res.error, /500/);

  // 4. 502 upstream failure is surfaced cleanly.
  mockFetch(async () => jsonResponse(502, { error: "Bad gateway from provider" }));
  res = await handleMessage({ type: "analyze", text: "hello" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 502);
  assert.equal(res.error, "Bad gateway from provider");

  // 5. 200 with malformed body is rejected rather than producing undefined badges.
  mockFetch(async () => jsonResponse(200, { unexpected: true }));
  res = await handleMessage({ type: "analyze", text: "hello" });
  assert.equal(res.ok, false);
  assert.equal(typeof res.error, "string");

  // 6. Network rejection never throws out of handleMessage.
  globalThis.fetch = async () => {
    throw new TypeError("fetch failed");
  };
  res = await handleMessage({ type: "analyze", text: "hello" });
  assert.equal(res.ok, false);
  assert.match(res.error, /fetch failed/);

  // 7. Timeout aborts fetch and reports a readable message.
  globalThis.fetch = (_url, options) =>
    new Promise((_resolve, reject) => {
      options.signal.addEventListener("abort", () => {
        const err = new Error("aborted");
        err.name = "AbortError";
        reject(err);
      });
    });
  res = await handleMessage({ type: "analyze", text: "hello" }, { timeoutMs: 30 });
  assert.equal(res.ok, false);
  assert.match(res.error, /timed out/i);

  // 8. Drill posts JSON in body (no URL leakage) and checks response shape + status.
  calls = mockFetch(async () => jsonResponse(200, { drill: [{ message: "m", is_scam: true, tell: "t" }] }));
  res = await handleMessage({ type: "drill", text: "original private text", channel: "whatsapp", n: 3 });
  assert.equal(res.ok, true);
  assert.equal(calls[0].url, "https://backend.test/drill");
  assert.equal(new URL(calls[0].url).search, "");
  assert.equal(JSON.parse(calls[0].options.body).message, "original private text");

  mockFetch(async () => jsonResponse(429, { error: "Too many requests." }));
  res = await handleMessage({ type: "drill", text: "original private text" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 429);

  mockFetch(async () => jsonResponse(200, { drill: "not-a-list" }));
  res = await handleMessage({ type: "drill", text: "hello" });
  assert.equal(res.ok, false);

  // 9. Health checks status codes.
  mockFetch(async () => jsonResponse(200, { status: "ok" }));
  res = await handleMessage({ type: "health" });
  assert.equal(res.ok, true);

  mockFetch(async () => jsonResponse(503, { error: "down" }));
  res = await handleMessage({ type: "health" });
  assert.equal(res.ok, false);
  assert.equal(res.status, 503);

  // 10. Unknown message types are rejected without network calls.
  res = await handleMessage({ type: "bogus" });
  assert.equal(res.ok, false);

  console.log("background.js tests passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
