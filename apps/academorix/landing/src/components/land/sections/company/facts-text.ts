/**
 * The About facts' running text as runs (ACA-2945, boards LandAboutToday*): which words are drawn
 * as an isolated Latin run. Pure, so it is tested on its own (`scripts/about-facts-text.test.mjs`).
 *
 * - `legal`: the company's registered name, in every language: one isolated Latin run (`bdi`)
 *   that never breaks inside its legal form (`LEGAL_FORM`; the same rule as Contact).
 * - `latin`: in right-to-left text, each Latin name (a run of Latin words, such as "Mac" or
 *   "Google Cloud") is its own isolated run, so an Arabic "و" written before it stays an Arabic
 *   letter beside it and never joins the Latin word (ACA-2944).
 * - `text`: everything else, as written.
 */

/** One run of a fact's text. */
export interface FactRun {
  kind: "text" | "latin" | "legal";
  text: string;
}

/** The registered name to isolate, and its legal form (the part that never breaks). */
export interface LegalNameParts {
  /** The full registered name ("Figentra Technologies FZ-LLC"). */
  name: string;
  /** Its legal form, at the end of the name (`LEGAL_FORM`). */
  form: string;
}

/** A Latin name: Latin words (letters, digits, `.`, `+`, `&`, `-`) separated by single spaces. */
const LATIN_NAME = /[A-Za-z][\w.+&-]*(?: [A-Za-z0-9][\w.+&-]*)*/g;

/** Pushes `text` as a run, joined to the previous run when both are the same kind. */
function push(runs: FactRun[], kind: FactRun["kind"], text: string): void {
  if (!text) return;
  const last = runs.at(-1);
  if (last && last.kind === kind && kind === "text") last.text += text;
  else runs.push({ kind, text });
}

/** The Latin names of a right-to-left text as `latin` runs, the rest as `text`. */
function splitLatin(runs: FactRun[], text: string): void {
  let at = 0;
  for (const m of text.matchAll(LATIN_NAME)) {
    const start = m.index ?? 0;
    push(runs, "text", text.slice(at, start));
    push(runs, "latin", m[0]);
    at = start + m[0].length;
  }
  push(runs, "text", text.slice(at));
}

/**
 * The runs of a fact's text: the registered name as `legal` wherever it appears, and, when `rtl`,
 * every other Latin name as `latin`. Joined back together, the runs are the text unchanged.
 */
export function factRuns(text: string, o: { rtl: boolean; legal: LegalNameParts }): FactRun[] {
  const runs: FactRun[] = [];
  const parts = o.legal.name ? text.split(o.legal.name) : [text];
  parts.forEach((part, i) => {
    if (i > 0) runs.push({ kind: "legal", text: o.legal.name });
    if (o.rtl) splitLatin(runs, part);
    else push(runs, "text", part);
  });
  return runs;
}

/**
 * The registered name split where it may break: the words before the legal form (which may wrap
 * between them) and the legal form, drawn on one line. A name that does not end in its form is
 * returned whole as `head`, with no `form`.
 */
export function legalNameSplit(legal: LegalNameParts): { head: string; form: string } {
  if (legal.form && legal.name.endsWith(legal.form))
    return { head: legal.name.slice(0, legal.name.length - legal.form.length), form: legal.form };
  return { head: legal.name, form: "" };
}
