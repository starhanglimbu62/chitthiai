(() => {
  "use strict";

  const RULES = globalThis.ChitthiAIRules;
  const ESCALATE_AT = 30;
  const CATEGORY_LABELS = {
    urgency: "Urgency",
    payment: "Payment",
    link: "Link",
    authority: "Authority",
    reward: "Reward",
    other: "Other",
  };

  const modeOnDeviceBtn = document.getElementById("modeOnDevice");
  const modeCloudBtn = document.getElementById("modeCloud");
  const modeSummary = document.getElementById("modeSummary");
  const cloudNote = document.getElementById("cloudNote");
  const searchInput = document.getElementById("search");
  const noResults = document.getElementById("noResults");

  let mode = "private";
  const stateByRow = new Map();
  const rows = Array.from(document.querySelectorAll(".mailrow"));
  const cloudQueue = [];
  let activeCloud = 0;

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function toneFor(label) {
    if (label === "High Risk") return "tone-high";
    if (label === "Suspicious") return "tone-suspicious";
    return "tone-safe";
  }

  function catClass(cat) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, cat) ? `cat-${cat}` : "cat-other";
  }

  function displayFor(state) {
    const local = state.local;
    if (mode !== "cloud" || local.risk_score < ESCALATE_AT) {
      return { result: local, meta: "On-device rules · checked in your browser, nothing sent", fallback: false };
    }
    if (state.cloud) {
      const who = state.cloud.provider && state.cloud.provider !== "heuristic" ? ` (${state.cloud.provider})` : "";
      return { result: state.cloud, meta: `Cloud AI review${who}`, fallback: false };
    }
    if (state.error) {
      const rateLimited = /rate|many|429/i.test(state.error);
      return {
        result: local,
        meta: rateLimited
          ? "Rate limited — showing on-device result"
          : "Cloud scan unavailable — showing on-device result",
        fallback: true,
      };
    }
    return {
      result: local,
      meta: state.pending
        ? "On-device result shown while cloud AI checks this message…"
        : "On-device rules · checked in your browser",
      fallback: false,
    };
  }

  function renderExplain(state) {
    const box = state.explain;
    box.replaceChildren();
    const { result, meta } = displayFor(state);
    const tone = toneFor(result.label);

    const head = el("div", `explain-head ${tone}`);
    head.append(el("span", "pill", result.label), el("span", "meta", `Risk score ${result.risk_score} / 100 · ${meta}`));
    box.appendChild(head);

    const fullLabel = el("div", "label", "Full message checked");
    const quote = el("div", "full-msg", state.fullText);
    box.append(fullLabel, quote);

    const flags = Array.isArray(result.flags) ? result.flags : [];
    box.appendChild(el("div", "label", "Why it looks this way"));
    if (flags.length) {
      const list = el("ul", "flag-list");
      flags.slice(0, 6).forEach((f) => {
        const cat = CATEGORY_LABELS[f.category] ? f.category : "other";
        const li = el("li", `flag ${catClass(cat)}`);
        const top = el("div", "flag-top");
        top.append(
          el("span", "cat-pill", CATEGORY_LABELS[cat]),
          el("strong", "", `“${f.phrase || ""}”`)
        );
        li.append(top, el("div", "why", f.why || ""));
        list.appendChild(li);
      });
      box.appendChild(list);
    } else {
      box.appendChild(el("p", "meta", "No strong scam patterns stood out in the wording. Still verify unexpected payment or login requests independently."));
    }

    box.appendChild(el("div", "label", "What to remember"));
    const tips = el("ul", "tips");
    (result.teach_tips || []).forEach((tip) => tips.appendChild(el("li", "", tip)));
    if (!tips.children.length) tips.appendChild(el("li", "", "Confirm requests through an official app or phone number you already trust."));
    box.appendChild(tips);

    const action = el("div", `action ${tone}`);
    action.append(el("div", "action-label", "Recommended next step"), el("p", "", result.safe_next_action || ""));
    box.appendChild(action);
  }

  function renderRow(state) {
    const { result } = displayFor(state);
    const slot = state.badgeSlot;
    slot.replaceChildren();
    const btn = el("button", `badge ${toneFor(result.label)}`, `${result.label} · ${result.risk_score}`);
    btn.type = "button";
    btn.setAttribute("aria-expanded", state.explain.hidden ? "false" : "true");
    btn.setAttribute("aria-controls", state.explain.id);
    btn.setAttribute(
      "aria-label",
      `${result.label}, risk score ${result.risk_score} out of 100. ${state.explain.hidden ? "Show" : "Hide"} explanation.`
    );
    btn.addEventListener("click", () => {
      state.explain.hidden = !state.explain.hidden;
      if (!state.explain.hidden) renderExplain(state);
      btn.setAttribute("aria-expanded", state.explain.hidden ? "false" : "true");
      btn.setAttribute(
        "aria-label",
        `${result.label}, risk score ${result.risk_score} out of 100. ${state.explain.hidden ? "Show" : "Hide"} explanation.`
      );
    });
    slot.appendChild(btn);
    if (!state.explain.hidden) renderExplain(state);
  }

  function pumpCloud() {
    while (activeCloud < 2 && cloudQueue.length) {
      const task = cloudQueue.shift();
      activeCloud++;
      Promise.resolve()
        .then(task)
        .catch(() => {})
        .finally(() => {
          activeCloud--;
          pumpCloud();
        });
    }
  }

  async function cloudCheck(state) {
    if (mode !== "cloud" || state.local.risk_score < ESCALATE_AT || state.cloud || state.pending) return;
    state.pending = true;
    state.error = "";
    renderRow(state);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch("/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: state.fullText, channel: "email" }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (mode !== "cloud") return;
      if (response.ok && data && typeof data.risk_score === "number") {
        state.cloud = data;
      } else {
        state.error = (data && data.error) || `Request failed (HTTP ${response.status})`;
      }
    } catch (err) {
      if (mode !== "cloud") return;
      state.error = err && err.name === "AbortError" ? "Request timed out" : "Network error";
    } finally {
      clearTimeout(timer);
      state.pending = false;
      renderRow(state);
    }
  }

  function setMode(next) {
    mode = next === "cloud" ? "cloud" : "private";
    const cloud = mode === "cloud";
    modeOnDeviceBtn.classList.toggle("active", !cloud);
    modeCloudBtn.classList.toggle("active", cloud);
    modeOnDeviceBtn.setAttribute("aria-pressed", cloud ? "false" : "true");
    modeCloudBtn.setAttribute("aria-pressed", cloud ? "true" : "false");
    cloudNote.hidden = !cloud;
    modeSummary.textContent = cloud
      ? "Cloud AI scan is on. Only messages with local warning signs (score 30+) are sent for AI review."
      : "All 7 messages below are synthetic examples. Badges run on-device in your browser and send nothing over the network.";

    cloudQueue.length = 0;
    for (const state of stateByRow.values()) {
      state.cloud = null;
      state.error = "";
      state.pending = false;
      renderRow(state);
      if (cloud && state.local.risk_score >= ESCALATE_AT) {
        cloudQueue.push(() => cloudCheck(state));
      }
    }
    pumpCloud();
  }

  modeOnDeviceBtn.addEventListener("click", () => setMode("private"));
  modeCloudBtn.addEventListener("click", () => setMode("cloud"));

  searchInput.addEventListener("input", () => {
    const query = searchInput.value.trim().toLowerCase();
    let visible = 0;
    for (const state of stateByRow.values()) {
      const haystack = `${state.row.querySelector(".from").textContent} ${state.row.textContent} ${state.fullText}`.toLowerCase();
      const show = !query || haystack.includes(query);
      state.row.hidden = !show;
      if (show) visible++;
    }
    noResults.hidden = visible > 0;
  });

  rows.forEach((row) => {
    const fullText = row.dataset.full || "";
    const state = {
      row,
      fullText,
      local: RULES.score(fullText, "email"),
      cloud: null,
      pending: false,
      error: "",
      badgeSlot: row.querySelector(".badge-slot"),
      explain: row.querySelector(".explain"),
    };
    stateByRow.set(row, state);
    renderRow(state);
  });
})();
