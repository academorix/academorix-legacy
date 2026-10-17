/*
 * Output checks (docs/AI.md §2.6, mechanical leakage scan): a draft is held back, never softened.
 * A term from the special-category vocabulary (EN / AR / RU) that appears in the model's answer
 * but not in what it was sent means the model introduced health, injury or safeguarding content
 * on its own — run.ts regenerates once, then refuses. Terms the person typed themselves are theirs.
 * shortcut: vocabulary scan only — the citation verifier, Haiku rubric, no-ratings, tone and
 * language checks need structured drafts (`ai_drafts`, REMAINING-TASKS 2.22); add them there.
 */

/** English stems match at a word start; Arabic and Russian stems match anywhere (prefixes, cases). */
const EN = [
  "injur",
  "medical",
  "medicat",
  "diagnos",
  "illness",
  "asthma",
  "allerg",
  "concussion",
  "surgery",
  "therapy",
  "disabilit",
  "pregnan",
  "depressi",
  "anxiety",
  "adhd",
  "autis",
  "epilep",
  "diabet",
  "safeguard",
  "abuse",
  "self-harm",
  "eating disorder",
];
const OTHER = [
  // Arabic — prefixed with ال where the bare stem hides inside common words (عسكري، تربوي، مرضي)
  "إصاب",
  "مصاب",
  "طبية",
  "دواء",
  "أدوية",
  "تشخيص",
  "مريض",
  "المرض",
  "حساسية",
  "الربو",
  "ارتجاج",
  "جراحة",
  "اكتئاب",
  "السكري",
  "صرع",
  "التوحد",
  "إساءة",
  "حماية الطفل",
  // Russian
  "травм",
  "медицин",
  "диагноз",
  "болезн",
  "лекарств",
  "аллерги",
  "астм",
  "сотрясени",
  "депресси",
  "диабет",
  "эпилепси",
  "аутизм",
  "насили",
];

const enRe = new RegExp(`\\b(${EN.join("|")})`, "gu");

function terms(text: string): Set<string> {
  const t = text.toLowerCase();
  const found = new Set<string>();
  for (const m of t.matchAll(enRe)) found.add(m[1]!);
  for (const s of OTHER) if (t.includes(s)) found.add(s);
  return found;
}

/** Special-category terms in `output` that were not in `sent`; empty means the draft passes. */
export function leakedTerms(output: string, sent: string): string[] {
  const allowed = terms(sent);
  return [...terms(output)].filter((x) => !allowed.has(x));
}
