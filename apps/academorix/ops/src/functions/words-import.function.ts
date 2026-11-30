import { isWordLocale, WORD_LOCALES, type WordLocale } from "./words-text.function.ts";

/*
 * Reading a words file for Ops → Website → Words → Import: the same shape the export writes, so a
 * translator can take the export, fill a language's column and send it back. A file is CSV with a
 * header row: `key`, then for each language a column named `draft_<code>` (what the export writes
 * for the draft) or just `<code>` (`hi`, `zh-Hans`). `live_<code>` and `kind` columns are ignored: a
 * file never changes what is live, only the draft. An empty cell leaves that language as it is.
 * Pure: no React, no request; the data layer applies the rows through the screen's own edit.
 */

/** What can be wrong with a file as a whole. */
export type WordsFileProblem = "empty" | "no_key_column" | "no_language_column" | "too_large";

/** What can be wrong with one row (the data layer adds `unknown_key` and the domain's checks). */
export type WordsRowProblem = "key_missing" | "key_repeated";

export interface WordsFileRow {
  /** The row's line in the file (1 is the header). */
  line: number;
  key: string;
  /** Only the languages the file has a column for and a non-empty cell in. */
  text: Partial<Record<WordLocale, string>>;
}

export type WordsFileRead =
  | { ok: false; problem: WordsFileProblem }
  | {
      ok: true;
      /** The languages the file carries a column for, in the owner's order. */
      languages: readonly WordLocale[];
      rows: readonly WordsFileRow[];
      problems: readonly { line: number; problem: WordsRowProblem }[];
    };

/** More rows than the catalogue can ever hold (about 900 phrases): a different file. */
export const WORDS_FILE_ROWS_MAX = 5000;

/** CSV into rows of cells: quoted cells may hold commas, quotes (doubled) and line breaks; a leading BOM is dropped. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== "" || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** The language a header names (`draft_hi`, `hi`), or null when it names none (`key`, `kind`, `live_hi`). */
export function languageOfHeader(header: string): WordLocale | null {
  const h = header.trim();
  const code = h.startsWith("draft_") ? h.slice("draft_".length) : h;
  return isWordLocale(code) ? code : null;
}

export function readWordsFile(text: string): WordsFileRead {
  const all = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  if (all.length === 0) return { ok: false, problem: "empty" };
  if (all.length - 1 > WORDS_FILE_ROWS_MAX) return { ok: false, problem: "too_large" };
  const head = all[0]!.map((h) => h.trim());
  const keyAt = head.indexOf("key");
  if (keyAt < 0) return { ok: false, problem: "no_key_column" };
  // `draft_<code>` wins over a plain `<code>` column for the same language.
  const columns = new Map<WordLocale, { at: number; draft: boolean }>();
  head.forEach((h, at) => {
    const l = languageOfHeader(h);
    if (!l) return;
    const draft = h.startsWith("draft_");
    const have = columns.get(l);
    if (!have || (draft && !have.draft)) columns.set(l, { at, draft });
  });
  if (columns.size === 0) return { ok: false, problem: "no_language_column" };
  const rows: WordsFileRow[] = [];
  const problems: { line: number; problem: WordsRowProblem }[] = [];
  const seen = new Set<string>();
  for (let i = 1; i < all.length; i++) {
    const cells = all[i]!;
    const key = (cells[keyAt] ?? "").trim();
    const line = i + 1;
    if (key === "") {
      problems.push({ line, problem: "key_missing" });
      continue;
    }
    if (seen.has(key)) {
      problems.push({ line, problem: "key_repeated" });
      continue;
    }
    seen.add(key);
    const textOf: Partial<Record<WordLocale, string>> = {};
    for (const [l, { at }] of columns) {
      const v = (cells[at] ?? "").trim();
      if (v !== "") textOf[l] = v;
    }
    if (Object.keys(textOf).length > 0) rows.push({ line, key, text: textOf });
  }
  const languages = WORD_LOCALES.filter((l) => columns.has(l));
  return { ok: true, languages, rows, problems };
}

/**
 * What a file would change against the catalogue's current draft texts: per phrase, only the
 * languages whose words differ. A phrase the catalogue does not have is `unknown`; one with no
 * difference is `same`.
 */
export function planImport(
  rows: readonly WordsFileRow[],
  current: ReadonlyMap<string, Readonly<Partial<Record<WordLocale, string>>>>,
): {
  change: { key: string; text: Partial<Record<WordLocale, string>> }[];
  same: number;
  unknown: string[];
} {
  const change: { key: string; text: Partial<Record<WordLocale, string>> }[] = [];
  const unknown: string[] = [];
  let same = 0;
  for (const r of rows) {
    const have = current.get(r.key);
    if (!have) {
      unknown.push(r.key);
      continue;
    }
    const text: Partial<Record<WordLocale, string>> = {};
    for (const [l, v] of Object.entries(r.text) as [WordLocale, string][])
      if ((have[l] ?? "").trim() !== v) text[l] = v;
    if (Object.keys(text).length === 0) same++;
    else change.push({ key: r.key, text });
  }
  return { change, same, unknown };
}
