"""Nepal-focused grounding data for ChitthiAI."""

INDIA_RED_FLAGS = [
    "Artificial urgency - 'act now', 'within 24 hours', 'account will be blocked/suspended today'.",
    "Direct payment demand through eSewa, Khalti, bank transfer, or an informal account.",
    "Unknown or mismatched links, shortened URLs, and lookalike government or banking domains.",
    "Fake authority impersonation - Nepal government, Nepal Police, CID, banks, NID, MOEST, or an official institution.",
    "Unrealistic rewards - lottery wins, prize draws, scholarships, cashback, or 'you have been selected'.",
    "Nepali rupee bait - specific NPR/Rs amounts used to create false urgency or greed.",
    "Scholarship, admission, job, internship, or result lures that demand a fee or personal information.",
    "Romanized Nepali scam phrasing - 'turant confirm garnus', 'account block huncha', 'yo link ma click garnus'.",
]

CHANNEL_BIASES = {
    "whatsapp": {
        "emphasis": ["authority", "reward"],
        "note": "WhatsApp scams often arrive as forwarded chains, impersonate a known contact or organisation, and use reward or fake authority notices.",
    },
    "sms": {
        "emphasis": ["payment", "link"],
        "note": "SMS scams are typically short and push an urgent eSewa/Khalti, bank, KYC, or suspicious-link action.",
    },
    "email": {
        "emphasis": ["authority", "link"],
        "note": "Email scams may spoof a sender, government office, college, or bank and link to a fake login or payment page.",
    },
}

CATEGORY_COLORS = {
    "urgency": "#986c16",
    "payment": "#9a3a31",
    "link": "#355c79",
    "authority": "#355c79",
    "reward": "#1e5c43",
    "other": "#716f66",
}

MOCK_MESSAGES = [
    {
        "channel": "sms",
        "text": "Pay Rs. 500 today to confirm your scholarship eligibility. Click this link immediately.",
        "is_scam": True,
        "note": "Scholarship fee lure combined with urgency and a link.",
    },
    {
        "channel": "whatsapp",
        "text": "Congratulations! Your number won NPR 25 lakh in a lucky draw. Pay Rs. 999 to receive the prize within 2 hours.",
        "is_scam": True,
        "note": "Fake reward, payment demand, and countdown pressure.",
    },
    {
        "channel": "email",
        "text": "Dear Customer, your bank account is under review due to a mismatch. Verify immediately at this link to avoid suspension.",
        "is_scam": True,
        "note": "Authority impersonation, fake portal link, and urgency.",
    },
    {
        "channel": "sms",
        "text": "Your eSewa account will be suspended tonight. Share the OTP now to keep your balance active.",
        "is_scam": True,
        "note": "Wallet impersonation, OTP theft, and deadline pressure.",
    },
    {
        "channel": "whatsapp",
        "text": "Ministry notice: Aapko scholarship approval mila hai. Admission fee Rs. 1,500 turant Khalti ma transfer garnus.",
        "is_scam": True,
        "note": "Fake government authority, scholarship lure, and payment request.",
    },
    {
        "channel": "email",
        "text": "Hi, the faculty meeting is rescheduled to Friday at 4 PM in Conference Room B. Reply if you have a conflict.",
        "is_scam": False,
        "note": "Ordinary internal email with no payment or credential demand.",
    },
    {
        "channel": "sms",
        "text": "Your login OTP is 482913. Do not share this OTP with anyone. It is valid for 10 minutes.",
        "is_scam": False,
        "note": "Legitimate-style OTP notice that does not ask the user to share or click.",
    },
    {
        "channel": "whatsapp",
        "text": "Are we still meeting for the study group tomorrow at 6 PM? I will bring last week's notes.",
        "is_scam": False,
        "note": "Ordinary personal message with no manipulation signals.",
    },
    {
        "channel": "email",
        "text": "Semester results are available on the official college portal. Sign in through the usual student portal URL.",
        "is_scam": False,
        "note": "Result notification without a bait link, payment demand, or urgency.",
    },
]
