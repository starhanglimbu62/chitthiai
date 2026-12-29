"""Nepal-focused grounding data for ChitthiAI."""

NEPAL_RED_FLAGS = [
    "Artificial urgency - 'act now', 'within 24 hours', 'account will be blocked/suspended today'.",
    "Direct payment demand through eSewa, Khalti, bank transfer, or an informal account.",
    "Unknown or mismatched links, shortened URLs, and lookalike government or banking domains.",
    "Fake authority impersonation - Nepal government, Nepal Police, CID, banks, NID, MOEST, or an official institution.",
    "Unrealistic rewards - lottery wins, prize draws, scholarships, cashback, or 'you have been selected'.",
    "Nepali rupee bait - specific NPR/Rs amounts used to create false urgency or greed.",
    "Scholarship, admission, job, internship, or result lures that demand a fee or personal information.",
    "Romanized Nepali scam phrasing - 'turant confirm garnus', 'account block huncha', 'yo link ma click garnus', 'rupiya pathaune'.",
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

# Six visually distinct, WCAG-AA-friendly colors on light backgrounds.
CATEGORY_COLORS = {
    "urgency": "#8a5a00",
    "payment": "#a12d25",
    "link": "#1d5fae",
    "authority": "#5b3fa8",
    "reward": "#1e5c43",
    "other": "#55534b",
}

CATEGORY_LABELS = {
    "urgency": "Urgency",
    "payment": "Payment",
    "link": "Link",
    "authority": "Authority",
    "reward": "Reward",
    "other": "Other",
}

MOCK_MESSAGES = [
    {
        "channel": "sms",
        "text": "Pay Rs. 500 today to confirm your scholarship eligibility. Click this link immediately.",
        "is_scam": True,
        "note": "Scholarship fee lure combined with urgency and a payment push.",
    },
    {
        "channel": "whatsapp",
        "text": "Congratulations! Your number won NPR 25 lakh in a lucky draw. Pay Rs. 999 to receive the prize within 2 hours.",
        "is_scam": True,
        "note": "Fake reward, upfront payment demand, and countdown pressure.",
    },
    {
        "channel": "email",
        "text": "Dear Customer, your bank account is under review. Verify your password and account details immediately to avoid suspension.",
        "is_scam": True,
        "note": "Authority impersonation, credential demand, and threat of suspension.",
    },
    {
        "channel": "sms",
        "text": "Your eSewa account will be suspended tonight. Share the OTP received on your phone now to keep your balance active.",
        "is_scam": True,
        "note": "Wallet impersonation, OTP theft, and deadline pressure.",
    },
    {
        "channel": "whatsapp",
        "text": "Ministry notice: Scholarship approval bhayo. Admission registration fee Rs. 1,500 turant Khalti ma transfer garnuhos.",
        "is_scam": True,
        "note": "Fake authority, registration fee demand, and Romanized urgency.",
    },
    {
        "channel": "sms",
        "text": "Tapai ko number le 20 lakh jeeteko cha. Claim garna processing fee 500 rupiya pathaune hola.",
        "is_scam": True,
        "note": "Romanized Nepali lottery lure asking for a release fee.",
    },
    {
        "channel": "email",
        "text": "We reviewed your application for remote work. Pay a refundable deposit of NPR 3,000 to secure your seat today.",
        "is_scam": True,
        "note": "Fake job lure demanding an upfront refundable deposit.",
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
        "note": "Legitimate OTP notice warning you not to share it.",
    },
    {
        "channel": "whatsapp",
        "text": "Are we still meeting for the study group tomorrow at 6 PM? I will bring last week's notes.",
        "is_scam": False,
        "note": "Ordinary personal message with no manipulation signals.",
    },
    {
        "channel": "email",
        "text": "Semester results are available on the official college portal. Sign in with your usual student portal.",
        "is_scam": False,
        "note": "Result notification without a bait link, payment demand, or urgency.",
    },
    {
        "channel": "sms",
        "text": "Khalti: NPR 850 sent to Sita Sharma. Balance: NPR 2,340. Transaction ID 88213.",
        "is_scam": False,
        "note": "Routine wallet receipt confirming money you already sent.",
    },
    {
        "channel": "whatsapp",
        "text": "Your library book is ready for pickup at the counter until Friday. No fee is required.",
        "is_scam": False,
        "note": "Helpful campus notice with no payment or link request.",
    },
    {
        "channel": "email",
        "text": "Your electricity bill of NPR 1,240 has been received. Thank you for paying through your usual provider app.",
        "is_scam": False,
        "note": "Confirmation of an already completed bill payment.",
    },
]
