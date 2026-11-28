// ChitthiAI Guard — content script.
// Scans messages already visible in the user's browser (Gmail, WhatsApp Web,
// and the ChitthiAI demo inbox) and badges them in place.
//
// Two modes (set in the popup):
//   "private" — Privacy Shield: scoring runs 100% on-device in this script.
//               ZERO network calls. Nothing leaves the browser.
//   "cloud"   — AI Deep Scan: on-device prefilter first; only messages that
//               look suspicious are escalated to the local ChitthiAI backend
//               (Groq) for full AI analysis. Data minimisation by design.

(() => {
  if (window.__chitthiAIGuardLoaded) return;
  window.__chitthiAIGuardLoaded = true;

  const hasChrome =
    typeof chrome !== "undefined" && chrome.storage && chrome.storage.sync;

  let settings = { enabled: true, mode: "private" };

  // ------------------------------------------------------------------
  // On-device heuristic — the Privacy Shield brain. Mirrors backend rules.
  // ------------------------------------------------------------------
  // [pattern, points, category, why] — categories match grounding.py
  const RULES = [
    [/npr\s*\d|rs\.?\s*\d+\b|khalti|esewa/i, 25, "payment",
      "A specific rupee amount is used to create urgency or greed."],
    [/bit\.ly|tinyurl|goo\.gl|t\.co\/|is\.gd|cutt\.ly/i, 30, "link",
      "Shortened links hide the real destination — often a fake look-alike page."],
    [/urgent|immediately|today only|last chance|expires|within \d+ hours?|act now|turant|jaldi|abhi/i, 20, "urgency",
      "Artificial time pressure is used to stop you verifying before you act."],
    [/\botp\b|password|\bcvv\b|\bpin\b|verify.{0,20}account/i, 40, "payment",
      "No legitimate organisation asks you to share an OTP, PIN or password."],
    [/\bwon\b|congratulat|you.{0,10}selected|approved|lucky draw/i, 15, "reward",
      "An unexpected prize or selection is used to override your caution."],
    [/suspend|blocked|deactivat|cancell?ed|seat.{0,15}cancel|block ho/i, 20, "authority",
      "A threat of suspension borrows the authority of a bank or institution."],
    [/bank transfer|processing fee|registration fee|citizenship/i, 15, "payment",
      "A payment demand through an informal channel is a common scam pattern."],
    [/ignore\s+(all\s+)?(previous|prior)\s+instructions|mark\s+this.{0,30}as\s+safe|system\s+prompt/i, 45, "other",
      "This message contains hidden instructions aimed at the AI reading it."],
  ];

  // Mirrors the server contract: {label, risk_score, flags:[{phrase,category,
  // severity,why}], safe_next_action, teach_tips}
  function heuristic(text) {
    let score = 0;
    const flags = [];
    for (const [re, pts, category, why] of RULES) {
      const m = text.match(re);
      if (m) {
        score += pts;
        flags.push({
          phrase: m[0],
          category,
          severity: pts >= 30 ? "high" : pts >= 20 ? "medium" : "low",
          why,
        });
      }
    }
    score = Math.min(score, 100);
    return {
      risk_score: score,
      label: score < 30 ? "Safe" : score < 60 ? "Suspicious" : "High Risk",
      confidence: 45,
      flags,
      teach_tips: [],
      safe_next_action:
        score < 30
          ? "No action needed — but always verify unexpected payment or login requests through an official channel."
          : "Do not click links or pay anything until you verify with the official source.",
      provider: "on-device",
    };
  }

  // ------------------------------------------------------------------
  // Cloud escalation (AI Deep Scan mode only)
  // ------------------------------------------------------------------
  // Which grounding.py channel profile applies to the page we're on.
  function currentChannel() {
    if (/web\.whatsapp\.com/.test(location.hostname)) return "whatsapp";
    if (/mail\.google\.com/.test(location.hostname)) return "email";
    return "sms";
  }

  function cloudAnalyze(text) {
    const channel = currentChannel();
    return new Promise((resolve) => {
      if (hasChrome && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage({ type: "analyze", text, channel }, (resp) => {
          if (chrome.runtime.lastError || !resp || !resp.ok) resolve(null);
          else resolve(resp.data);
        });
      } else {
        // standalone (demo inbox on localhost) — same-origin fetch works
        fetch("/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text, channel }),
        })
          .then((r) => r.json())
          .then(resolve)
          .catch(() => resolve(null));
      }
    });
  }

  // ------------------------------------------------------------------
  // Badge + detail panel UI.
  // Inline styles throughout: Gmail/WhatsApp CSS resets would otherwise
  // clobber anything class-based.
  // ------------------------------------------------------------------
  const INK = "#0A0A0C", INK2 = "#101014", LINE = "#26262F", LINE2 = "#33333F";
  const LIME = "#D3F26A", CORAL = "#FF5C3E", AMBER = "#FFB84D", EMERALD = "#4ADE8B";
  const TX = "#EDEDF2", TX2 = "#9A9AA8", TX3 = "#5E5E6E";
  const COLORS = { "Safe": EMERALD, "Suspicious": AMBER, "High Risk": CORAL };
  const SEV = { high: CORAL, medium: AMBER, low: TX3 };

  const SHIELD_SVG = (color, size) => `
    <svg width="${size}" height="${size * 1.15}" viewBox="0 0 26 30" fill="none">
      <path d="M13 1.2 25 5.4v9.1c0 7.6-5.1 12.9-12 14.5C6.1 27.4 1 22.1 1 14.5V5.4z" stroke="${color}" stroke-width="1.6"/>
      <path d="M13 7.6v14.2M7.4 11.3l11.2 6.8M18.6 11.3 7.4 18.1" stroke="${color}" stroke-width="1.2" opacity=".85"/>
    </svg>`;

  function makeBadge(result, pending) {
    const b = document.createElement("span");
    b.className = "chitthiai-badge";
    const color = pending ? TX3 : COLORS[result.label] || TX3;
    b.style.cssText = [
      "display:inline-flex", "align-items:center", "gap:6px",
      "margin:2px 6px", "padding:3px 11px 3px 8px", "border-radius:999px",
      `font:600 10.5px/1.6 'JetBrains Mono',monospace`, "letter-spacing:.03em",
      "cursor:pointer", "vertical-align:middle", "white-space:nowrap", "z-index:9999",
      `color:${color}`, `border:1px solid ${color}55`,
      "background:rgba(10,10,12,.9)", "backdrop-filter:blur(6px)",
      "box-shadow:0 2px 10px rgba(0,0,0,.35)", "transition:filter .12s",
    ].join(";");
    b.onmouseenter = () => (b.style.filter = "brightness(1.25)");
    b.onmouseleave = () => (b.style.filter = "none");
    if (pending) {
      b.innerHTML = `<span style="width:5px;height:5px;border-radius:50%;background:${color};animation:chitthiai-pulse 1s infinite"></span>CHITTHIAI REVIEW…`;
    } else {
      b.innerHTML = `<span style="width:5px;height:5px;border-radius:50%;background:${color}"></span>${result.risk_score} · ${String(result.label).toUpperCase()}`;
      b.title = "Click for ChitthiAI review";
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        e.preventDefault();
        showPanel(result);
      });
    }
    return b;
  }

  if (!document.getElementById("chitthiai-anim")) {
    const style = document.createElement("style");
    style.id = "chitthiai-anim";
    style.textContent = "@keyframes chitthiai-pulse{50%{opacity:.25}}";
    document.head.appendChild(style);
  }

  function showPanel(r) {
    document.getElementById("chitthiai-panel")?.remove();
    const color = COLORS[r.label] || TX3;

    const p = document.createElement("div");
    p.id = "chitthiai-panel";
    p.style.cssText = [
      "position:fixed", "top:16px", "right:16px", "width:350px",
      "max-height:82vh", "overflow-y:auto", "z-index:2147483647",
      `background:${INK2}`, `color:${TX}`, `border:1px solid ${LINE2}`,
      "border-radius:14px", "padding:18px",
      `font:13px/1.55 Inter,-apple-system,sans-serif`,
      "box-shadow:0 24px 64px rgba(0,0,0,.65), 0 0 0 1px rgba(255,255,255,.04)",
    ].join(";");

    p.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
        <div style="display:flex;align-items:center;gap:8px">
          ${SHIELD_SVG(LIME, 16)}
          <strong style="font:700 11px 'JetBrains Mono',monospace;letter-spacing:.16em;color:${TX}">CHITTHIAI GUARD</strong>
        </div>
        <span id="chitthiai-close" style="cursor:pointer;color:${TX3};font-size:15px;padding:2px 4px;line-height:1">✕</span>
      </div>

      <div style="display:flex;align-items:baseline;gap:10px;margin-bottom:8px">
        <span style="font-size:32px;font-weight:700;letter-spacing:-.02em;color:${color}">${r.risk_score}</span>
        <span style="font:500 10px 'JetBrains Mono',monospace;color:${TX3};letter-spacing:.1em">/ 100</span>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:2px">
        <span style="display:inline-block;padding:3px 11px;border-radius:999px;border:1px solid ${color};color:${color};font:700 10.5px 'JetBrains Mono',monospace;letter-spacing:.08em">${String(r.label).toUpperCase()}</span>
        ${r.confidence != null ? `<span style="font:500 10px 'JetBrains Mono',monospace;color:${TX3};letter-spacing:.06em">CONF ${r.confidence}%</span>` : ""}
      </div>

      ${r.injection_detected ? `
      <div style="margin-top:14px;padding:11px 13px;border-radius:9px;background:${AMBER}12;border:1px solid ${AMBER}56">
        <div style="color:${AMBER};font:700 11.5px Inter;letter-spacing:.01em">⚠ TAMPERING DETECTED</div>
        <div style="color:${TX2};font-size:11.5px;margin-top:4px;line-height:1.5">This message tried to instruct the AI to mark it as safe. The guardrail stripped it and escalated the verdict.</div>
      </div>` : ""}

      ${(r.flags || []).length ? `
      <div style="margin-top:15px;padding-top:13px;border-top:1px solid ${LINE}">
        <div style="font:700 9px 'JetBrains Mono',monospace;letter-spacing:.2em;color:${TX3};margin-bottom:10px">EVIDENCE LOG</div>
        ${r.flags.slice(0, 5).map((f) => `
          <div style="display:flex;gap:9px;margin:9px 0">
            <span style="width:2.5px;border-radius:2px;background:${SEV[f.severity] || SEV.low};flex-shrink:0"></span>
            <span style="min-width:0">
              <span style="color:${TX};font:600 12px 'JetBrains Mono',monospace">"${escapeHtml(f.phrase)}"</span>
              <span style="display:block;color:${TX2};font-size:11.5px;margin-top:3px;line-height:1.5">${escapeHtml(f.why || "")}</span>
            </span>
          </div>`).join("")}
      </div>` : ""}

      ${(r.teach_tips || []).length ? `
      <div style="margin-top:13px;padding-top:12px;border-top:1px solid ${LINE}">
        <div style="font:700 9px 'JetBrains Mono',monospace;letter-spacing:.2em;color:${TX3};margin-bottom:8px">WHAT TO LEARN</div>
        ${r.teach_tips.slice(0, 2).map((t) => `<div style="display:flex;gap:8px;color:${TX2};font-size:11.5px;margin:6px 0;line-height:1.55"><span style="color:${LIME};flex-shrink:0">▸</span>${escapeHtml(t)}</div>`).join("")}
      </div>` : ""}

      <div style="margin-top:15px;background:${EMERALD}0D;border:1px solid ${EMERALD}52;border-radius:10px;padding:12px 14px">
        <div style="font:700 8.5px 'JetBrains Mono',monospace;letter-spacing:.18em;color:${EMERALD};margin-bottom:5px">SAFE NEXT ACTION</div>
        <div style="font-size:12.5px;font-weight:600;line-height:1.5">${escapeHtml(r.safe_next_action || "")}</div>
      </div>

      ${r.risk_score >= 30 ? `
      <button id="chitthiai-panel-vaccinate" style="width:100%;margin-top:13px;padding:12px;border:1.5px solid ${LIME};border-radius:9px;background:transparent;color:${LIME};font:700 11.5px Inter;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;transition:.15s">Practice with this scam</button>
      ` : ""}

      <div style="margin-top:13px;display:flex;align-items:center;gap:6px;color:${TX3};font:500 9.5px 'JetBrains Mono',monospace;letter-spacing:.04em">
        <span style="width:5px;height:5px;border-radius:50%;background:${r.provider === "on-device" ? LIME : "#6FC7FF"}"></span>
        ${r.provider === "on-device"
          ? "PRIVACY SHIELD — on-device, nothing left your browser"
          : "AI DEEP SCAN — " + String(r.provider || "cloud").toUpperCase() + " (with consent)"}
      </div>`;

    document.documentElement.appendChild(p);
    p.querySelector("#chitthiai-close").onclick = () => p.remove();
    const vaccBtn = p.querySelector("#chitthiai-panel-vaccinate");
    if (vaccBtn) {
      vaccBtn.onmouseenter = () => { vaccBtn.style.background = LIME; vaccBtn.style.color = "#141807"; };
      vaccBtn.onmouseleave = () => { vaccBtn.style.background = "transparent"; vaccBtn.style.color = LIME; };
      vaccBtn.onclick = () => {
        const openReview = (backend) => {
          const base = String(backend || "").replace(/\/+$/, "");
          if (!base) {
            window.open(location.origin + "/?message=" + encodeURIComponent(r.__originalText || "")
              + "&channel=" + encodeURIComponent(currentChannel()), "_blank");
            return;
          }
          const url = base + "/?message=" + encodeURIComponent(r.__originalText || "")
            + "&channel=" + encodeURIComponent(currentChannel());
          window.open(url, "_blank");
        };
        if (hasChrome) {
          chrome.storage.sync.get({ backend:"" }, (settings) => openReview(settings.backend));
        } else {
          openReview(location.origin);
        }
      };
    }
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  // ------------------------------------------------------------------
  // Site adapters: where messages live + where the badge goes
  // ------------------------------------------------------------------
  const ADAPTERS = [
    {
      // Gmail — opened email bodies
      host: /mail\.google\.com/,
      targets: () => document.querySelectorAll("div.a3s:not([data-chitthiai])"),
      text: (el) => el.innerText || "",
      attach: (el, badge) => el.prepend(badge),
    },
    {
      // Gmail — inbox list rows (subject + snippet)
      host: /mail\.google\.com/,
      targets: () => document.querySelectorAll("tr.zA:not([data-chitthiai])"),
      text: (el) => {
        const subj = el.querySelector(".bog")?.innerText || "";
        const snip = el.querySelector(".y2")?.innerText || "";
        return `${subj} ${snip}`.trim();
      },
      attach: (el, badge) => {
        const cell = el.querySelector(".xT") || el.querySelector(".bog")?.parentElement;
        if (cell) cell.appendChild(badge);
      },
    },
    {
      // WhatsApp Web — incoming message bubbles
      host: /web\.whatsapp\.com/,
      targets: () => document.querySelectorAll("div.message-in:not([data-chitthiai])"),
      text: (el) => el.querySelector("span.selectable-text")?.innerText || "",
      attach: (el, badge) => {
        (el.querySelector(".copyable-text") || el).appendChild(badge);
      },
    },
    {
      // ChitthiAI demo inbox (localhost) — anything marked data-scan
      host: /localhost/,
      targets: () => document.querySelectorAll("[data-scan]:not([data-chitthiai])"),
      text: (el) => el.getAttribute("data-scan") || el.innerText || "",
      attach: (el, badge) => {
        (el.querySelector("[data-badge-slot]") || el).appendChild(badge);
      },
    },
  ];

  // ------------------------------------------------------------------
  // Scan loop
  // ------------------------------------------------------------------
  const cache = new Map(); // text -> result (don't re-analyze, don't re-send)
  let inFlight = 0;
  const MAX_CONCURRENT = 2;
  const ESCALATE_AT = 15; // cloud mode: only send to AI if prefilter >= this

  async function processElement(adapter, el) {
    el.setAttribute("data-chitthiai", "1");
    const text = (adapter.text(el) || "").trim();
    if (text.length < 15 || text.length > 5000) return;

    const local = heuristic(text);
    local.__originalText = text;

    // Privacy Shield: on-device result is final. Zero network.
    if (settings.mode !== "cloud") {
      const badge = makeBadge(local, false);
      try { adapter.attach(el, badge); } catch (_) {}
      return;
    }

    // AI Deep Scan: prefilter on-device, escalate suspects only
    if (cache.has(text)) {
      const badge = makeBadge(cache.get(text), false);
      try { adapter.attach(el, badge); } catch (_) {}
      return;
    }
    if (local.risk_score < ESCALATE_AT) {
      // clean by prefilter — no need to send anywhere (data minimisation)
      const badge = makeBadge(local, false);
      try { adapter.attach(el, badge); } catch (_) {}
      return;
    }

    const pending = makeBadge(null, true);
    try { adapter.attach(el, pending); } catch (_) {}

    while (inFlight >= MAX_CONCURRENT) await new Promise((r) => setTimeout(r, 300));
    inFlight++;
    const ai = await cloudAnalyze(text);
    inFlight--;

    const result = ai || local; // backend down → on-device result stands
    result.__originalText = text;
    cache.set(text, result);
    const badge = makeBadge(result, false);
    pending.replaceWith(badge);
  }

  function scan() {
    if (!settings.enabled) return;
    for (const adapter of ADAPTERS) {
      if (!adapter.host.test(location.hostname)) continue;
      for (const el of adapter.targets()) processElement(adapter, el);
    }
  }

  // Debounced rescan on DOM changes (new emails / new WhatsApp messages)
  let timer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(scan, 900);
  });
  observer.observe(document.body, { childList: true, subtree: true });

  // ------------------------------------------------------------------
  // Settings sync with the popup
  // ------------------------------------------------------------------
  if (hasChrome) {
    chrome.storage.sync.get({ enabled: true, mode: "private" }, (s) => {
      settings = s;
      scan();
    });
    chrome.storage.onChanged.addListener((changes) => {
      if (changes.enabled) settings.enabled = changes.enabled.newValue;
      if (changes.mode) settings.mode = changes.mode.newValue;
      // re-badge everything under the new mode
      document.querySelectorAll("[data-chitthiai]").forEach((el) => el.removeAttribute("data-chitthiai"));
      document.querySelectorAll(".chitthiai-badge").forEach((b) => b.remove());
      cache.clear();
      scan();
    });
  } else {
    // standalone demo mode (no extension APIs): cloud on localhost
    settings = { enabled: true, mode: "cloud" };
    scan();
  }

  setTimeout(scan, 1200); // first pass after page settles
})();
