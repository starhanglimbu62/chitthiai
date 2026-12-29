// ChitthiAI — content script for Gmail and WhatsApp Web.
//
// Modes (set in the popup):
//   "private" — On-device check: scores locally with shared rules.js. Zero network calls.
//   "cloud"   — Cloud AI check: messages scoring >= ESCALATE_AT on local rules are sent
//               to the configured ChitthiAI backend via background.js for AI review.

(() => {
  if (window.__chitthiAILoaded) return;
  window.__chitthiAILoaded = true;

  const RULES = globalThis.ChitthiAIRules;
  if (!RULES) return;

  const hasChrome =
    typeof chrome !== "undefined" && Boolean(chrome.runtime && chrome.runtime.sendMessage);
  const ESCALATE_AT = 30;
  const CACHE_LIMIT = 300;

  let settings = { enabled: true, mode: "private" };
  let scanned = new WeakSet();
  let records = new WeakMap();
  const tracked = new Set();
  const cache = new Map();
  const queue = [];
  let activeWorkers = 0;

  const CATEGORY_LABELS = {
    urgency: "Urgency",
    payment: "Payment",
    link: "Link",
    authority: "Authority",
    reward: "Reward",
    other: "Other",
  };

  // Warm-paper palette — identical tokens to static/app.css and popup.html.
  const SHADOW_CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    [hidden] { display: none !important; }
    button { font: inherit; cursor: pointer; }
    :focus-visible { outline: 2px solid #1d5fae; outline-offset: 2px; }
    .badge {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 3px 10px; border-radius: 999px; border: 1px solid var(--tone, #5c5a52);
      background: var(--tone-soft, #f3f0e8); color: var(--tone, #171814);
      font: 600 12px/1.5 -apple-system, "Segoe UI", system-ui, sans-serif;
      letter-spacing: 0; white-space: nowrap;
    }
    .badge:hover { filter: brightness(0.97); }
    .tone-safe { --tone: #1e5c43; --tone-soft: #e5f0ea; --tone-border: #b7d4c3; }
    .tone-suspicious { --tone: #8a5a00; --tone-soft: #fbf1dc; --tone-border: #e5cf99; }
    .tone-high { --tone: #9a3a31; --tone-soft: #fbe9e6; --tone-border: #e9b8b1; }
    .cat-urgency { --cat: #8a5a00; --cat-soft: #f7ecd6; }
    .cat-payment { --cat: #a12d25; --cat-soft: #f9e3e1; }
    .cat-link { --cat: #1d5fae; --cat-soft: #e2ecfa; }
    .cat-authority { --cat: #5b3fa8; --cat-soft: #ece7f8; }
    .cat-reward { --cat: #1e5c43; --cat-soft: #e3f1ea; }
    .cat-other { --cat: #55534b; --cat-soft: #ecebe6; }
    .panel {
      position: fixed; top: 16px; right: 16px; width: 400px;
      max-width: min(400px, calc(100vw - 24px)); max-height: calc(100vh - 48px);
      overflow: auto; z-index: 2147483647;
      background: #fffefa; color: #171814; border: 1px solid #d8d4c7; border-radius: 10px;
      padding: 18px; box-shadow: 0 18px 48px rgba(23, 24, 20, 0.28);
      font: 13px/1.5 -apple-system, "Segoe UI", system-ui, sans-serif;
    }
    .head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; }
    .brand { display: flex; align-items: center; gap: 7px; font-size: 15px; font-weight: 700; }
    .close {
      border: 1px solid #d8d4c7; background: #fffefa; color: #171814;
      width: 30px; height: 30px; border-radius: 6px; font-size: 18px; line-height: 1;
    }
    .close:hover { background: #f3f0e8; }
    .score-row { display: flex; align-items: baseline; gap: 8px; }
    .score { font-size: 32px; font-weight: 700; font-variant-numeric: tabular-nums; }
    .score-max { color: #5c5a52; font-size: 12px; }
    .verdict-row { display: flex; align-items: center; gap: 10px; margin-top: 4px; flex-wrap: wrap; }
    .pill {
      display: inline-block; padding: 2px 10px; border-radius: 999px;
      border: 1px solid var(--tone); background: var(--tone-soft); color: var(--tone);
      font-size: 12px; font-weight: 700;
    }
    .meta { color: #5c5a52; font-size: 12px; margin-top: 8px; }
    .note {
      margin-top: 10px; padding: 9px 11px; border-radius: 6px;
      background: #fbf1dc; border: 1px solid #e5cf99; color: #171814; font-size: 12px;
    }
    .section { margin-top: 14px; padding-top: 12px; border-top: 1px solid #d8d4c7; }
    .label { font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: #5c5a52; margin-bottom: 8px; }
    .flag { padding: 8px 0; border-top: 1px solid #efece3; }
    .flag:first-of-type { border-top: 0; padding-top: 0; }
    .flag-top { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .cat-pill {
      font-size: 12px; font-weight: 700; padding: 1px 7px; border-radius: 999px;
      color: var(--cat); background: var(--cat-soft); border: 1px solid var(--cat);
    }
    .flag strong { font-size: 12px; overflow-wrap: anywhere; }
    .why { color: #5c5a52; font-size: 12px; margin-top: 3px; }
    .tips { margin: 0; padding-left: 18px; }
    .tips li { margin-bottom: 5px; font-size: 12px; }
    .action {
      margin-top: 14px; padding: 12px; border-radius: 6px;
      border: 1px solid var(--tone-border); background: var(--tone-soft); color: #171814;
    }
    .action-label { color: var(--tone); font-size: 12px; font-weight: 700; margin-bottom: 4px; }
    .practice-btn {
      width: 100%; margin-top: 14px; padding: 10px 12px; border-radius: 6px;
      border: 1px solid #1e5c43; background: #fffefa; color: #1e5c43; font-weight: 700; font-size: 13px;
    }
    .practice-btn:hover:not(:disabled) { background: #e5f0ea; }
    .practice-btn:disabled { opacity: 0.6; cursor: default; }
    .drill-box { margin-top: 14px; padding-top: 12px; border-top: 2px solid #d8d4c7; }
    .drill-meta { display: flex; justify-content: space-between; color: #5c5a52; font-size: 12px; font-variant-numeric: tabular-nums; }
    .drill-msg {
      margin-top: 8px; padding: 12px; background: #f7f4ea; border: 1px solid #e5e0d2;
      border-radius: 6px; font: 15px/1.5 Georgia, "Times New Roman", serif; white-space: pre-wrap;
      overflow-wrap: anywhere;
    }
    .choices { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
    .choices button {
      min-height: 38px; border: 1px solid #d8d4c7; background: #fffefa; color: #171814;
      border-radius: 6px; font-weight: 600; font-size: 12px;
    }
    .choices button:hover { border-color: #171814; }
    .feedback { margin-top: 10px; padding: 10px; background: #edf3fa; border-radius: 6px; font-size: 12px; }
    .primary-btn {
      margin-top: 8px; border: 0; background: #171814; color: #ffffff;
      padding: 8px 12px; border-radius: 6px; font-weight: 700; font-size: 12px;
    }
    .review-list { list-style: none; margin: 8px 0 0; padding: 0; }
    .review-list li { border: 1px solid #d8d4c7; border-radius: 6px; padding: 8px; margin-bottom: 6px; font-size: 12px; overflow-wrap: anywhere; }
    .ok { color: #1e5c43; font-weight: 700; }
    .no { color: #9a3a31; font-weight: 700; }
    .error-text { color: #9a3a31; font-size: 12px; margin-top: 8px; }
    @media (max-width: 420px) {
      .panel { top: 8px; right: 8px; padding: 14px; max-width: calc(100vw - 16px); }
      .choices { grid-template-columns: 1fr; }
    }
  `;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function makeShadowHost(extraStyle) {
    const host = document.createElement("span");
    host.className = "chitthiai-host";
    if (extraStyle) host.style.cssText = extraStyle;
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = SHADOW_CSS;
    root.appendChild(style);
    return { host, root };
  }

  function shieldSvg() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("width", "20");
    svg.setAttribute("height", "23");
    svg.setAttribute("viewBox", "0 0 26 30");
    svg.setAttribute("fill", "none");
    svg.setAttribute("aria-hidden", "true");
    const shield = document.createElementNS(ns, "path");
    shield.setAttribute("d", "M13 1.2 25 5.4v9.1c0 7.6-5.1 12.9-12 14.5C6.1 27.4 1 22.1 1 14.5V5.4z");
    shield.setAttribute("stroke", "#1e5c43");
    shield.setAttribute("stroke-width", "2");
    const lines = document.createElementNS(ns, "path");
    lines.setAttribute("d", "M13 7.6v14.2M7.4 11.3l11.2 6.8M18.6 11.3 7.4 18.1");
    lines.setAttribute("stroke", "#1e5c43");
    lines.setAttribute("stroke-width", "1.4");
    svg.append(shield, lines);
    return svg;
  }

  function toneFor(label) {
    if (label === "High Risk") return "tone-high";
    if (label === "Suspicious") return "tone-suspicious";
    return "tone-safe";
  }

  function catClass(cat) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, cat) ? `cat-${cat}` : "cat-other";
  }

  function currentChannel() {
    return location.hostname === "mail.google.com" ? "email" : "whatsapp";
  }

  function sendToBackground(msg) {
    return new Promise((resolve) => {
      if (!hasChrome) {
        resolve({ ok: false, error: "Extension background worker is unavailable." });
        return;
      }
      chrome.runtime.sendMessage(msg, (resp) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message || "Extension error." });
          return;
        }
        resolve(resp || { ok: false, error: "No response from the review service." });
      });
    });
  }

  // ------------------------------------------------------------------
  // Panel (Shadow DOM, non-modal dialog, inline practice drill)
  // ------------------------------------------------------------------
  let panel = null;

  function closePanel() {
    if (!panel) return;
    const { host, trigger, onKeydown, onPointerdown } = panel;
    document.removeEventListener("keydown", onKeydown, true);
    document.removeEventListener("pointerdown", onPointerdown, true);
    host.remove();
    panel = null;
    if (trigger && trigger.isConnected) {
      try { trigger.focus(); } catch (_) { /* ignore */ }
    }
  }

  function renderDrill(box, items) {
    let index = 0;
    let correctCount = 0;
    const answers = [];

    function showItem() {
      box.replaceChildren();
      const item = items[index];
      const meta = el("div", "drill-meta");
      meta.append(
        el("span", "", `Message ${index + 1} of ${items.length}`),
        el("span", "", `${correctCount} correct so far`)
      );
      const msg = el("div", "drill-msg", item.message);
      msg.tabIndex = -1;

      const choices = el("div", "choices");
      const safeBtn = el("button", "", "Looks legitimate");
      safeBtn.type = "button";
      const scamBtn = el("button", "", "Likely a scam");
      scamBtn.type = "button";
      choices.append(safeBtn, scamBtn);

      const feedback = el("div", "feedback");
      feedback.setAttribute("role", "status");
      feedback.hidden = true;

      function answer(chosenIsScam) {
        const ok = chosenIsScam === Boolean(item.is_scam);
        if (ok) correctCount++;
        answers.push({ item, ok });
        choices.hidden = true;
        feedback.replaceChildren();
        feedback.append(
          el("strong", "", ok ? "Correct. " : "Not quite. "),
          document.createTextNode(`This message is ${item.is_scam ? "likely a scam" : "legitimate"}. `),
          el("div", "why", item.tell || "")
        );
        const nextBtn = el("button", "primary-btn", index + 1 < items.length ? "Next message" : "See results");
        nextBtn.type = "button";
        nextBtn.id = "nextDrill";
        nextBtn.addEventListener("click", () => {
          index++;
          if (index < items.length) showItem();
          else finish();
        });
        feedback.appendChild(nextBtn);
        feedback.hidden = false;
        nextBtn.focus();
      }

      safeBtn.addEventListener("click", () => answer(false));
      scamBtn.addEventListener("click", () => answer(true));
      box.append(meta, msg, choices, feedback);
      msg.focus();
    }

    function finish() {
      box.replaceChildren();
      const title = el("div", "label", `You got ${correctCount} of ${items.length} right.`);
      title.tabIndex = -1;
      const list = el("ul", "review-list");
      answers.forEach(({ item, ok }) => {
        const li = el("li");
        li.append(
          el("span", ok ? "ok" : "no", ok ? "Correct — " : "Not quite — "),
          el("span", "", item.message),
          el("div", "why", item.tell || "")
        );
        list.appendChild(li);
      });
      const again = el("button", "primary-btn", "Practice another set");
      again.type = "button";
      again.addEventListener("click", () => startDrill());
      box.append(title, list, again);
      title.focus();
    }

    showItem();
  }

  async function startDrill() {
    if (!panel) return;
    const { practiceBtn, drillBox, originalText, drillStatus } = panel;
    practiceBtn.disabled = true;
    practiceBtn.textContent = "Preparing practice…";
    drillStatus.textContent = "";
    try {
      const resp = await sendToBackground({
        type: "drill",
        text: originalText,
        channel: currentChannel(),
        n: 3,
      });
      if (!panel || panel.practiceBtn !== practiceBtn) return;
      if (!resp || !resp.ok || !resp.data || !Array.isArray(resp.data.drill) || !resp.data.drill.length) {
        drillStatus.textContent = (resp && resp.error) || "Practice is unavailable right now.";
        drillStatus.setAttribute("role", "alert");
        return;
      }
      drillBox.hidden = false;
      renderDrill(drillBox, resp.data.drill.slice(0, 3));
    } finally {
      if (panel && panel.practiceBtn === practiceBtn) {
        practiceBtn.disabled = false;
        practiceBtn.textContent = "Practice a similar message";
      }
    }
  }

  function showPanel(rec, triggerButton) {
    closePanel();
    const r = rec.displayResult;
    if (!r) return;

    const { host, root } = makeShadowHost("display:contents;");
    const card = el("div", `panel ${toneFor(r.label)}`);
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "false");
    card.setAttribute("aria-labelledby", "chitthiai-panel-title");

    const head = el("div", "head");
    const brand = el("div", "brand");
    const title = el("span", "", "ChitthiAI");
    title.id = "chitthiai-panel-title";
    brand.append(shieldSvg(), title);
    const closeBtn = el("button", "close", "×");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", "Close review panel");
    closeBtn.addEventListener("click", closePanel);
    head.append(brand, closeBtn);

    const scoreRow = el("div", "score-row");
    scoreRow.append(el("span", "score", String(r.risk_score ?? 0)), el("span", "score-max", "/ 100 risk"));
    const verdictRow = el("div", "verdict-row");
    verdictRow.append(el("span", "pill", r.label || "Suspicious"));

    let metaText = "On-device check · nothing sent from your browser";
    if (rec.usedFallback) {
      metaText = rec.cloudReason && /rate|many|429/i.test(rec.cloudReason)
        ? "Rate limited — showing on-device result"
        : "Cloud scan unavailable — showing on-device result";
    } else if (rec.displaySource === "cloud") {
      metaText = `Cloud AI check · ${r.provider && r.provider !== "heuristic" ? r.provider : "review service"}`;
    }
    const meta = el("div", "meta", metaText);
    card.append(head, scoreRow, verdictRow, meta);

    if (r.injection_detected) {
      card.appendChild(el("div", "note", "This message contains hidden instructions aimed at AI tools. Treat it with extra caution."));
    } else if (rec.usedFallback) {
      card.appendChild(el("div", "note", metaText));
    }

    const flags = Array.isArray(r.flags) ? r.flags.slice(0, 5) : [];
    const flagSection = el("div", "section");
    flagSection.appendChild(el("div", "label", "Why it looks this way"));
    if (flags.length) {
      flags.forEach((f) => {
        const row = el("div", `flag ${catClass(f.category)}`);
        const top = el("div", "flag-top");
        top.append(
          el("span", "cat-pill", CATEGORY_LABELS[f.category] || "Other"),
          el("strong", "", `“${f.phrase || ""}”`)
        );
        row.append(top, el("div", "why", f.why || ""));
        flagSection.appendChild(row);
      });
    } else {
      flagSection.appendChild(el("div", "why", "No strong scam patterns stood out in this message."));
    }
    card.appendChild(flagSection);

    const tipsSection = el("div", "section");
    tipsSection.appendChild(el("div", "label", "What to remember"));
    const tipsList = el("ul", "tips");
    (r.teach_tips || []).slice(0, 3).forEach((tip) => tipsList.appendChild(el("li", "", tip)));
    if (!tipsList.children.length) {
      tipsList.appendChild(el("li", "", "Verify unexpected money or login requests through an official app or number you already trust."));
    }
    tipsSection.appendChild(tipsList);
    card.appendChild(tipsSection);

    const actionBox = el("div", `action ${toneFor(r.label)}`);
    actionBox.append(
      el("div", "action-label", "Recommended next step"),
      el("div", "", r.safe_next_action || "Verify through an official channel you already use.")
    );
    card.appendChild(actionBox);

    const practiceBtn = el("button", "practice-btn", "Practice a similar message");
    practiceBtn.type = "button";
    practiceBtn.addEventListener("click", startDrill);
    const drillStatus = el("div", "error-text");
    const drillBox = el("div", "drill-box");
    drillBox.hidden = true;
    card.append(practiceBtn, drillStatus, drillBox);

    root.appendChild(card);
    document.documentElement.appendChild(host);

    const onKeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closePanel();
      }
    };
    const onPointerdown = (e) => {
      if (panel && !e.composedPath().includes(host)) closePanel();
    };
    document.addEventListener("keydown", onKeydown, true);
    document.addEventListener("pointerdown", onPointerdown, true);

    panel = { host, root, trigger: triggerButton, practiceBtn, drillBox, drillStatus, originalText: rec.text, onKeydown, onPointerdown };
    closeBtn.focus();
  }

  // ------------------------------------------------------------------
  // Badges and per-element records
  // ------------------------------------------------------------------
  function makeBadgeAdapter(elTarget, adapter) {
    const { host, root } = makeShadowHost("display:inline-flex;margin:4px 6px 4px 0;vertical-align:middle;max-width:100%;");
    const btn = el("button", "badge tone-safe", "ChitthiAI");
    btn.type = "button";
    root.appendChild(btn);
    try { adapter.attach(elTarget, host); } catch (_) { return null; }

    let currentRec = null;
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (currentRec && currentRec.displayResult) showPanel(currentRec, btn);
    });

    return {
      host,
      remove() {
        host.remove();
      },
      render(rec, pending) {
        currentRec = rec;
        btn.className = "badge";
        if (pending) {
          btn.classList.add("tone-suspicious");
          btn.textContent = "ChitthiAI: checking…";
          btn.disabled = false;
          btn.title = "Checking with ChitthiAI cloud AI";
          return;
        }
        const r = rec.displayResult;
        btn.classList.add(toneFor(r.label));
        btn.textContent = `${r.label} · ${r.risk_score}`;
        btn.title = rec.usedFallback
          ? "Cloud scan unavailable — showing on-device result. Click for details."
          : "Click for ChitthiAI review details";
      },
    };
  }

  function enqueue(task) {
    queue.push(task);
    pump();
  }

  function pump() {
    while (activeWorkers < 2 && queue.length) {
      const task = queue.shift();
      activeWorkers++;
      Promise.resolve()
        .then(task)
        .catch(() => {})
        .finally(() => {
          activeWorkers--;
          pump();
        });
    }
  }

  async function runCloudCheck(elTarget, rec) {
    if (rec.pending || rec.aiResult || localBelowThreshold(rec)) return;
    rec.pending = true;
    rec.displayResult = rec.local;
    rec.displaySource = "local";
    rec.usedFallback = false;
    if (rec.badge && elTarget.isConnected) rec.badge.render(rec, true);

    const resp = await sendToBackground({ type: "analyze", text: rec.text, channel: currentChannel() });
    rec.pending = false;

    // User switched to on-device mode (or disabled badges) while waiting: drop result.
    if (settings.mode !== "cloud" || !settings.enabled) return;

    if (resp && resp.ok && resp.data && typeof resp.data.risk_score === "number") {
      if (cache.size > CACHE_LIMIT) cache.clear();
      cache.set(rec.text, resp.data);
      rec.aiResult = resp.data;
      rec.cloudError = "";
    } else {
      rec.cloudError = (resp && resp.error) || "Cloud scan failed";
    }
    applyDisplay(rec);
    if (rec.badge && elTarget.isConnected) rec.badge.render(rec, false);
  }

  function localBelowThreshold(rec) {
    return rec.local.risk_score < ESCALATE_AT;
  }

  function applyDisplay(rec) {
    if (settings.mode !== "cloud" || localBelowThreshold(rec)) {
      rec.displayResult = rec.local;
      rec.displaySource = "local";
      rec.usedFallback = false;
      return;
    }
    if (rec.aiResult) {
      rec.displayResult = rec.aiResult;
      rec.displaySource = "cloud";
      rec.usedFallback = false;
      return;
    }
    rec.displayResult = rec.local;
    rec.displaySource = "local";
    rec.usedFallback = Boolean(rec.cloudError);
  }

  const ADAPTERS = [
    {
      host: /mail\.google\.com$/,
      targets: () => document.querySelectorAll("div.a3s"),
      text: (node) => node.innerText || node.textContent || "",
      attach: (node, badge) => node.prepend(badge),
    },
    {
      host: /mail\.google\.com$/,
      targets: () => document.querySelectorAll("tr.zA"),
      text: (node) =>
        `${node.querySelector(".bog")?.innerText || ""} ${node.querySelector(".y2")?.innerText || ""}`.trim(),
      attach: (node, badge) => {
        const cell = node.querySelector(".xT") || node.querySelector(".bog")?.parentElement || node;
        cell.appendChild(badge);
      },
    },
    {
      host: /web\.whatsapp\.com$/,
      targets: () => document.querySelectorAll("div.message-in"),
      text: (node) => node.querySelector("span.selectable-text")?.innerText || "",
      attach: (node, badge) => {
        (node.querySelector(".copyable-text") || node).appendChild(badge);
      },
    },
  ];

  function processElement(adapter, node) {
    if (scanned.has(node)) return;
    scanned.add(node);

    const text = (adapter.text(node) || "").trim();
    if (text.length < 15 || text.length > 5000) return;

    const local = RULES.score(text, currentChannel());
    const rec = {
      text,
      local,
      aiResult: null,
      pending: false,
      cloudError: "",
      badge: null,
      displayResult: local,
      displaySource: "local",
      usedFallback: false,
    };
    applyDisplay(rec);
    const badge = makeBadgeAdapter(node, adapter);
    rec.badge = badge;
    if (!badge) return;
    badge.render(rec, false);

    records.set(node, rec);
    tracked.add(node);
    if (settings.mode === "cloud" && !localBelowThreshold(rec)) {
      if (cache.has(text)) {
        rec.aiResult = cache.get(text);
        applyDisplay(rec);
        badge.render(rec, false);
      } else {
        enqueue(() => runCloudCheck(node, rec));
      }
    }
  }

  function clearAllBadges() {
    for (const node of tracked) {
      const rec = records.get(node);
      if (rec && rec.badge) rec.badge.remove();
    }
    tracked.clear();
    records = new WeakMap();
    scanned = new WeakSet();
    queue.length = 0;
    cache.clear();
  }

  function scan() {
    if (!settings.enabled) return;
    for (const node of tracked) {
      if (!node.isConnected) tracked.delete(node);
    }
    for (const adapter of ADAPTERS) {
      if (!adapter.host.test(location.hostname)) continue;
      for (const node of adapter.targets()) processElement(adapter, node);
    }
  }

  // Debounced rescan that ignores mutations caused by our own badge hosts.
  let timer = null;
  const observer = new MutationObserver((mutations) => {
    const hasExternal = mutations.some((m) => {
      if (!(m.target instanceof Element)) return true;
      return !m.target.closest(".chitthiai-host");
    });
    if (!hasExternal) return;
    clearTimeout(timer);
    timer = setTimeout(scan, 1200);
  });

  function startObserver() {
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  if (hasChrome && chrome.storage) {
    chrome.storage.sync.get({ enabled: true, mode: "private" }, (s) => {
      settings.enabled = Boolean(s.enabled);
      settings.mode = s.mode === "cloud" ? "cloud" : "private";
      startObserver();
      scan();
    });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area && area !== "sync") return;
      if (!changes.enabled && !changes.mode) return;
      if (changes.enabled) settings.enabled = Boolean(changes.enabled.newValue);
      if (changes.mode) settings.mode = changes.mode.newValue === "cloud" ? "cloud" : "private";
      closePanel();
      clearAllBadges();
      if (settings.enabled) scan();
    });
  } else {
    startObserver();
    scan();
  }
})();
