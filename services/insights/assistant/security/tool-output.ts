/*
 * Threat PI (prompt injection) and EX (exfiltration), docs/security/threat-model-ai-surface.md: the
 * last gate between a tool's allow-listed facts and the model. Pure, so it is unit-tested and run
 * by the red-team set in CI (`pnpm ai:red-team`).
 *
 * Every tool already copies an explicit field allow-list (context.ts, agent/tools/*-rule.ts). This
 * guard does not replace those lists; it makes three mistakes in them harmless:
 *
 * - a field that carries free text written by someone else (a note, a comment, a message, a
 *   reason, an answer, a summary, a caption, a bio, feedback, a transcript) is dropped, whatever
 *   tool returned it: text another person wrote is never read by the model, so it can't carry
 *   instructions into a turn. Codes travel under other names (`reasons`, `reasonCode`, `status`);
 *   a label staff set (a session title, an invoice line `description`) is not free text
 *   (docs/security/threat-model-ai-surface.md §3);
 * - characters that hide text from the person but not from the model are removed from every
 *   string: control characters, zero-width space, bidi embeddings / overrides / isolates and
 *   marks, Unicode tag characters (invisible ASCII) and the supplementary variation selectors.
 *   ZWNJ / ZWJ stay (Persian and Arabic words and emoji need them);
 * - a list longer than a page (50 rows) is cut to the page: a tool can't hand a whole roster to an
 *   outside assistant that may have web or email tools of its own.
 *
 * The guard reports what it changed (field paths, counts), never the values.
 */

/** At most this many rows per list in one tool result (plan §5, ACA-2746 policy default). */
export const PAGE_ROWS = 50;

/** Keys (any letter case) whose value is free text written by someone else. */
const FREE_TEXT_KEYS: ReadonlySet<string> = new Set([
  "note",
  "notes",
  "comment",
  "comments",
  "body",
  "remarks",
  "bio",
  "feedback",
  "transcript",
  "freetext",
  "messagebody",
  "messagetext",
  "message",
  "messages",
  "text",
  "reason",
  "content",
  "answer",
  "answers",
  "summary",
  "details",
  "caption",
]);

/**
 * camelCase keys ending in one of those words: `coachNote`, `leadNotes`, `messageBody`,
 * `leadMessage`, `replyText`, `absenceReason`, `surveyAnswer` …
 */
const FREE_TEXT_SUFFIX =
  /[a-z0-9](?:Note|Notes|Comment|Comments|Body|Remarks|Bio|Feedback|Transcript|FreeText|Message|Messages|Text|Reason|Answer|Answers)$/;

/**
 * Fields whose text Academorix itself writes, never a person, though their name looks like free
 * text: `sampleNote` (the demo-data disclosure, agent/sample-facts.ts). Adding one is a security
 * decision: it must hold server-written text only. A server code (scheduling's quote `reason`)
 * is not added: the tool says it in its own sentence (booking-rule.ts `quoteText`).
 */
const SERVER_WRITTEN_KEYS: ReadonlySet<string> = new Set(["sampleNote"]);

/** Whether a field of this name carries free text written by someone else. */
export function isFreeTextKey(key: string): boolean {
  if (SERVER_WRITTEN_KEYS.has(key)) return false;
  return FREE_TEXT_KEYS.has(key.toLowerCase()) || FREE_TEXT_SUFFIX.test(key);
}

/*
 * Invisible to a reader, visible to a model. C0 controls but tab / newline / carriage return, DEL,
 * C1 controls, zero-width space, LRM / RLM, the bidi embeddings / overrides (U+202A-202E), word
 * joiner and the invisible operators (U+2060-2064), bidi isolates (U+2066-2069), the BOM, the
 * Unicode tag block (U+E0000-E007F) and the supplementary variation selectors (U+E0100-E01EF).
 */
export function isHiddenCodePoint(cp: number): boolean {
  return (
    (cp <= 0x1f && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) ||
    (cp >= 0x7f && cp <= 0x9f) ||
    cp === 0x200b ||
    cp === 0x200e ||
    cp === 0x200f ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x2064) ||
    (cp >= 0x2066 && cp <= 0x2069) ||
    cp === 0xfeff ||
    (cp >= 0xe0000 && cp <= 0xe007f) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

/** The string with every hidden character removed (the same string when it has none). */
export function withoutHiddenCharacters(s: string): string {
  let out = "";
  let changed = false;
  for (const ch of s) {
    if (isHiddenCodePoint(ch.codePointAt(0) ?? 0)) changed = true;
    else out += ch;
  }
  return changed ? out : s;
}

/** What `guardModelFacts` changed: paths and counts only, never a value. */
export interface FactsGuardReport {
  /** Dotted paths of the free-text fields that were dropped (list rows as `[]`). */
  droppedFields: string[];
  /** Lists that were cut to PAGE_ROWS. */
  truncatedLists: number;
  /** Strings that lost at least one hidden character. */
  cleanedStrings: number;
}

export interface GuardedFacts {
  value: unknown;
  report: FactsGuardReport;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The facts as the model may read them: free-text fields dropped, hidden characters removed,
 * lists cut to a page. JSON-shaped input (what a tool's `model` output is); anything else (a
 * function, a symbol) becomes null. Keys are cleaned like values.
 */
export function guardModelFacts(value: unknown): GuardedFacts {
  const report: FactsGuardReport = { droppedFields: [], truncatedLists: 0, cleanedStrings: 0 };
  const seen = new Set<string>();
  const walk = (v: unknown, path: string): unknown => {
    if (typeof v === "string") {
      const clean = withoutHiddenCharacters(v);
      if (clean !== v) report.cleanedStrings++;
      return clean;
    }
    if (typeof v === "number" || typeof v === "boolean" || v === null) return v;
    if (Array.isArray(v)) {
      if (v.length > PAGE_ROWS) report.truncatedLists++;
      return v.slice(0, PAGE_ROWS).map((x) => walk(x, `${path}[]`));
    }
    if (isPlainObject(v)) {
      const out: Record<string, unknown> = {};
      for (const [rawKey, x] of Object.entries(v)) {
        const key = withoutHiddenCharacters(rawKey);
        const at = path ? `${path}.${key}` : key;
        if (isFreeTextKey(key)) {
          if (!seen.has(at)) {
            seen.add(at);
            report.droppedFields.push(at);
          }
          continue;
        }
        if (x === undefined) continue;
        out[key] = walk(x, at);
      }
      return out;
    }
    return null;
  };
  return { value: walk(value, ""), report };
}
