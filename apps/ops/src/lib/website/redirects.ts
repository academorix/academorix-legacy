import type {
  WebsiteImportRowState,
  WebsiteRedirect,
  WebsiteRedirectCheckState,
  WebsiteRedirectCounts,
  WebsiteRedirectImportPreview,
  WebsiteRedirectLiveCheck,
} from "@academorix/api";

/*
 * Ops > Website > Redirects (pure): the list's tabs, how a row's check reads, what the live check
 * as you type allows, the import preview's counts and the export file. No React and no words.
 */

export type RedirectFilter = "all" | "problems" | "permanent" | "temporary";

export const REDIRECT_FILTERS: readonly RedirectFilter[] = [
  "all",
  "problems",
  "permanent",
  "temporary",
];

export const REDIRECT_LIMIT = 25;

export function redirectFilterCount(counts: WebsiteRedirectCounts, f: RedirectFilter): number {
  switch (f) {
    case "all":
      return counts.all;
    case "problems":
      return counts.problems;
    case "permanent":
      return counts.permanent;
    case "temporary":
      return counts.temporary;
  }
}

/** The request for the list. */
export function redirectsQuery(f: RedirectFilter, q: string, cursor: string | null) {
  return {
    ...(f !== "all" ? { filter: f } : {}),
    ...(q.trim() ? { q: q.trim() } : {}),
    limit: REDIRECT_LIMIT,
    ...(cursor ? { cursor } : {}),
  };
}

/** A row's check, reduced to what the chip says. Only a loop is an error; the rest only warn. */
export type CheckLook = {
  tone: "success" | "warning" | "danger";
  state: WebsiteRedirectCheckState;
};

export const checkLook = (state: WebsiteRedirectCheckState): CheckLook => ({
  state,
  tone: state === "clean" ? "success" : state === "loop" ? "danger" : "warning",
});

/** The rows that need a look (a chain, an unpublished target or a loop). */
export const hasProblem = (r: Pick<WebsiteRedirect, "check">): boolean => r.check.state !== "clean";

/* ------------------------------------------------------------------------------------------ */
/* The live check as the operator types                                                       */
/* ------------------------------------------------------------------------------------------ */

export type LiveLine = {
  id: "loop" | "chain" | "target" | "duplicate" | "invalid" | "same";
  /** `ok` is a passing line; `warn` only informs; `block` stops the save. */
  level: "ok" | "warn" | "block";
};

/** The lines of the live check, in the order the board draws them. */
export function liveLines(c: WebsiteRedirectLiveCheck): LiveLine[] {
  const lines: LiveLine[] = [];
  if (c.invalid.includes("same")) lines.push({ id: "same", level: "block" });
  if (c.invalid.some((i) => i === "from_invalid" || i === "to_invalid")) {
    lines.push({ id: "invalid", level: "block" });
  }
  lines.push({ id: "loop", level: c.loop ? "block" : "ok" });
  lines.push({ id: "target", level: c.targetPublished ? "ok" : "warn" });
  lines.push({ id: "duplicate", level: c.duplicateOf ? "block" : "ok" });
  if (c.chain) lines.push({ id: "chain", level: "warn" });
  return lines;
}

/** Whether Save is allowed: both paths typed, and the server does not block it. */
export const canSaveRedirect = (
  from: string,
  to: string,
  check: WebsiteRedirectLiveCheck | undefined,
): boolean => from.trim() !== "" && to.trim() !== "" && Boolean(check) && !check?.blocked;

/** The loop, drawn as `/a → /b → /a`. */
export const loopText = (path: readonly string[]): string => path.join(" → ");

/* ------------------------------------------------------------------------------------------ */
/* Import and export                                                                          */
/* ------------------------------------------------------------------------------------------ */

export const IMPORT_ROW_LIMIT = 500;
/** A list bigger than this is not read at all (the server reads 500 rows). */
export const IMPORT_MAX_BYTES = 256 * 1024;

export interface ImportCounts {
  ready: number;
  skipped: number;
  loops: number;
  invalid: number;
  repeated: number;
}

/** What the preview's footer says: how many go in, and what is left out and why. */
export function importCounts(p: WebsiteRedirectImportPreview): ImportCounts {
  return {
    ready: p.ready,
    skipped: p.exists,
    loops: p.loops,
    invalid: p.invalid,
    repeated: p.repeated,
  };
}

export const importLook = (
  s: WebsiteImportRowState,
): { tone: "success" | "warning" | "danger"; state: WebsiteImportRowState } => ({
  state: s,
  tone: s === "ready" ? "success" : s === "loop" || s === "invalid" ? "danger" : "warning",
});

/** A file that is too big, or not text, is refused before anything is sent. */
export function importFileProblem(file: { size: number; name: string }): "big" | "type" | null {
  if (file.size > IMPORT_MAX_BYTES) return "big";
  return /\.(csv|txt)$/i.test(file.name) ? null : "type";
}

/** One cell of the export, quoted when it needs to be. */
const cell = (v: string): string => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** The export file: `from,to,type`, the file's own header first (the import skips a header line). */
export function redirectsCsv(
  rows: readonly Pick<WebsiteRedirect, "from" | "to" | "kind">[],
): string {
  return ["from,to,type", ...rows.map((r) => [r.from, r.to, r.kind].map(cell).join(","))].join(
    "\n",
  );
}

/** The sample the import dialog offers: three rows of the shape the import reads. */
export const IMPORT_SAMPLE =
  "from,to,type\n/old-page,/new-page,permanent\n/campaign,/pricing,temporary\n";
