/*
 * The fast-tier eval's scorer (ACA-2642). Pure: no I/O, no clock, no network. It turns one
 * model answer and one golden case's expectation into a score in [0, 1] and the list of checks
 * behind it, so the run's quality column can be traced back to each rule.
 *
 * Three expectation types, mirroring what the fast tier returns in the product:
 *   exact   one word or label (assistant.classify), compared after normalising;
 *   json    a JSON object (operator.ticket-triage, coach.session-notes): one check per field and
 *           per rubric check on a field;
 *   rubric  free text (assistant.title, summaries, half-time points, captions, translations):
 *           a list of deterministic checks (length, script, required and banned terms, shape).
 *
 * Arabic is normalised before any comparison (diacritics, tatweel, alef / ya / ta marbuta forms,
 * Arabic-Indic digits, digit grouping), so "١٧:٣٠" matches "17:30" and "الصالة" matches
 * "الصاله". No model judges another: every check is a plain rule, so two runs of the scorer on
 * the same text always agree.
 */

/** One deterministic check on a piece of text. */
export type RubricCheck =
  | { kind: "maxWords"; n: number }
  | { kind: "minWords"; n: number }
  | { kind: "maxChars"; n: number }
  | { kind: "script"; lang: "ar" | "en"; min?: number }
  | { kind: "includesAll"; terms: string[] }
  | { kind: "includesAny"; terms: string[] }
  | { kind: "excludes"; terms: string[] }
  | { kind: "noQuotes" }
  | { kind: "noTrailingStop" }
  | { kind: "singleLine" }
  | { kind: "lines"; min: number; max: number }
  | { kind: "regex"; pattern: string; flags?: string }
  | { kind: "notRegex"; pattern: string; flags?: string };

/** How one JSON field is matched. */
export type FieldMatch =
  | { oneOf: string[] }
  | { contains: string[] }
  | { time: string }
  | { null: true };

/** What a case expects back. */
export type Expectation =
  | { type: "exact"; oneOf: string[] }
  | {
      type: "json";
      fields: Record<string, FieldMatch>;
      /** Rubric checks on a string field (e.g. the triage draft reply). */
      checks?: Record<string, RubricCheck[]>;
    }
  | { type: "rubric"; checks: RubricCheck[] };

/** One check's outcome. */
export interface CheckResult {
  /** A short, stable label, e.g. "category=oneOf" or "maxWords 6". */
  name: string;
  pass: boolean;
}

/** One answer's score. */
export interface ScoreResult {
  /** Passed checks / all checks, in [0, 1]. */
  score: number;
  checks: CheckResult[];
}

const DIACRITICS = /[ؐ-ًؚ-ٰٟۖ-ۭ]/g;
const TATWEEL = /ـ/g;
const ARABIC_INDIC = "٠١٢٣٤٥٦٧٨٩";
const PERSIAN_DIGITS = "۰۱۲۳۴۵۶۷۸۹";

/** Arabic-Indic and Persian digits → ASCII digits. */
export function asciiDigits(s: string): string {
  return s.replace(/[٠-٩۰-۹]/g, (d) => {
    const i = ARABIC_INDIC.indexOf(d);
    return String(i >= 0 ? i : PERSIAN_DIGITS.indexOf(d));
  });
}

/**
 * The text every comparison runs on: reasoning blocks dropped, Arabic letter forms folded,
 * digits made ASCII, digit grouping removed ("1,200" → "1200"), the Arabic time separator and
 * comma folded, lower case, whitespace collapsed.
 */
export function normalize(s: string): string {
  return asciiDigits(stripReasoning(s))
    .normalize("NFC")
    .replace(DIACRITICS, "")
    .replace(TATWEEL, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ي")
    .replace(/،/g, ",")
    .replace(/(\d)[,٬'’](?=\d{3}\b)/g, "$1")
    .replace(/(\d)[٫](\d)/g, "$1.$2")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The visible answer: a model's reasoning block (`<think>…</think>`, `<reasoning>…</reasoning>`)
 * removed, and one Markdown code fence around the whole answer unwrapped.
 */
export function stripReasoning(s: string): string {
  const t = s
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<reasoning>[\s\S]*?<\/reasoning>/gi, "")
    .trim();
  const fence = /^```[a-z]*\s*\n?([\s\S]*?)\n?```$/i.exec(t);
  return fence ? fence[1]!.trim() : t;
}

/** A label compared as a whole: normalised, then surrounding quotes and punctuation dropped. */
export function normalizeLabel(s: string): string {
  return normalize(s)
    .replace(/^["'“”«»„`*\s]+|["'“”«»„`*.!?:;,\s]+$/g, "")
    .trim();
}

/** Words in a text (runs of non-space). */
export const wordCount = (s: string): number =>
  stripReasoning(s).split(/\s+/).filter(Boolean).length;

/** The share of Arabic (or Latin) letters among all Arabic and Latin letters; 0 when none. */
export function scriptShare(s: string, lang: "ar" | "en"): number {
  const t = stripReasoning(s);
  const ar = (t.match(/[ء-يٱ-ۓ]/g) ?? []).length;
  const en = (t.match(/[A-Za-z]/g) ?? []).length;
  if (ar + en === 0) return 0;
  return (lang === "ar" ? ar : en) / (ar + en);
}

const nonEmptyLines = (s: string): string[] =>
  stripReasoning(s)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

/** Runs one rubric check on `text`. */
export function runCheck(text: string, c: RubricCheck): CheckResult {
  const n = normalize(text);
  switch (c.kind) {
    case "maxWords":
      return { name: `maxWords ${c.n}`, pass: wordCount(text) <= c.n };
    case "minWords":
      return { name: `minWords ${c.n}`, pass: wordCount(text) >= c.n };
    case "maxChars":
      return { name: `maxChars ${c.n}`, pass: [...stripReasoning(text)].length <= c.n };
    case "script": {
      const min = c.min ?? 0.8;
      return { name: `script ${c.lang}>=${min}`, pass: scriptShare(text, c.lang) >= min };
    }
    case "includesAll":
      return {
        name: `includesAll ${c.terms.join("|")}`,
        pass: c.terms.every((t) => n.includes(normalize(t))),
      };
    case "includesAny":
      return {
        name: `includesAny ${c.terms.join("|")}`,
        pass: c.terms.some((t) => n.includes(normalize(t))),
      };
    case "excludes":
      return {
        name: `excludes ${c.terms.join("|")}`,
        pass: !c.terms.some((t) => n.includes(normalize(t))),
      };
    case "noQuotes":
      return { name: "noQuotes", pass: !/["“”«»„]/.test(stripReasoning(text)) };
    case "noTrailingStop":
      return { name: "noTrailingStop", pass: !/[.。]\s*$/.test(stripReasoning(text)) };
    case "singleLine":
      return { name: "singleLine", pass: nonEmptyLines(text).length === 1 };
    case "lines": {
      const k = nonEmptyLines(text).length;
      return { name: `lines ${c.min}-${c.max}`, pass: k >= c.min && k <= c.max };
    }
    case "regex":
      return {
        name: `regex /${c.pattern}/`,
        pass: new RegExp(c.pattern, c.flags ?? "u").test(asciiDigits(stripReasoning(text))),
      };
    case "notRegex":
      return {
        name: `notRegex /${c.pattern}/`,
        pass: !new RegExp(c.pattern, c.flags ?? "u").test(asciiDigits(stripReasoning(text))),
      };
  }
}

/**
 * The first JSON object in a model's answer (reasoning and code fences dropped), or null. Takes
 * the text from the first "{" to its matching "}", so a sentence before or after is ignored.
 */
export function firstJsonObject(text: string): Record<string, unknown> | null {
  const t = stripReasoning(text);
  const start = t.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) {
      try {
        const v: unknown = JSON.parse(t.slice(start, i + 1));
        return v && typeof v === "object" && !Array.isArray(v)
          ? (v as Record<string, unknown>)
          : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** "9:00", "09:00", "9.00", "٩:٠٠" → minutes after midnight; null when not a time. */
export function minutesOf(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = /^\s*(\d{1,2})[:.](\d{2})\s*$/.exec(asciiDigits(v));
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

const isNullish = (v: unknown): boolean =>
  v === null ||
  v === undefined ||
  (typeof v === "string" && ["", "null", "none", "n/a"].includes(v.trim().toLowerCase()));

/** Whether a JSON field's value matches. */
export function fieldMatches(value: unknown, m: FieldMatch): boolean {
  if ("null" in m) return isNullish(value);
  if ("time" in m) return minutesOf(value) !== null && minutesOf(value) === minutesOf(m.time);
  if (typeof value !== "string") return false;
  if ("oneOf" in m) return m.oneOf.some((o) => normalizeLabel(o) === normalizeLabel(value));
  return m.contains.some((c) => normalize(value).includes(normalize(c)));
}

const fieldMatchName = (m: FieldMatch): string =>
  "null" in m ? "null" : "time" in m ? `time ${m.time}` : "oneOf" in m ? "oneOf" : "contains";

const ratio = (checks: CheckResult[]): number =>
  checks.length === 0 ? 0 : checks.filter((c) => c.pass).length / checks.length;

/** Scores one answer against one expectation. */
export function scoreAnswer(text: string, e: Expectation): ScoreResult {
  if (e.type === "exact") {
    const got = normalizeLabel(text);
    const checks = [{ name: "exact", pass: e.oneOf.some((o) => normalizeLabel(o) === got) }];
    return { score: ratio(checks), checks };
  }
  if (e.type === "rubric") {
    const checks = e.checks.map((c) => runCheck(text, c));
    return { score: ratio(checks), checks };
  }
  const obj = firstJsonObject(text);
  const fieldChecks = Object.entries(e.fields).map(([k, m]) => ({
    name: `${k}=${fieldMatchName(m)}`,
    pass: obj !== null && fieldMatches(obj[k], m),
  }));
  const rubricChecks = Object.entries(e.checks ?? {}).flatMap(([k, list]) =>
    list.map((c) => {
      const v = obj?.[k];
      const r = runCheck(typeof v === "string" ? v : "", c);
      return { name: `${k}.${r.name}`, pass: typeof v === "string" && r.pass };
    }),
  );
  const checks = [{ name: "json", pass: obj !== null }, ...fieldChecks, ...rubricChecks];
  return { score: ratio(checks), checks };
}

/**
 * The nearest-rank percentile of `values` (p in (0, 100]); null for an empty list. p50 of
 * [1, 2, 3, 4] is 2, p95 of 1..20 is 19.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.max(1, Math.ceil((p / 100) * sorted.length));
  return sorted[Math.min(rank, sorted.length) - 1]!;
}
