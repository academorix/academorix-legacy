/*
 * Output checks (docs/AI.md §2.6, mechanical leakage scan): a draft is held back, never softened.
 * A term from the special-category vocabulary (EN / AR / RU) that appears in the model's answer
 * but not in what it was sent means the model introduced health, injury or safeguarding content
 * on its own — run.ts regenerates once, then refuses. Terms the person typed themselves are theirs.
 * Every result is stored on the draft (`ai_drafts.checks`, `checkDraft`).
 * Also mechanical: the no-ratings phrase scan (§2.6.4) and the language check (§2.6.6).
 * shortcut: mechanical checks only — the citation verifier and the Haiku leak / no-ratings / tone
 * rubric need structured (JSON) drafts (REMAINING-TASKS 2.22); add each to `checkDraft`.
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

/**
 * The special-category stems in a text (health, injury, safeguarding; EN / AR / RU). The server's
 * free-text guard (C6 / C7): a chat question or an `ask_user` text answer that holds one is never
 * sent to a model or stored.
 */
export function specialTerms(text: string): string[] {
  return [...terms(text)];
}

/** Special-category terms in `output` that were not in `sent`; empty means the draft passes. */
export function leakedTerms(output: string, sent: string): string[] {
  const allowed = terms(sent);
  return [...terms(output)].filter((x) => !allowed.has(x));
}

// --- §2.6.4 no-ratings (mechanical part) ----------------------------------------------------------

/** Grading or ranking a child: "is a 6/10", "out of 10", "worst in the squad" (EN / AR / RU). */
const RATING_RES = [
  /(?<![\d\u0660-\u0669])[\d\u0660-\u0669]{1,2}(?:[.,]\d)?\s*\/\s*(?:10|\u0661\u0660)(?![\d\u0660-\u0669])(?!\s*\p{L})/gu,
  /\bout of (?:10|ten)\b/giu,
  /\b(?:worst|weakest|slowest|laziest|best|strongest|fastest)\s+(?:player\s+)?(?:in|on|of)\s+the\s+(?:squad|team|group|class)\b/giu,
  /(?:الأسوأ|أسوأ|الأضعف|أضعف)/gu,
  /(?:худш|слабейш|самый слабый|из 10\b)/giu,
];

/** Rating / ranking phrases in `output` that the person did not send themselves. */
export function ratingPhrases(output: string, sent: string): string[] {
  const allowed = sent.toLowerCase();
  const found = new Set<string>();
  for (const re of RATING_RES)
    for (const m of output.matchAll(re)) {
      const x = m[0].toLowerCase().trim();
      if (!allowed.includes(x)) found.add(x);
    }
  return [...found];
}

// --- §2.6.6 language ---------------------------------------------------------------------------------

const SCRIPT: Record<string, RegExp> = {
  en: /\p{Script=Latin}/u,
  ar: /\p{Script=Arabic}/u,
  ru: /\p{Script=Cyrillic}/u,
};

/**
 * Words the model wrote itself (not copied from what it was sent — names, notes and quotes are
 * the person's) that are not in the requested locale's script. Mixed script fails only when at
 * least 5 such words make up more than 20% of the model's own words, which leaves room for proper
 * nouns and a stray term.
 */
export function languageCheck(
  output: string,
  sent: string,
  locale: string,
): { pass: boolean; expected: string; foreignWords: number } {
  const script = SCRIPT[locale];
  const words = (t: string) => t.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const seen = new Set(words(sent));
  const own = words(output).filter((w) => !seen.has(w));
  const foreign = script ? own.filter((w) => !script.test(w)).length : 0;
  return {
    pass: foreign < 5 || foreign <= own.length * 0.2,
    expected: locale,
    foreignWords: foreign,
  };
}

/** What is stored on the draft row (`ai_drafts.checks`) so a reviewer can see why it was held. */
export interface DraftChecks {
  /** Every check passed; false means the draft was held. */
  pass: boolean;
  /** Generations tried: 1, or 2 when the first answer was held. */
  attempts: number;
  /** §2.6.3 mechanical leakage scan of the last answer: the stems it introduced (none = pass). */
  leak: { pass: boolean; terms: string[] };
  /** §2.6.4 grading / ranking phrases the model introduced (none = pass). */
  ratings: { pass: boolean; phrases: string[] };
  /** §2.6.6 the answer is in the requested locale (no word list kept: it may hold names). */
  language: { pass: boolean; expected: string; foreignWords: number };
}

/** Run the output checks on one answer; `pass` is false when the draft must be held. */
export function checkDraft(
  output: string,
  sent: string,
  locale: string,
  attempts: number,
): DraftChecks {
  const leaked = leakedTerms(output, sent);
  const phrases = ratingPhrases(output, sent);
  const language = languageCheck(output, sent, locale);
  const leak = { pass: leaked.length === 0, terms: leaked };
  const ratings = { pass: phrases.length === 0, phrases };
  return { pass: leak.pass && ratings.pass && language.pass, attempts, leak, ratings, language };
}
