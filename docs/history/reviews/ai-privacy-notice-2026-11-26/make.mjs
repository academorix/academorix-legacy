#!/usr/bin/env node
/* oxlint-disable no-console -- a command-line generator, it reports to the terminal */
// Builds live-ai-wording.csv: every live product string that tells people where Academorix AI
// sends data, who processes it, and what it never sees, in English, Arabic and Russian, read
// from the real catalogs (packages/figentra/i18n/locales/{en,ar,ru}.json). ACA-1444.
//
// Run from anywhere:  node docs/history/reviews/ai-privacy-notice-2026-11-26/make.mjs
// No dependencies. Re-run after any catalog change; the proposed English below is a draft for
// counsel and is not in the product.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../../..");
const locales = join(root, "packages/figentra/i18n/locales");
const read = (lang) => JSON.parse(readFileSync(join(locales, `${lang}.json`), "utf8"));
const en = read("en");
const ar = read("ar");
const ru = read("ru");

// Keys chosen on purpose (prefix match), plus any English string naming a provider or training.
const PREFIXES = [
  "console.assistant.notice.",
  "console.assistant.settings.anthropic",
  "console.assistant.settings.bedrock",
  "console.assistant.settings.offBody",
  "console.assistant.footer",
  "console.assistant.cannotSee",
  "console.assistant.error.denied",
  "mobile.ai.error.denied",
  "mobile.ai.sheet.privateScreen",
  "mobile.ai.settings.provider.",
  "mobile.safety.consentKind.ai.",
  "setting.option.aiProvider.",
  "setting.ai.provider",
  "setting.ai.dictation",
  "setting.ai.enabled",
  "setting.ai.noticeAccepted",
  "setting.ai.permissions",
];
const WORDS = /Anthropic|Bedrock|Claude|GLM-5|train(?:ed)? (?:AI|models)/i;
// Operator-only status strings: not shown to families or academies as privacy wording.
const SKIP = /\.status\.|\.check(?:Now|Failed|ed)/;

const CONTEXT = [
  [
    "console.assistant.notice.",
    "Console > Settings > AI: the notice an owner or admin accepts to turn AI on (version 2026-11-23.1)",
  ],
  ["console.assistant.settings.", "Console > Settings > AI"],
  ["console.assistant.", "Console > Assistant panel"],
  ["mobile.ai.settings.provider.", "Mobile > Settings > AI provider (owner / admin)"],
  ["mobile.ai.", "Mobile > Assistant sheet"],
  [
    "mobile.safety.consentKind.ai.",
    "Mobile > Consent Centre: per-child AI consent (guardian; adult athlete for themself), text version 2026-11-23.1",
  ],
  ["setting.option.aiProvider.", "Settings catalogue: AI provider option"],
  ["setting.ai.", "Settings catalogue: AI"],
];
const contextOf = (k) => CONTEXT.find(([p]) => k.startsWith(p))?.[1] ?? "Product string";

const GLOSSARY =
  "Keep Latin: Academorix, Anthropic, Claude, Amazon Bedrock, AWS, GLM-5, Google Cloud. " +
  "AR: ذكاء Academorix الاصطناعي; RU: ИИ Academorix. Sweden = السويد / Швеция; EU = الاتحاد الأوروبي / ЕС; " +
  "United States = الولايات المتحدة / США; Doha, Qatar = الدوحة، قطر / Доха, Катар. No digits.";

// Draft English for counsel (privacy-policy-ai-text.md section E). Not in the product.
const PROPOSED = {
  "console.assistant.notice.to":
    "To whom: your data is hosted on Google Cloud in Doha, Qatar. To answer a request, the facts it needs are processed outside Qatar by one of Academorix's two sub-processors: Amazon Bedrock (AWS, running the Z.ai GLM-5 model) in the EU (Sweden), which is the default, or Anthropic (the Claude API) in the United States, which your academy can choose instead and which answers web questions. Nothing is stored there by Academorix. [TRAINING LINE: TO CONFIRM with both providers' terms]",
  "mobile.safety.consentKind.ai.description":
    "Your child's first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, outside Qatar: Amazon Bedrock in the EU (Sweden), or Anthropic's Claude API in the United States if your academy chooses it. The data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for coaches, and answers you read directly in the app. Never medical, safeguarding or message records. [TRAINING LINE: TO CONFIRM]",
  "mobile.safety.consentKind.ai.descriptionSelf":
    "Your first name, age, teams, squad role and shirt number, attendance and register status, assessment results, and your session balances and invoice lines may be sent to Academorix AI, outside Qatar: Amazon Bedrock in the EU (Sweden), or Anthropic's Claude API in the United States if your academy chooses it. Your data itself is hosted on Google Cloud in Doha, Qatar. It drafts briefs and suggestions for your coaches, and answers you read directly in the app. Never medical, safeguarding or message records. [TRAINING LINE: TO CONFIRM]",
  "console.assistant.settings.offBody":
    "When it's on, staff and families get drafts and answers from your academy's records. It sees only what each person's role can see, never safeguarding or medical records. Staff review drafts before they are sent; answers a person asks for are shown to them directly.",
};

const keys = Object.keys(en)
  .filter((k) => typeof en[k] === "string")
  .filter((k) => PREFIXES.some((p) => k.startsWith(p)) || WORDS.test(en[k]))
  .filter((k) => !SKIP.test(k))
  .sort();

const cell = (v) => {
  const s = v == null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const header = [
  "key",
  "English (live)",
  "Arabic (live)",
  "Russian (live)",
  "screen / context",
  "glossary hint",
  "proposed English (draft for counsel)",
  "OK / Fix",
  "reviewer note",
];
const rows = keys.map((k) => [
  k,
  en[k],
  ar[k] ?? "MISSING",
  ru[k] ?? "MISSING",
  contextOf(k),
  GLOSSARY,
  PROPOSED[k] ?? "",
  "",
  "",
]);
for (const k of Object.keys(PROPOSED)) {
  if (!(k in en)) throw new Error(`proposed key not in the catalog: ${k}`);
}

const out = join(here, "live-ai-wording.csv");
writeFileSync(out, [header, ...rows].map((r) => r.map(cell).join(",")).join("\n") + "\n", "utf8");
console.log(`${rows.length} rows -> ${out}`);
