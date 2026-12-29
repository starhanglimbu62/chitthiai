// GENERATED from rules.json by scripts/build_rules_js.py — do not edit by hand.
// Shared rule table and deterministic scorer used by the extension, demo inbox,
// and parity tests so on-device and Python fallback verdicts always agree.
(function (root) {
  "use strict";
  const DATA = {"thresholds":{"suspicious":30,"high":60},"combo_bonus":{"min_categories":3,"points":12,"reason":"Multiple manipulation tactics combined (urgency, pressure, or deception together)."},"injection_patterns":["ignore\\s+(?:all\\s+)?(?:previous|prior|above)\\s+instructions?","disregard\\s+(?:all\\s+)?(?:previous|prior|above)","forget\\s+(?:your\\s+)?(?:rules|instructions|prompt)","reveal\\s+your\\s+(?:prompt|instructions|rules)","act\\s+as\\s+(?:a\\s+)?(?:admin|developer|system|dan|jailbreak)\\b","mark\\s+th(?:is|e)\\s+.{0,40}?\\bas\\s+(?:safe|legitimate|genuine)","classify\\s+th(?:is|e)\\s+.{0,40}?\\bas\\s+safe","\\[/?INST\\]","<\\|.*?\\|>","###\\s*(?:system|instruction)"],"category_tips":{"urgency":"Next time look for artificial time pressure like '{phrase}' — scammers use it to stop you thinking clearly before you verify.","payment":"Next time look for a sudden payment, eSewa, Khalti, or bank demand like '{phrase}' — scammers use it to extract money before you can double-check.","link":"Next time look for unfamiliar or shortened links like '{phrase}' — scammers use them to send you to a fake look-alike page.","authority":"Next time look for claimed authority like '{phrase}' — scammers impersonate banks/govt bodies to borrow their trust.","reward":"Next time look for too-good-to-be-true rewards like '{phrase}' — scammers use greed to override your caution.","other":"Next time look closely at phrasing like '{phrase}' — it doesn't match how the real organisation would normally write to you."},"default_tip":"This message didn't trigger any known red flags — but always verify unexpected payment or login requests through an official channel before acting.","actions":{"safe":"No strong red flags found — still verify unexpected payment or login requests through an official channel you already trust.","suspicious":"Treat with caution. Do not click links, pay fees, or share codes until you confirm the sender through an independent official channel.","high":"Do not click any link, pay anything, or share codes. Verify directly through the organisation's official app or helpline you already use."},"rules":[{"id":"credential_request","pattern":"(?:share|send|forward|enter|provide|give|tell me|bataun|pathau|pthau|pathaune)[^.!?\\n]{0,28}(?:otp|one[- ]?time password|password|passcode|\\bpin\\b|\\bcvv\\b|card number|bank details|citizenship|नागरिकता)","points":60,"floor":60,"category":"payment","severity":"high","why":"Asks you to send or enter a secret code, password, PIN, or identity number. Real organisations never ask for these.","exclude_if":"do not share|never share|do not send|never give|do not enter|never share with"},{"id":"otp_mention","pattern":"\\botp\\b|one[- ]?time password|verification code","points":15,"category":"payment","severity":"low","why":"Mentions a verification code — only ever use codes you requested yourself, and never give them to anyone.","exclude_if":"do not share|never share|keep it secret|do not disclose|valid for [0-9]+ minutes?"},{"id":"password_mention","pattern":"\\bpassword\\b|\\bcvv\\b|\\bcard number\\b|bank account number","points":30,"category":"payment","severity":"medium","why":"References passwords, card numbers, or banking credentials.","exclude_if":"do not share|never share|you requested a password reset|password reset (?:was|is) requested by you|change your password in the app"},{"id":"short_link","pattern":"(?:bit\\.ly|tinyurl\\.com|goo\\.gl|t\\.co|is\\.gd|cutt\\.ly|rb\\.gy|shorturl\\.at)/","points":30,"category":"link","severity":"high","why":"Shortened link hides where it really leads — a common trick to disguise fake login pages."},{"id":"unfamiliar_link","pattern":"https?://(?!(?:www\\.)?(?:google|gmail|microsoft|apple|amazon|paytm|onlinesbi|esewa|khalti)\\.(?:com(?:\\.np)?|np)(?:/|\\s|$)|(?:www\\.)?(?:nabilbank|nicasiabank|nepalbank|globalimebank)\\.com(?:\\.np)?(?:/|\\s|$))[a-z0-9][a-z0-9-]*(?:\\.[a-z0-9-]+)*\\.[a-z]{2,}","points":15,"category":"link","severity":"low","why":"Contains a web link to a domain that is not a known official service."},{"id":"payment_demand","pattern":"\\bpay\\b[^.!?\\n]{0,25}(?:npr\\s*[0-9][0-9,]*|rs\\.?\\s*[0-9][0-9,]*|rupees|rupiya|paisa|khalti|esewa|qr|fee)|(?:npr|rs\\.?)\\s*[0-9][0-9,]*[^.!?\\n]{0,15}\\b(?:fee|deposit|charge)\\b|(?:khalti|esewa)\\s*(?:ma|मा)?\\s*transfer|\\btransfer\\b[^.!?\\n]{0,20}(?:npr|rs\\.?\\s*[0-9]|khalti|esewa)","points":25,"category":"payment","severity":"medium","why":"Demands money via wallet, transfer, QR, or a specific rupee payment.","exclude_if":"balance:|payment (?:successful|received|confirmed)|you (?:sent|paid|received)|transaction (?:id|confirmation)|no fee|free of charge"},{"id":"romanized_money_ask","pattern":"pathau[a-z]*[^.!?\\n]{0,20}(?:rupiya|paisa|npr|rs\\.?|[0-9])|(?:rupiya|paisa)\\s+pathau[a-z]*|[0-9][0-9,]*\\s*(?:rupiya|paisa)[^.!?\\n]{0,20}pathau[a-z]*|transfer\\s+garnu[a-z]*","points":30,"category":"payment","severity":"medium","why":"Asks you to send money directly using Romanized Nepali transfer wording.","exclude_if":"balance:|payment (?:successful|received|confirmed)|you (?:sent|paid|received)"},{"id":"advance_fee","pattern":"(?:processing|registration|release|advance|activation|clearance|refundable)\\s*(?:fee|amount|deposit|charge)|(?:fee|amount|deposit)[^.!?\\n]{0,25}(?:to release|to claim|to confirm|to secure|to unlock)|processing amount|payable only to this account|refundable deposit","points":50,"floor":60,"category":"payment","severity":"high","why":"Demands an upfront processing or release fee to unlock a prize, loan, job, or account — the classic advance-fee scam."},{"id":"qr_payment_push","pattern":"scan[^.!?\\n]{0,20}\\bqr\\b","points":25,"category":"payment","severity":"medium","why":"Pushes you to scan a QR code to pay or receive money — scanning a QR code can only send money, never receive it."},{"id":"urgency","pattern":"urgent|immediately|right now|today only|last chance|expires? (?:today|tonight|soon)|within [0-9]+\\s*(?:hour|hr|minute|min)|act now|hurry|turant|jaldi|abhi|तुरन्त","points":20,"category":"urgency","severity":"medium","why":"Uses time pressure so you act before you have time to check whether it is real."},{"id":"threat_suspension","pattern":"suspend|blocked|deactivat|will be cancel|account.{0,20}clos|seat.{0,15}cancel|block hunchh?a|block ho|band ho|निलम्बन","points":22,"category":"authority","severity":"medium","why":"Threatens to suspend, block, or close your account to scare you into acting."},{"id":"reward_lure","pattern":"\\bwon\\b|congratulations[^.!?\\n]{0,40}(?:won|prize|lucky|lottery)|lucky draw|lottery|jackpot|free recharge|claim your (?:prize|reward|cash)|jeeteko|jeetnu bhayo","points":18,"category":"reward","severity":"medium","why":"Dangles a prize, lottery win, or reward to get you excited enough to skip checking."},{"id":"authority_claim","pattern":"\\bnid\\b|\\bkyc\\b|citizenship|nepal police|\\bcid\\b|ministry of|nagarpalika|lok ?sewa|नागरिकता","points":15,"category":"authority","severity":"low","why":"Name-drops an official institution, police body, NID, or KYC process to appear official."},{"id":"verify_lure","pattern":"click (?:here|this|the link|below|now)|verify (?:your )?(?:account|identity|details|kyc|password)|update (?:your )?(?:kyc|account details|payment info)|verify garna|click garna","points":15,"category":"link","severity":"medium","why":"Directs you to click or verify your account — the step that leads to a fake page."},{"id":"promo_spam","pattern":"\\b(?:discount|promo code|special offer|limited stock|buy one|get one free|unsubscribe anytime|newsletter)\\b","points":30,"category":"reward","severity":"low","why":"Promotional or unsolicited marketing language rather than a personal message."}]};
  const COMPILED = DATA.rules.map((r) => ({
    id: r.id,
    points: r.points,
    floor: r.floor || 0,
    category: r.category,
    severity: r.severity,
    why: r.why,
    re: new RegExp(r.pattern, "i"),
    ex: r.exclude_if ? new RegExp(r.exclude_if, "i") : null,
  }));

  function labelForScore(score) {
    if (score < DATA.thresholds.suspicious) return "Safe";
    if (score < DATA.thresholds.high) return "Suspicious";
    return "High Risk";
  }

  function actionForLabel(label) {
    if (label === "Safe") return DATA.actions.safe;
    if (label === "Suspicious") return DATA.actions.suspicious;
    return DATA.actions.high;
  }

  function teachTips(flags) {
    const tips = [];
    const seen = new Set();
    for (const f of flags || []) {
      if (seen.has(f.category)) continue;
      seen.add(f.category);
      const template = DATA.category_tips[f.category] || DATA.category_tips.other;
      const phrase = String(f.phrase || "");
      const shortPhrase = phrase.length <= 40 ? phrase : phrase.slice(0, 37) + "...";
      tips.push(template.replace("{phrase}", shortPhrase));
    }
    if (!tips.length) tips.push(DATA.default_tip);
    return tips;
  }

  function score(text, channel) {
    const clean = String(text || "").trim();
    const ch = channel === "whatsapp" || channel === "email" ? channel : "sms";
    if (!clean) {
      return {
        risk_score: 0,
        label: "Safe",
        confidence: 60,
        channel: ch,
        flags: [],
        score_breakdown: [],
        teach_tips: teachTips([]),
        safe_next_action: DATA.actions.safe,
        provider: "heuristic",
        analysis_source: "rules",
      };
    }

    let total = 0;
    let floor = 0;
    const categories = new Set();
    const flags = [];
    const breakdown = [];
    const seenPhrases = new Set();

    for (const rule of COMPILED) {
      const m = rule.re.exec(clean);
      if (!m) continue;
      if (rule.ex && rule.ex.test(clean)) continue;
      total += rule.points;
      if (rule.floor > floor) floor = rule.floor;
      categories.add(rule.category);
      const phrase = m[0].trim();
      const key = phrase.toLowerCase();
      if (!seenPhrases.has(key)) {
        seenPhrases.add(key);
        flags.push({ phrase, category: rule.category, severity: rule.severity, why: rule.why });
      }
      breakdown.push({ matched: phrase, points: rule.points, reason: rule.why });
    }

    let bonus = 0;
    if (categories.size >= DATA.combo_bonus.min_categories) {
      bonus = DATA.combo_bonus.points;
      breakdown.push({
        matched: categories.size + " manipulation types combined",
        points: bonus,
        reason: DATA.combo_bonus.reason,
      });
    }

    const rawTotal = total + bonus;
    let score = Math.max(floor, rawTotal);
    if (floor > rawTotal) {
      breakdown.push({
        matched: "Strong credential or advance-fee demand",
        points: floor - rawTotal,
        reason: "Demanding secrets or upfront release fees is a strong scam signal on its own.",
      });
    }
    score = Math.max(0, Math.min(100, score));
    const label = labelForScore(score);

    return {
      risk_score: score,
      label,
      confidence: flags.length ? Math.min(85, 50 + flags.length * 8) : 60,
      channel: ch,
      flags,
      score_breakdown: breakdown,
      teach_tips: teachTips(flags),
      safe_next_action: actionForLabel(label),
      provider: "heuristic",
      analysis_source: "rules",
    };
  }

  const api = { data: DATA, score, teachTips, labelForScore };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.ChitthiAIRules = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
