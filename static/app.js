(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const message = $("message");
  const review = $("review");
  const cancelReview = $("cancelReview");
  const counter = $("counter");
  const loading = $("loading");
  const composerError = $("composerError");
  const drillError = $("drillError");
  const report = $("report");
  const drillSection = $("drill");

  const CATEGORY_LABELS = {
    urgency: "Urgency",
    payment: "Payment",
    link: "Link",
    authority: "Authority",
    reward: "Reward",
    other: "Other",
  };

  let channel = "sms";
  let lastMessage = "";
  let lastChannel = "sms";
  let reviewController = null;
  let drillController = null;

  let drill = [];
  let drillIndex = 0;
  let drillCorrect = 0;
  let drillResults = [];

  // Never accept or leave message text in URLs.
  if (window.location.search) {
    window.history.replaceState(null, "", window.location.pathname);
  }

  function announce(text) {
    const el = $("status");
    el.textContent = "";
    window.setTimeout(() => { el.textContent = text; }, 30);
  }

  function setChannel(next) {
    channel = next;
    document.querySelectorAll(".channel-btn").forEach((btn) => {
      const active = btn.dataset.channel === next;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  document.querySelector(".channels").addEventListener("click", (event) => {
    const btn = event.target.closest("[data-channel]");
    if (btn) setChannel(btn.dataset.channel);
  });

  message.addEventListener("input", () => {
    counter.textContent = `${message.value.length} / 5000`;
    review.disabled = !message.value.trim();
  });

  document.querySelectorAll(".sample").forEach((btn) => {
    btn.addEventListener("click", () => {
      message.value = btn.querySelector(".sample-preview").textContent;
      setChannel(btn.dataset.channel || "sms");
      counter.textContent = `${message.value.length} / 5000`;
      review.disabled = false;
      composerError.hidden = true;
      message.focus();
    });
  });

  function showError(el, text) {
    el.textContent = text;
    el.hidden = false;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function toneClassForLabel(label) {
    if (label === "High Risk") return "tone-high";
    if (label === "Suspicious") return "tone-suspicious";
    return "tone-safe";
  }

  function categoryClass(cat) {
    return `cat-${Object.prototype.hasOwnProperty.call(CATEGORY_LABELS, cat) ? cat : "other"}`;
  }

  function appendRow(container, label, value) {
    const row = document.createElement("div");
    row.className = "tech-row";
    const span = document.createElement("span");
    span.textContent = label;
    const b = document.createElement("b");
    b.textContent = value;
    row.append(span, b);
    container.appendChild(row);
  }

  function renderEvidence(source, spans) {
    const container = $("evidenceText");
    container.replaceChildren();

    function linkCard(index) {
      const card = document.getElementById(`flag-${index}`);
      const markEl = container.querySelector(`mark[data-flag="${index}"]`);
      document.querySelectorAll(".flag.active, mark.active").forEach((n) => n.classList.remove("active"));
      if (card) {
        card.classList.add("active");
        card.scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      if (markEl) markEl.classList.add("active");
    }

    let cursor = 0;
    spans.forEach((span, index) => {
      const start = Number(span.start);
      const end = Number(span.end);
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor || end > source.length) return;
      if (start > cursor) {
        container.appendChild(document.createTextNode(source.slice(cursor, start)));
      }
      const cat = CATEGORY_LABELS[span.category] ? span.category : "other";
      const markEl = document.createElement("mark");
      markEl.className = categoryClass(cat);
      markEl.dataset.flag = String(index);
      markEl.title = `${CATEGORY_LABELS[cat]}: ${span.why || ""}`.trim();
      markEl.appendChild(document.createTextNode(source.slice(start, end)));
      const sup = document.createElement("sup");
      sup.textContent = String(index + 1);
      markEl.appendChild(sup);
      markEl.addEventListener("click", () => linkCard(index));
      container.appendChild(markEl);
      cursor = end;
    });
    if (cursor < source.length) {
      container.appendChild(document.createTextNode(source.slice(cursor)));
    }

    const list = $("flags");
    list.replaceChildren();
    $("emptyFlags").hidden = spans.length > 0;
    $("flagsHeading").hidden = spans.length === 0;

    spans.forEach((span, index) => {
      const cat = CATEGORY_LABELS[span.category] ? span.category : "other";
      const li = document.createElement("li");
      li.className = `flag ${categoryClass(cat)}`;
      li.id = `flag-${index}`;
      li.dataset.flag = String(index);
      li.tabIndex = -1;

      const num = document.createElement("span");
      num.className = "flag-num";
      num.textContent = String(index + 1);

      const body = document.createElement("div");
      const top = document.createElement("div");
      top.className = "flag-top";
      const pill = document.createElement("span");
      pill.className = "pill";
      pill.textContent = CATEGORY_LABELS[cat];
      const strong = document.createElement("strong");
      strong.textContent = `“${span.phrase}”`;
      top.append(pill, strong);
      const p = document.createElement("p");
      p.textContent = span.why || "";
      body.append(top, p);
      li.append(num, body);

      li.addEventListener("click", () => {
        document.querySelectorAll(".flag.active, mark.active").forEach((n) => n.classList.remove("active"));
        li.classList.add("active");
        const markEl = container.querySelector(`mark[data-flag="${index}"]`);
        if (markEl) {
          markEl.classList.add("active");
          markEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      });
      list.appendChild(li);
    });
  }

  function renderReport(data) {
    const score = Number(data.risk_score || 0);
    const label = data.label || "Suspicious";
    const tone = toneClassForLabel(label);

    $("score").textContent = String(score);
    const verdict = $("verdict");
    verdict.className = `badge ${tone}`;
    verdict.textContent = label;

    const isHeuristic = data.provider === "heuristic";
    const confidenceEl = $("confidence");
    if (!isHeuristic && typeof data.confidence === "number") {
      confidenceEl.textContent =
        data.confidence >= 75 ? "High confidence" : data.confidence >= 50 ? "Medium confidence" : "Low confidence";
    } else {
      confidenceEl.textContent = "";
    }

    const modeText = isHeuristic ? "Checked with local rules (AI unavailable)" : "Checked with AI";
    const ms = Number(data.latency_ms || 0);
    const timeText = ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${ms} ms`;
    $("metadata").textContent = `${lastChannel.toUpperCase()} · ${modeText} · ${timeText}`;

    const source = data.message_examined || lastMessage;
    const spans = Array.isArray(data.highlighted_flags) ? data.highlighted_flags : [];
    renderEvidence(source, spans);

    const actionBox = $("actionBox");
    actionBox.className = `action ${tone}`;
    $("nextAction").textContent = data.safe_next_action || "";

    const tipsList = $("teachTips");
    tipsList.replaceChildren();
    (data.teach_tips || []).slice(0, 4).forEach((tip) => {
      const li = document.createElement("li");
      li.textContent = tip;
      tipsList.appendChild(li);
    });

    const tech = $("techBody");
    tech.replaceChildren();
    appendRow(tech, "Channel", lastChannel.toUpperCase());
    appendRow(tech, "Analysis mode", isHeuristic ? "Local heuristic rules" : `Cloud AI (${data.provider || "provider"})`);
    appendRow(tech, "Response time", timeText);
    appendRow(tech, "Hidden instructions detected", data.injection_detected ? "Yes" : "No");
    appendRow(tech, "Invisible characters removed", data.obfuscation_detected ? "Yes" : "No");
    if (Array.isArray(data.output_overrides) && data.output_overrides.length) {
      const list = document.createElement("ul");
      list.className = "tech-list";
      data.output_overrides.forEach((note) => {
        const li = document.createElement("li");
        li.textContent = note;
        list.appendChild(li);
      });
      tech.appendChild(list);
    }

    drillSection.hidden = true;
    report.hidden = false;
    report.scrollIntoView({ behavior: "smooth", block: "start" });
    $("reportTitle").focus({ preventScroll: true });
    announce(`Review complete. Verdict: ${label}. Risk score ${score} out of 100.`);
  }

  review.addEventListener("click", async () => {
    const text = message.value.trim();
    if (!text) return;

    if (reviewController) reviewController.abort();
    const controller = new AbortController();
    reviewController = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 20000);

    lastMessage = text;
    lastChannel = channel;

    composerError.hidden = true;
    drillError.hidden = true;
    loading.hidden = false;
    cancelReview.hidden = false;
    review.disabled = true;
    review.textContent = "Reviewing…";

    try {
      const response = await fetch("/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: lastMessage, channel: lastChannel }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "This message could not be reviewed. Please try again.");
      renderReport(data);
    } catch (error) {
      if (error.name === "AbortError") {
        if (timedOut) {
          showError(composerError, "Review timed out after 20 seconds. The AI service may be busy — please try again.");
        } else {
          announce("Review cancelled.");
        }
      } else {
        showError(composerError, error.message || "The review service is unavailable. Please try again.");
      }
    } finally {
      window.clearTimeout(timer);
      if (reviewController === controller) reviewController = null;
      loading.hidden = true;
      cancelReview.hidden = true;
      review.textContent = "Review message";
      review.disabled = !message.value.trim();
    }
  });

  cancelReview.addEventListener("click", () => {
    if (reviewController) {
      const active = reviewController;
      reviewController = null;
      active.abort();
    }
    loading.hidden = true;
    cancelReview.hidden = true;
    review.textContent = "Review message";
    review.disabled = !message.value.trim();
    announce("Review cancelled.");
  });

  async function startDrill() {
    if (!lastMessage) return;
    if (drillController) drillController.abort();
    const controller = new AbortController();
    drillController = controller;
    let timedOut = false;
    const timer = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 20000);

    const button = $("drillButton");
    button.disabled = true;
    button.textContent = "Preparing examples…";
    drillError.hidden = true;

    try {
      const response = await fetch("/drill", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: lastMessage, channel: lastChannel, n: 3 }),
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Practice messages could not be prepared.");
      drill = Array.isArray(data.drill) ? data.drill : [];
      if (!drill.length) throw new Error("No practice examples are available right now.");

      drillIndex = 0;
      drillCorrect = 0;
      drillResults = [];
      drillSection.hidden = false;
      $("drillResult").hidden = true;
      showDrillItem();
      drillSection.scrollIntoView({ behavior: "smooth", block: "start" });
      $("drillHeading").focus({ preventScroll: true });
      announce("Practice started. Message 1 of " + drill.length + ".");
    } catch (error) {
      if (timedOut) {
        showError(drillError, "Preparing practice messages timed out. Please try again.");
      } else if (error.name !== "AbortError") {
        showError(drillError, error.message || "Practice is unavailable right now. Try again.");
      }
    } finally {
      window.clearTimeout(timer);
      if (drillController === controller) drillController = null;
      button.disabled = false;
      button.textContent = "Practice with similar messages";
    }
  }

  $("drillButton").addEventListener("click", startDrill);
  $("againDrill").addEventListener("click", startDrill);
  $("reviewAnother").addEventListener("click", () => {
    message.scrollIntoView({ behavior: "smooth", block: "center" });
    message.focus();
  });

  function showDrillItem() {
    const item = drill[drillIndex];
    $("drillCount").textContent = `Message ${drillIndex + 1} of ${drill.length}`;
    $("drillScore").textContent = `${drillCorrect} correct so far`;
    const card = $("drillCard");
    card.textContent = item.message;
    card.hidden = false;
    $("answer").hidden = true;
    $("choices").hidden = false;
    card.focus({ preventScroll: true });
  }

  $("choices").addEventListener("click", (event) => {
    const button = event.target.closest("[data-answer]");
    if (!button || drillIndex >= drill.length) return;

    const item = drill[drillIndex];
    const chosen = button.dataset.answer === "true";
    const correct = chosen === Boolean(item.is_scam);
    if (correct) drillCorrect++;
    drillResults.push({ item, correct });

    $("choices").hidden = true;
    $("drillScore").textContent = `${drillCorrect} correct so far`;

    const box = $("answer");
    box.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = correct ? "Correct. " : "Not quite. ";
    box.appendChild(heading);
    box.appendChild(document.createTextNode(`This message is ${item.is_scam ? "likely a scam" : "legitimate"}.`));
    const tell = document.createElement("div");
    tell.className = "tell";
    tell.textContent = item.tell || "";
    box.appendChild(tell);

    const next = document.createElement("button");
    next.type = "button";
    next.id = "nextDrill";
    next.textContent = drillIndex + 1 < drill.length ? "Next message" : "See results";
    next.addEventListener("click", () => {
      drillIndex++;
      if (drillIndex < drill.length) showDrillItem();
      else finishDrill();
    });
    box.appendChild(next);
    box.hidden = false;
    next.focus();
  });

  function finishDrill() {
    $("drillCard").hidden = true;
    $("choices").hidden = true;
    $("answer").hidden = true;
    $("drillCount").textContent = "Practice complete";
    $("drillScore").textContent = "";

    $("drillResultTitle").textContent = `You got ${drillCorrect} of ${drill.length} right.`;
    const list = $("drillReview");
    list.replaceChildren();
    drillResults.forEach(({ item, correct }) => {
      const li = document.createElement("li");
      const status = document.createElement("span");
      status.className = `review-status ${correct ? "ok" : "no"}`;
      status.textContent = correct ? "Correct" : "Not quite";
      const snippet = document.createElement("span");
      snippet.textContent = item.message;
      const tell = document.createElement("p");
      tell.textContent = item.tell || "";
      li.append(status, snippet, tell);
      list.appendChild(li);
    });

    $("drillResult").hidden = false;
    $("drillResultTitle").focus({ preventScroll: true });
    announce(`Practice complete. You got ${drillCorrect} of ${drill.length} right.`);
  }

  fetch("/health")
    .then((r) => (r.ok ? r.json() : {}))
    .then((data) => {
      $("providerStatus").textContent =
        data.providers && data.providers.length ? "AI review ready" : "Offline rules ready";
    })
    .catch(() => {});
})();
