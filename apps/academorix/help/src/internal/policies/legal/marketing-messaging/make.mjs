#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
/*
 * ACA-1049 (MSG-10): every marketing-consent, opt-in and opt-out text the product shows TODAY,
 * read from the code and the i18n catalogues, as one review sheet (texts.csv) for counsel and the
 * Arabic / Russian readers. The proposed new wording is in the Markdown files next to this script;
 * this sheet is the "current" column they compare against.
 *
 * Run: node apps/academorix/docs/src/internal/policies/legal/marketing-messaging/make.mjs   (Node 20+, no installs, no network)
 * A text the script can no longer find is written as "NOT FOUND: check <file>", so drift shows.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..", "..", "..", "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const L = "packages/figentra/i18n/locales/";
const cat = {
  en: JSON.parse(read(L + "en.json")),
  ar: JSON.parse(read(L + "ar.json")),
  ru: JSON.parse(read(L + "ru.json")),
};

/** The string literals ("…", `…`) between two markers of a source file, in order. */
function literals(file, from, to) {
  const src = read(file);
  const s = src.indexOf(from);
  const e = s < 0 ? -1 : src.indexOf(to, s + from.length);
  if (s < 0 || e < 0) return null;
  return [...src.slice(s, e).matchAll(/"((?:[^"\\]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)]
    .map((m) => m[1] ?? m[2])
    .filter((x) => !["en", "ar", "ru", "rtl", "ltr"].includes(x));
}
const nf = (file) => `NOT FOUND: check ${file}`;

const rows = [];
const add = (key, en, ar, ru, where, hint) =>
  rows.push([key, en ?? "", ar ?? "", ru ?? "", where, hint, "", ""]);

// 1. The default consent text (academy setting marketing.consentText; en + ar only).
{
  const f = "services/comms/marketing/settings-definitions.ts";
  const t = literals(f, "export const DEFAULT_CONSENT_TEXT = {", "};");
  add(
    "consent.default",
    t?.[0] ?? nf(f),
    t?.[1] ?? nf(f),
    "(none: the setting holds en and ar only)",
    `${f} DEFAULT_CONSENT_TEXT; version DEFAULT_CONSENT_TEXT_VERSION in packages/academorix/domain/src/marketing.ts`,
    "Shown where a person opts in; every opt-in records the version. Academies may edit it (max 1,000 characters each).",
  );
}

// 2. Opt-out keywords and lines (packages/academorix/domain/src/marketing.ts).
{
  const f = "packages/academorix/domain/src/marketing.ts";
  const kw = literals(f, "export const STOP_KEYWORDS = [", "] as const;");
  add(
    "keywords.stop",
    kw ? kw.filter((k) => /^[a-z]+$/.test(k)).join(", ") : nf(f),
    kw ? kw.filter((k) => /[؀-ۿ]/.test(k)).join("، ") : nf(f),
    kw ? kw.filter((k) => /[Ѐ-ӿ]/.test(k)).join(", ") : nf(f),
    `${f} STOP_KEYWORDS (isStopKeyword: whole message, lower-cased, trailing . ! ? ؟ removed)`,
    "Inbound SMS or WhatsApp words that opt the sender out.",
  );
  const s = literals(
    "services/platform/notifications/whatsapp-send.ts",
    "const START_KEYWORDS = [",
    "];",
  );
  add(
    "keywords.start",
    s ? s.filter((k) => /^[a-z]+$/.test(k)).join(", ") : nf("whatsapp-send.ts"),
    s ? s.filter((k) => /[؀-ۿ]/.test(k)).join("، ") : "",
    s ? s.filter((k) => /[Ѐ-ӿ]/.test(k)).join(", ") : "",
    "services/platform/notifications/whatsapp-send.ts START_KEYWORDS (SMS and WhatsApp)",
    "Inbound words that lift a STOP.",
  );
  const tw = literals(
    "services/platform/notifications/providers/twilio.ts",
    "const TWILIO_KEYWORDS = new Set([",
    "]);",
  );
  add(
    "keywords.twilio",
    tw ? tw.join(", ") : nf("twilio.ts"),
    "",
    "",
    "services/platform/notifications/providers/twilio.ts TWILIO_KEYWORDS",
    "Words Twilio answers itself (we send no reply to these).",
  );
  const line = literals(f, "export function smsOptOutLine", "\n}");
  add(
    "sms.optOutLine",
    line?.[2] ?? nf(f),
    line?.[0] ?? nf(f),
    line?.[1] ?? nf(f),
    `${f} smsOptOutLine`,
    "Last line of every promotional SMS.",
  );
  const pref = literals(f, "export function preferenceLine", "\n}");
  add(
    "push.preferenceLine",
    pref?.[2] ?? nf(f),
    pref?.[0] ?? nf(f),
    pref?.[1] ?? nf(f),
    `${f} preferenceLine`,
    "Carried by every promotional push / in-app message.",
  );
  const stop = literals(f, "export function stopConfirmation", "\n}");
  add(
    "reply.stopConfirmation",
    stop?.[2] ?? nf(f),
    stop?.[0] ?? nf(f),
    stop?.[1] ?? nf(f),
    `${f} stopConfirmation; sent by services/platform/notifications/webhooks.ts (SMS) and whatsapp.ts (WhatsApp)`,
    "The one reply after a STOP. ${academy} is the academy's name.",
  );
}

// 3. The double opt-in email after a contact import (services/comms/marketing/imports.ts).
{
  const f = "services/comms/marketing/imports.ts";
  const t = literals(f, "const t =\n", "const dir");
  const parts = ["subject", "intro", "button", "ignore"];
  if (t && t.length >= 12)
    parts.forEach((p, i) =>
      add(
        `email.confirm.${p}`,
        t[8 + i],
        t[i],
        t[4 + i],
        `${f} confirmationEmail`,
        "Double opt-in email to a person added by a contact import; the consent text is quoted under the intro.",
      ),
    );
  else add("email.confirm", nf(f), "", "", f, "");
}

// 4. The public unsubscribe page (services/comms/marketing/api-consent.ts), bilingual in one string.
{
  const f = "services/comms/marketing/api-consent.ts";
  const t = literals(f, 'if (req.method === "GET") {', "// --- events from notifications");
  const pick = (needle) => t?.find((x) => x.includes(needle)) ?? nf(f);
  add(
    "page.unsubscribe.title",
    pick("Unsubscribe /"),
    "",
    "",
    `${f} unsubscribe (GET)`,
    "English and Arabic in one line; no Russian.",
  );
  add("page.unsubscribe.body", pick("Stop marketing emails"), "", "", `${f} unsubscribe (GET)`, "");
  add("page.unsubscribe.button", pick("Unsubscribe ·"), "", "", `${f} unsubscribe (GET form)`, "");
  add(
    "page.unsubscribe.doneTitle",
    pick("You're unsubscribed"),
    "",
    "",
    `${f} unsubscribe (POST)`,
    "",
  );
  add(
    "page.unsubscribe.doneBody",
    pick("You won't get marketing emails"),
    "",
    "",
    `${f} unsubscribe (POST)`,
    "",
  );
}

// 5. The WhatsApp template the code sends (name and languages only; the body lives in Meta).
{
  const f = "services/lib/env-config.ts";
  const src = read(f);
  const m = src.match(/const WHATSAPP_TEMPLATE = \{ name: "([^"]+)", languages: \[([^\]]*)\] \}/);
  add(
    "whatsapp.template",
    m ? `name ${m[1]}; languages ${m[2].replace(/"/g, "")}; {{1}} academy, {{2}} text` : nf(f),
    "",
    "",
    `${f} WHATSAPP_TEMPLATE; services/platform/notifications/whatsapp-templates.ts`,
    "Utility template used outside the 24-hour window. Body text is not in the repo: see whatsapp-templates.md.",
  );
}

// 6. Catalogue strings on the opt-in surfaces (console, app, registration form).
const KEYS = [
  [
    "mobile.forms.register.marketingConsent.label",
    "App: registration request form, the opt-in tick",
  ],
  [
    "mobile.forms.register.marketingConsent.description",
    "App: registration request form, under the tick",
  ],
  ["mobile.marketing.title", "App: Notifications settings, marketing card title"],
  ["mobile.marketing.intro", "App: Notifications settings, marketing card intro"],
  ["mobile.marketing.toggle", "App: one switch per channel (accessibility label)"],
  ["marketing.consent.version", "App and console: after the consent text"],
  ["mobile.marketing.saveFailed", "App: error toast"],
  ["notifications.category.marketing", "Notification preferences: category name"],
  [
    "notifications.category.marketing.description",
    "Notification preferences: category description",
  ],
  ["mobile.notifications.categoryShort.marketing", "App: short category label"],
  ["mobile.notifications.push.reasonPaymentsBody", "App: push permission reason (payments)"],
  ["console.enrollment.leads.consentSwitch", "Console: enquiry (lead), consent switch"],
  ["console.enrollment.leads.consentSwitchHint", "Console: enquiry (lead), under the switch"],
  ["help.field.lead.marketingConsent", "Console help: lead consent field"],
  ["marketing.consent.capture", "Console: person page, record consent (title)"],
  ["marketing.consent.agreed", "Console: record consent, 'agreed' line"],
  ["marketing.consent.declined", "Console: record consent, 'asked to stop' line"],
  ["marketing.consent.evidenceHint", "Console: record consent, evidence hint"],
  ["marketing.household.consentHint", "Console: household page"],
  ["marketing.settings.consentHelper", "Console: Marketing settings, consent text helper"],
  ["marketing.settings.consentVersionHint", "Console: Marketing settings, version hint"],
  ["marketing.settings.consentRequired", "Console: Marketing settings, validation"],
  ["marketing.consent.source.keyword", "Console: consent ledger, source 'keyword'"],
  ["marketing.consent.source.link", "Console: consent ledger, source 'link'"],
  ["marketing.consent.source.mobile_self", "Console: consent ledger, source 'in the app'"],
  ["marketing.consent.source.registration", "Console: consent ledger, source 'registration'"],
];
for (const [k, where] of KEYS)
  add(
    k,
    cat.en[k] ?? `NOT FOUND in en.json`,
    cat.ar[k] ?? "MISSING",
    cat.ru[k] ?? "MISSING",
    where,
    "",
  );

const GLOSSARY =
  "consent = الموافقة / согласие; opt out = إلغاء الاشتراك / отписаться; marketing messages = الرسائل التسويقية / маркетинговые сообщения";
for (const r of rows) if (!r[5]) r[5] = GLOSSARY;

const head = [
  "Key",
  "English (current)",
  "Arabic (current)",
  "Russian (current)",
  "Screen / context (source)",
  "Glossary hint",
  "Reviewer: OK / Fix",
  "Reviewer: comment",
];
const cell = (v) => `"${String(v).replace(/"/g, '""')}"`;
writeFileSync(
  join(here, "texts.csv"),
  [head, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n",
);
const nfCount = rows.flat().filter((c) => String(c).startsWith("NOT FOUND")).length;
console.log(
  `wrote ${relative(root, join(here, "texts.csv"))}: ${rows.length} rows${nfCount ? `, ${nfCount} NOT FOUND` : ""}`,
);
