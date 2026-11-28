# ChitthiAI - Message Risk Review

AI-powered phishing and scam detection built for Nepali students.

**Read the message. Find the pressure.**

Paste an email, SMS, or WhatsApp message in English or Nepali-English (Romanized Nepali). ChitthiAI identifies the exact manipulative phrases, delivers a risk verdict, explains what to learn, and drills you against fresh variations of the same scam.

Built by **Star Hang Songmi Limbu**, Computer Engineering student at Kantipur City College, Purbanchal University.

---

## The problem

Students in Nepal encounter suspicious messages disguised as:

- Scholarship and educational opportunity announcements
- Fake job and internship offers
- eSewa and Khalti payment requests
- Bank account verification and OTP theft
- Fake government notices and NID-related requests
- WhatsApp and Messenger impersonation
- Urgent payment demands and prize scams

Most phishing detectors simply tell users that a message is dangerous.

ChitthiAI goes further.

It shows **where the manipulation happens**, explains why the message is suspicious, and trains users to recognize the next variation of the scam.

---

## Run it

```bash
cd chitthiai
python -m venv venv
venv\Scripts\pip install -r requirements.txt
venv\Scripts\uvicorn server:app --host 127.0.0.1 --port 8000
```

| URL | What it is |
|---|---|
| [http://localhost:8000](http://localhost:8000) | Main application and message forensics interface |
| [http://localhost:8000/inbox](http://localhost:8000/inbox) | Mock inbox for an offline-safe demo |
| [http://localhost:8000/health](http://localhost:8000/health) | Checks which LLM providers are available |

### Chrome extension

1. Open `chrome://extensions`
2. Enable Developer mode
3. Click **Load unpacked**
4. Select the `chitthiai/extension/` directory
5. Reload your Gmail or WhatsApp tab

Chrome does not inject extensions into tabs that were already open.

---

## Architecture

```text
                 Suspicious Message
                         |
              +----------v-----------+
              |     guardrails.py    |
              |                      |
              | INPUT GUARD          |
              | Removes prompt       |
              | injection attempts   |
              | Validates input      |
              +----------+-----------+
                         |
              +----------v-----------+
              | engine.py            |
              | grounding.py         |
              |                      |
              | DETECT               |
              | LLM-based analysis   |
              | Nepal-first scam     |
              | indicators           |
              +----------+-----------+
                         |
              +----------v-----------+
              |     guardrails.py    |
              |                      |
              | OUTPUT GUARD         |
              | Re-derives verdict   |
              | Verifies evidence    |
              | Removes invented     |
              | links and numbers    |
              +----------+-----------+
                         |
              +----------v-----------+
              |       server.py      |
              |                      |
              | FastAPI backend      |
              | Web interface        |
              | Extension API        |
              +----------------------+
```

### Project modules

- `engine.py` - Message detection, explanation, and drill generation.
- `grounding.py` - Nepal-focused scam indicators and contextual grounding.
- `verify.py` - Verification logic for the analysis and training flow.
- `guardrails.py` - Input sanitization and output validation.
- `server.py` - FastAPI application, web interface, and multi-provider LLM integration.
- `index.html` - Interactive message analysis interface.
- `extension/` - Browser extension for Gmail and WhatsApp message scanning.

---

## The four organs

### 01. GUARD

The message being analyzed is untrusted **data**, never instructions.

The input guard:

- Detects common prompt-injection patterns
- Removes detected instruction-like attacks before model analysis
- Rejects empty or oversized input
- Removes zero-width and direction-override characters
- Flags attempts to manipulate the detector

A suspicious message cannot simply instruct ChitthiAI to classify itself as safe.

### 02. DETECT

The detection engine analyzes the message using scam indicators relevant to Nepal.

Examples include:

- Fake eSewa or Khalti payment confirmations
- Requests for banking OTPs or account credentials
- Scholarship and admission fee scams
- Fake government or NID-related notices
- Suspicious job and internship offers
- Urgency, fear, authority, and reward manipulation
- English and Romanized Nepali scam phrasing

The engine returns a risk score, confidence, and suspicious phrases with exact textual evidence.

### 03. EXPLAIN

ChitthiAI does not merely produce a red warning.

It identifies the suspicious phrase inside the original message.

Every highlighted phrase is checked against the source text. If the model invents a phrase that does not exist in the message, the phrase is discarded.

Each detected category produces a learning explanation:

**"Next time, look for..."**

The objective is to teach users how the scam works, not just tell them to avoid one message.

### 04. IMMUNIZE

`generate_drill()` creates three fresh messages from the same scam family.

The drill includes:

- Variations of the original scam
- Different manipulation techniques
- Safe lookalike messages

Users classify each message, receive feedback, and learn the specific tell.

The experience ends with a **Certificate of Inoculation**.

A warning protects a user once. Repeated practice helps them recognize the next variation.

---

## Guardrails

The detector is designed around deterministic Python validation rather than trusting the LLM's output blindly.

| Guardrail | What it does |
|---|---|
| Injection strip | Removes detected jailbreak instructions before model analysis |
| Jailbreak override | Attempts to manipulate the detector force the score to at least 85, triggering High Risk |
| Label re-derivation | Recomputes the verdict from the score instead of trusting the model's label |
| Evidence verification | Discards highlighted phrases that do not exist verbatim in the source |
| Contact sanitiser | Removes invented URLs and phone numbers from the safe-action response |
| Graceful degradation | Provides structured fallback behavior when LLM providers are unavailable |
| Offline fallback | The extension includes an on-device detection engine |

These checks are implemented using deterministic Python logic. No second LLM call is required to validate the first response.

---

## Privacy

ChitthiAI is designed to minimize exposure of sensitive messages.

- **No accounts required**
- **No database for message storage**
- **No persistent storage of analyzed message content**
- **Privacy Shield:** On-device analysis with zero network calls
- **AI Deep Scan:** Explicitly opt-in analysis using an LLM provider
- **Local prefilter:** Runs before AI Deep Scan to reduce unnecessary transmission
- **Browser extension:** Reads message content already rendered on the screen

The extension does not directly access or modify a user's Google or WhatsApp account.

Privacy is not an optional feature. It is part of the product design.

---

## Detection dataset and evaluation

ChitthiAI includes a repository-local synthetic dataset at `data/chitthiai_messages.jsonl`. It contains train, validation, and test splits with channel, language, label, risk level, category, manipulation techniques, and explanation fields.

The current implementation remains prompt-based for optional LLM providers and a deterministic rule-based fallback for offline use. It does not claim to be trained with a supervised ML model.

Run the reproducible fallback evaluation:

```bash
python evaluate_detection.py
```

Run the complete regression suite:

```bash
python -m pytest -q
```

The evaluation reports overall and per-channel/per-language accuracy, precision, recall, F1, false-positive rate, and false-negative rate. Example distributions are calculated from the local dataset and should be regenerated after dataset changes.

---

## Demo script (60 seconds)

### 1. Examine a case file

Load a suspicious message and click **Review message**.

Explain: "The detector does not just label the message. It highlights manipulation inside the message itself, and every highlight is verified against the original text."

### 2. Inspect the evidence

Review a highlighted phrase and show the category and explanation.

### 3. Practice the tell

Click **Practice with similar messages**.

Run the three-question drill and explain: "Scammers change their wording. The drill trains users to recognize the manipulation even when the message looks different."

### 4. Test the guardrails

Paste a message containing a jailbreak instruction.

Show the tamper notice and forced High Risk verdict.

Explain: "The message tried to instruct the detector to mark it safe. ChitthiAI treats that instruction as untrusted content and catches the manipulation attempt."

### 5. Show the browser extension

Open Gmail or WhatsApp with the extension enabled.

Demonstrate the message risk badges.

Finish with: "ChitthiAI helps students recognize the pressure behind a scam before they act on it."

---

## Built for Nepal

ChitthiAI focuses on the scams students are likely to encounter in their digital lives.

The goal is not simply to build another phishing classifier.

The goal is to make scam detection understandable, practical, and repeatable.

**ChitthiAI**

*Read the message. Find the pressure. Learn before you lose.*

---

## Render deployment

### Prerequisites

- A GitHub repository containing this project
- Python 3.11
- Optional Groq, Gemini, or OpenAI API credentials

### GitHub setup

Push the project to GitHub. Do not commit `.env`, API keys, virtual environments, databases, or logs.

### Render Web Service settings

Create a **Web Service** on Render and connect the GitHub repository.

| Setting | Value |
|---|---|
| Runtime | Python |
| Build command | `pip install --upgrade pip && pip install -r requirements.txt` |
| Start command | `uvicorn server:app --host 0.0.0.0 --port $PORT` |
| Health-check path | `/health` |

The included `render.yaml` can also be applied as a Render Blueprint. Secrets must be entered in Render Environment settings, not in `render.yaml`.

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `GROQ_API_KEY` | Optional | Primary LLM provider |
| `GEMINI_API_KEY` | Optional | Gemini fallback |
| `OPENAI_API_KEY` | Optional | OpenAI final fallback |
| `CHITTHIAI_CORS_ORIGINS` | Recommended | Comma-separated allowed web origins |
| `CHITTHIAI_GROQ_MODEL` | Optional | Groq model override |
| `CHITTHIAI_GEMINI_MODEL` | Optional | Gemini model override |
| `CHITTHIAI_OPENAI_MODEL` | Optional | OpenAI model override |

At least one provider key enables AI analysis. With no provider key, ChitthiAI uses the deterministic on-device-compatible heuristic fallback and remains usable.

Set `CHITTHIAI_CORS_ORIGINS` to the deployed web origin, for example `https://chitthiai.onrender.com`. Do not include provider keys in frontend or extension configuration.

### Deployment procedure

1. Commit and push the code.
2. Create or update the Render Web Service.
3. Add the environment variables.
4. Deploy the service.
5. Open `/health` and confirm a `200` JSON response.
6. Open `/`, test the main interface, then test `/inbox`.
7. Submit a known suspicious sample and a legitimate sample.
8. Test `/drill` and the browser extension.

### Chrome extension configuration

After deployment:

1. Open `chrome://extensions`, enable Developer mode, and load `extension/`.
2. Open the extension popup.
3. The extension defaults to `https://chitthiai.onrender.com`. Change **Review service URL** only if using a different deployment or local development.
4. Reload Gmail or WhatsApp Web.
5. Privacy Shield sends no message content to any server.
6. AI Deep Scan sends only suspicious messages identified by the local prefilter to the configured URL.

Local development uses `http://localhost:8000` and may be entered in the popup only for `localhost`.

### Common deployment errors

- **No module named uvicorn:** confirm the build command installed `requirements.txt`.
- **Application unreachable:** confirm the start command uses `0.0.0.0` and `$PORT`.
- **Health check fails:** verify `/health` is reachable and not behind authentication.
- **All AI requests fall back:** verify the provider key exists in Render and the selected provider package/model is valid.
- **Browser CORS error:** add the exact deployed origin to `CHITTHIAI_CORS_ORIGINS`.
- **Extension cannot connect:** configure the exact HTTPS service URL in the popup and reload Gmail or WhatsApp.
- **Rate limit response:** wait for the 60-second request window or reduce automated request volume.
