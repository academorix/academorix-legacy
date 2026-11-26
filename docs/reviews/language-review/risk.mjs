// Risk tiers and machine checks for the language-review sheets. Pure functions; no I/O.
import { icuArgs, readableText } from "./lib.mjs";

/*
 * Tiers (read in this order; a reviewer who stops early has still read the worst wording):
 *   1  medical, safeguarding, consent
 *   2  money, privacy, security, legal
 *   3  family-facing: the mobile app and shared wording (sign-in, errors, notifications)
 *   4  console, Ops, help, marketing, settings
 * Rules are on the key (camelCase split into words) and on the English text. Wording is risky
 * when a mistake can hurt a child, mislead a payer, or void a consent.
 */

const words = (key) =>
  key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._-]+/g, " ")
    .toLowerCase();

const RISKS = [
  {
    risk: "medical",
    tier: 1,
    re: /\b(medical|medicat\w*|allerg\w*|immuni[sz]\w*|injur\w*|diagnos\w*|clinical|concussion|first aid|return to play|clearance|physio\w*|doctor|dosage|asthma|epilep\w*|inhaler|blood type)\b/i,
    keyRe:
      /\b(medical|medication|allerg\w*|injur\w*|clearance|clinical|immunisation|immunization|rtp)\b/i,
  },
  {
    risk: "safeguarding",
    tier: 1,
    re: /\b(safeguard\w*|dsl|welfare|abuse|child protection|pick ?up|collect(ed|ion|or)? (your|the|a) child|custody|authori[sz]ed (adult|person|people|collector)|one.time code|emergency|roll.?call|incident|concern (raised|report)|raise a concern|gate release)\b/i,
    keyRe:
      /\b(safeguarding|dsl|pickup|incident\w*|emergency|rollcall|custody|concern\w*|safety|gate)\b/i,
  },
  {
    risk: "consent",
    tier: 1,
    re: /\b(consent\w*|waiver|opt.?in|opt.?out|permission slip|e.?sign\w*|signature|signed (by|and|off)|i agree|you agree|by (continuing|signing|tapping)|terms of|terms and|photo release|withdraw)\b/i,
    keyRe: /\b(consent\w*|waiver|signature|esign\w*|optin|optout)\b/i,
  },
  {
    risk: "payment",
    tier: 2,
    re: /\b(pay\w*|invoice\w*|refund\w*|billing|billed|charge[sd]?|fees?|price[sd]?|pricing|payment card|credit card|debit card|card on file|card declined|update (your )?card|iban|wallet|checkout|subscription\w*|dunning|vat|tax(es)?|receipts?|payouts?|payroll|deposit|disputes?|balance|outstanding|overdue|credit notes?|amount due|instal+ments?|stripe|cash|till|salary|wps)\b/i,
    keyRe:
      /\b(pay\w*|invoice\w*|refund\w*|billing|fee\w*|price\w*|iban|wallet\w*|checkout|subscription\w*|dunning|vat|tax|receipt\w*|payout\w*|payroll|deposit\w*|dispute\w*|balance|credit\w*|till|money|finance|commerce|orders?)\b/i,
  },
  {
    risk: "privacy",
    tier: 2,
    re: /\b(privacy|erase|erasure|delete (my |your )?account|data export|download (my|your) data|retention|gdpr|pdpl|personal data|access log|data protection|cookies?|who viewed|personal information)\b/i,
    keyRe:
      /\b(privacy|erase|erasure|accountdeletion|account deletion|retention|accesslog|access log|consents?)\b/i,
  },
  {
    risk: "security",
    tier: 2,
    re: /\b(password|passkey|two.step|two.factor|2fa|verification code|sign.in code|one.time (code|password)|authenticator|backup codes?|security key|suspicious|locked out|session expired|sign(ed)? out of all)\b/i,
    keyRe: /\b(password|passkey|twostep|twofactor|signin|security|otp|auth)\b/i,
  },
  {
    risk: "legal",
    tier: 2,
    re: /\b(legal|terms|policy|agreement|contract|licen[cs]e|liabilit\w*|dpa|data processing)\b/i,
    keyRe: /\b(legal|terms|policy|agreement|contract|licen[cs]e)\b/i,
  },
];

const FAMILY_ROOTS = new Set([
  "mobile",
  "auth",
  "notifications",
  "common",
  "error",
  "status",
  "files",
  "avatar",
  "story",
  "tours",
  "whatsNew",
  "boot",
  "pageState",
  "pageInfo",
  "accountDeletion",
  "setupChip",
  "scope",
  "identity",
  "dataRegion",
  "academy",
  "consent",
]);

/**
 * `{ tier, risk }` for a catalog entry. `key` may be null (landing strings have only English).
 * The care area of the console (`console.care.*`) is medical and safeguarding wording by design.
 */
export function classify(key, english) {
  const kw = key ? words(key) : "";
  const text = english ?? "";
  if (key && key.startsWith("console.care.")) {
    const r = /medical|allerg|clearance|injur|clinical|immuni/i.test(kw + " " + text)
      ? "medical"
      : "safeguarding";
    return { tier: 1, risk: r };
  }
  if (key && /^console\.(finance|money|commerce)\./.test(key) && !/payroll|expenses/.test(key)) {
    // money screens: keep payment wording at tier 2 even when the English is short
  }
  for (const r of RISKS) {
    if ((key && r.keyRe.test(kw)) || r.re.test(text)) return { tier: r.tier, risk: r.risk };
  }
  if (key) {
    const root = key.split(".")[0];
    if (FAMILY_ROOTS.has(root)) return { tier: 3, risk: "family" };
    return { tier: 4, risk: "other" };
  }
  return { tier: 3, risk: "family" };
}

export const TIER_FILES = {
  1: "tier1-medical-safeguarding-consent",
  2: "tier2-money-privacy-security-legal",
  3: "tier3-family-facing",
  4: "tier4-console-ops-help",
};

// ---------------------------------------------------------------- machine checks

/** Latin words that may stay in non-Latin text: product names, units and standard acronyms. */
export const KEEP_LATIN = new Set(
  [
    "academorix",
    "figentra",
    "oversight",
    "footbar",
    "playercard",
    "apple",
    "google",
    "stripe",
    "whatsapp",
    "unifonic",
    "twilio",
    "sms",
    "pdf",
    "csv",
    "xlsx",
    "qr",
    "nfc",
    "iban",
    "vat",
    "api",
    "url",
    "uri",
    "uae",
    "pass",
    "nafath",
    "face",
    "touch",
    "id",
    "ios",
    "android",
    "wifi",
    "wi",
    "fi",
    "pin",
    "otp",
    "ai",
    "gps",
    "ok",
    "pro",
    "ops",
    "tv",
    "hd",
    "gb",
    "mb",
    "kb",
    "kg",
    "cm",
    "km",
    "min",
    "max",
    "pm",
    "am",
    "utc",
    "gmt",
    "aed",
    "usd",
    "eur",
    "gbp",
    "sar",
    "qar",
    "kwd",
    "bhd",
    "omr",
    "sdk",
    "cdn",
    "dns",
    "ssl",
    "tls",
    "sso",
    "saml",
    "mfa",
    "2fa",
    "wps",
    "sif",
    "mol",
    "uk",
    "us",
    "eu",
    "gcc",
    "epts",
    "hr",
    "hrv",
    "bpm",
    "xg",
    "fifa",
    "uefa",
    "pdpl",
    "gdpr",
    "dpa",
    "dpia",
    "rtp",
    "dsl",
    "qa",
    "ux",
    "ui",
    "json",
    "html",
    "http",
    "https",
    "www",
    "com",
    "net",
    "org",
    "gmail",
    "outlook",
    "zoho",
    "zoom",
    "teams",
    "slack",
    "meta",
    "instagram",
    "tiktok",
    "youtube",
    "facebook",
    "linkedin",
    "x",
    "excel",
    "word",
    "apple",
    "pay",
    "tap",
    "visa",
    "mastercard",
    "mada",
    "amex",
    "paypal",
    "tabby",
    "tamara",
    "knet",
    "benefit",
    "cloudflare",
    "aws",
    "sentry",
    "posthog",
    "intercom",
    "resend",
    "sanity",
    "uniwind",
    "heroui",
    "expo",
    "react",
    "wp",
    "ar",
    "en",
    "ru",
    "bn",
    "hi",
    "ml",
    "fa",
    "ur",
    "fil",
    "fr",
    "es",
    "de",
    "tr",
    "pt",
    "br",
    "zh",
    "hans",
    "cr",
    "fz",
    "llc",
    "ltd",
    "co",
    "inc",
    "sap",
    "erp",
    "crm",
    "gps",
    "ble",
    "usb",
    "sim",
    "esim",
    "ip",
    "vpn",
    "ssid",
    "mac",
    "ram",
    "cpu",
    "ok",
    "ux",
    "faq",
    "cv",
    "dob",
  ].map((s) => s.toLowerCase()),
);

const SCRIPT_LANGS = new Set(["ar", "ru", "hi", "ur", "bn", "ml", "fa", "zh-Hans"]);
const INFORMAL_RU =
  /(^|[^\p{L}])(ты|тебя|тебе|тобой|твой|твоя|твоё|твои|твоих|твоей|твоему|твоим)(?![\p{L}])/iu;
const FORMAL_RU =
  /(^|[^\p{L}])(вы|вас|вам|вами|ваш|ваша|ваше|ваши|вашего|вашей|вашему|вашим|ваших)(?![\p{L}])/iu;
const SECOND_PERSON_EN = /\b(you|your|yours|you're|you'll|you've)\b/i;

/** Checks for one entry. Returns flag codes; the README explains each. */
export function flagsFor({ lang, key, en, tr, allowIdentical, terms, ruMajority }) {
  const flags = [];
  const trim = (s) => s.trim();
  if (trim(en) === trim(tr) && /\p{L}{3,}/u.test(en) && !(key && allowIdentical?.has(key)))
    flags.push("untranslated");

  const a = icuArgs(en);
  const b = icuArgs(tr);
  const missing = [...a].filter((x) => !b.has(x));
  const extra = [...b].filter((x) => !a.has(x));
  if (missing.length || extra.length) flags.push("placeholders");

  const text = readableText(tr);
  if (SCRIPT_LANGS.has(lang)) {
    const latin = (text.match(/[A-Za-z][A-Za-z'’-]{2,}/g) || []).filter(
      (w) => !KEEP_LATIN.has(w.toLowerCase().replace(/['’-]/g, "")),
    );
    if (latin.length) flags.push("latin-words");
  }
  // oxlint-disable-next-line no-control-regex
  if (/[^\x00-\x7F]/.test(tr) && /[\p{Nd}]/u.test(tr)) {
    if (/(?![0-9])\p{Nd}/u.test(tr)) flags.push("non-western-digits");
  }
  if (lang === "ar") {
    if (/(أكاديمورك|أكاديموريك|أكاديمورِك)/.test(tr)) flags.push("brand-in-arabic-script");
    if (/[?;]/.test(text.replace(/https?:\S+/g, "")) && /[؀-ۿ]/.test(text))
      flags.push("latin-punctuation");
    if (/[؀-ۿ],/.test(text)) flags.push("latin-comma");
  }
  if (lang === "ru") {
    if (ruMajority) {
      const inf = INFORMAL_RU.test(text);
      const form = FORMAL_RU.test(text);
      if (ruMajority === "formal" && inf && !form) flags.push("register-informal");
      if (ruMajority === "informal" && form && !inf) flags.push("register-formal");
    }
  }
  if ((lang === "ar" || lang === "ru") && SECOND_PERSON_EN.test(en)) flags.push("addresses-you");
  if (en.length <= 60 && tr.length > en.length * 1.8 + 10) flags.push("long");

  if (terms) {
    for (const t of terms) {
      if (!t.avoid?.[lang]) continue;
      if (t.wordRe.test(en) && t.avoid[lang].some((w) => tr.includes(w)))
        flags.push(`avoid:${t.term}`);
    }
  }
  return flags;
}

/** Which register most of the Russian catalogue uses: counts rows that use formal or informal forms. */
export function ruRegister(catalog) {
  let f = 0;
  let i = 0;
  for (const v of Object.values(catalog)) {
    const t = readableText(v);
    const hasF = FORMAL_RU.test(t);
    const hasI = INFORMAL_RU.test(t);
    if (hasF && !hasI) f++;
    if (hasI && !hasF) i++;
  }
  return { formal: f, informal: i, majority: f >= i ? "formal" : "informal" };
}
