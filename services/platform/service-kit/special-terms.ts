/*
 * The special-category vocabulary (health, injury, safeguarding; EN / AR / RU), shared by the
 * assistant's output checks and any other place free text heads for Academorix AI (Studio board
 * labels). Pure, so it is tested without Encore.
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

/** The special-category stems found in a text. */
export function specialTermSet(text: string): Set<string> {
  const t = text.toLowerCase();
  const found = new Set<string>();
  for (const m of t.matchAll(enRe)) found.add(m[1]!);
  for (const s of OTHER) if (t.includes(s)) found.add(s);
  return found;
}

/** The special-category stems found in a text, as a list (empty = none). */
export function specialTerms(text: string): string[] {
  return [...specialTermSet(text)];
}
