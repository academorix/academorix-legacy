import type { ImportMapping } from "#components/platform/import-csv";
import type { ImportCheck, ImportCommitResult } from "#components/platform/import-drawer-model";

/*
 * Import workbook model: one workbook of four sheets (teams, athletes, guardians, staff invites),
 * each the existing CSV importer. There is no single "import a workbook" call, so the sheets are
 * checked and committed one after the other, in dependency order: an athlete row names a team and a
 * guardian row names an athlete, and a server dry run cannot see rows still in the file. A sheet is
 * "unlocked" once every sheet it depends on is imported, left out or empty; one pass over the
 * unlocked sheets is a "round" (check them, confirm, import them), and the next round follows.
 * Pure state and rules only; the components and the four hooks live beside this file.
 */

export const SHEET_IDS = ["teams", "athletes", "guardians", "staff"] as const;
export type SheetId = (typeof SHEET_IDS)[number];

/** The sheets whose rows a sheet refers to: they have to exist before it can be checked. */
export const SHEET_DEPENDS: Record<SheetId, readonly SheetId[]> = {
  teams: [],
  athletes: ["teams"],
  guardians: ["athletes"],
  staff: [],
};

export type SheetStatus = "open" | "running" | "imported" | "skipped" | "failed";

export interface SheetState {
  csv: string;
  fileName: string;
  mapping: ImportMapping;
  report: ImportCheck | null;
  checkError: string | null;
  status: SheetStatus;
  result: ImportCommitResult | null;
}

export type WorkbookState = Record<SheetId, SheetState>;

export type SheetPhase =
  | "empty"
  | "waiting"
  | "checking"
  | "ready"
  | "fix"
  | "running"
  | "imported"
  | "skipped"
  | "failed";

export const emptySheet = (): SheetState => ({
  csv: "",
  fileName: "",
  mapping: {},
  report: null,
  checkError: null,
  status: "open",
  result: null,
});

export const initialWorkbook = (): WorkbookState => ({
  teams: emptySheet(),
  athletes: emptySheet(),
  guardians: emptySheet(),
  staff: emptySheet(),
});

export type WorkbookAction =
  /** New text for a sheet (a file, a paste, a fix): the earlier check no longer applies. */
  | { type: "text"; sheet: SheetId; csv: string; fileName: string }
  /** The text after Upload read it as comma CSV, with the automatic column match. */
  | { type: "prepare"; sheet: SheetId; csv: string; mapping: ImportMapping }
  | { type: "mapping"; sheet: SheetId; mapping: ImportMapping }
  | { type: "report"; sheet: SheetId; report: ImportCheck }
  | { type: "checkError"; sheet: SheetId; message: string }
  | { type: "committed"; sheet: SheetId; result: ImportCommitResult }
  /** A queued import's job ended: `created` is the job's count. */
  | { type: "jobEnded"; sheet: SheetId; ok: boolean; created: number }
  | { type: "skip"; sheet: SheetId }
  /** A failed sheet tried again: same text and mapping, same sheet key, checked afresh. */
  | { type: "retry"; sheet: SheetId }
  | { type: "reset"; sheet: SheetId };

const touch = (s: SheetState, patch: Partial<SheetState>): SheetState => ({
  ...s,
  report: null,
  checkError: null,
  ...patch,
});

export function workbookReducer(state: WorkbookState, a: WorkbookAction): WorkbookState {
  const s = state[a.sheet];
  switch (a.type) {
    case "text":
      return { ...state, [a.sheet]: touch(s, { csv: a.csv, fileName: a.fileName }) };
    case "prepare":
      return { ...state, [a.sheet]: touch(s, { csv: a.csv, mapping: a.mapping }) };
    case "mapping":
      return { ...state, [a.sheet]: touch(s, { mapping: a.mapping }) };
    case "report":
      return { ...state, [a.sheet]: { ...s, report: a.report, checkError: null } };
    case "checkError":
      return { ...state, [a.sheet]: { ...s, report: null, checkError: a.message } };
    case "committed":
      return {
        ...state,
        [a.sheet]: {
          ...s,
          result: a.result,
          // A queued import is followed through its job; one with no job to follow counts as done.
          status: a.result.queued && a.result.jobId ? "running" : "imported",
        },
      };
    case "jobEnded":
      return {
        ...state,
        [a.sheet]: {
          ...s,
          status: a.ok ? "imported" : "failed",
          result: { created: a.created, skipped: s.report?.invalid ?? 0, queued: true },
        },
      };
    case "skip":
      return { ...state, [a.sheet]: { ...s, status: "skipped" } };
    case "retry":
      // Only a failed sheet goes back; the key is the same, so the server carries on where it stopped.
      return s.status === "failed"
        ? { ...state, [a.sheet]: { ...s, status: "open", report: null, checkError: null } }
        : state;
    case "reset":
      return { ...state, [a.sheet]: emptySheet() };
  }
}

export const hasData = (s: SheetState) => s.csv.trim() !== "";

/** Nothing to wait for: imported, left out, or never filled in. */
export function isSettled(state: WorkbookState, id: SheetId): boolean {
  const s = state[id];
  if (s.status === "imported" || s.status === "skipped") return true;
  return s.status === "open" && !hasData(s);
}

export const isUnlocked = (state: WorkbookState, id: SheetId) =>
  SHEET_DEPENDS[id].every((d) => isSettled(state, d));

export function sheetPhase(state: WorkbookState, id: SheetId): SheetPhase {
  const s = state[id];
  if (s.status !== "open") return s.status;
  if (!hasData(s)) return "empty";
  if (!isUnlocked(state, id)) return "waiting";
  if (s.checkError || (s.report && (s.report.fileErrors.length > 0 || s.report.valid === 0)))
    return "fix";
  return s.report ? "ready" : "checking";
}

const IN_ROUND: readonly SheetPhase[] = ["checking", "ready", "fix"];

/** The sheets this round checks and imports: filled in, not yet imported, and unlocked. */
export const roundSheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter((id) => IN_ROUND.includes(sheetPhase(state, id)));

/** The round's sheets with at least one ready row and no file error. */
export const readySheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter((id) => sheetPhase(state, id) === "ready");

/** The first sheet this one waits for (its dependency not yet imported, left out or empty). */
export const waitingFor = (state: WorkbookState, id: SheetId): SheetId | null =>
  SHEET_DEPENDS[id].find((d) => !isSettled(state, d)) ?? null;

/** `preferred` when it is one of `allowed`, else the first allowed sheet. */
export const pickSheet = (allowed: readonly SheetId[], preferred: SheetId): SheetId =>
  allowed.includes(preferred) ? preferred : (allowed[0] ?? preferred);

/**
 * Sheets whose import did not finish. "failed" is an end state, not a wait: the person tries the
 * sheet again or leaves it out, and the sheets that name it wait behind that choice.
 */
export const failedSheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter((id) => sheetPhase(state, id) === "failed");

/**
 * Next on Validate when nothing is left that can run: no sheet in the round, none importing, and
 * something was imported or failed to show on Complete. A failed sheet (and what waits behind it)
 * must never trap the person on Validate.
 */
export function canFinish(state: WorkbookState): boolean {
  return (
    roundSheets(state).length === 0 &&
    !SHEET_IDS.some((id) => state[id].status === "running") &&
    doneSheets(state).length > 0
  );
}

/** Next on Validate: every sheet of the round is checked and at least one has rows to import. */
export function canImportRound(state: WorkbookState): boolean {
  const round = roundSheets(state);
  return (
    round.length > 0 &&
    round.every((id) => sheetPhase(state, id) !== "checking") &&
    readySheets(state).length > 0
  );
}

/** Sheets with rows that still have to be checked and imported (the round and what waits behind it). */
export const openSheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter((id) => ["waiting", "checking", "ready", "fix"].includes(sheetPhase(state, id)));

export const filledSheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter((id) => hasData(state[id]) && state[id].status === "open");

/** The required columns of a sheet that have no column in the person's file. */
export const unmappedRequired = (required: readonly string[], mapping: ImportMapping): string[] =>
  required.filter((key) => (mapping[key] ?? -1) < 0);

/** The key one sheet's import is made under, derived from the workbook's one key. */
export const sheetKey = (workbookKey: string, id: SheetId) => `${workbookKey}:${id}`;

/**
 * Who an import of these sheets reaches: an athlete row can start a family invite, a guardian row
 * invites or links a guardian, a staff row sends an invite. Teams reach nobody. The counts are the
 * rows the server's dry run called ready.
 */
export function reached(state: WorkbookState, ids: readonly SheetId[]) {
  const valid = (id: SheetId) => (ids.includes(id) ? (state[id].report?.valid ?? 0) : 0);
  return { athletes: valid("athletes"), guardians: valid("guardians"), staff: valid("staff") };
}

export const reachesPeople = (r: ReturnType<typeof reached>) =>
  r.athletes + r.guardians + r.staff > 0;

/** The counts the Complete step adds up. */
export function completeTotals(state: WorkbookState) {
  let created = 0;
  let skipped = 0;
  let failed = 0;
  let incomplete = 0;
  for (const id of SHEET_IDS) {
    const r = state[id].result;
    if (!r) continue;
    created += r.created;
    skipped += r.skipped;
    failed += r.failed?.length ?? 0;
    incomplete += r.incomplete?.length ?? 0;
  }
  return { created, skipped, failed, incomplete };
}

/**
 * The sheets that were imported or are importing, for the Complete step; also a sheet left out
 * after a failed job that had already added rows, so its count is not lost.
 */
export const doneSheets = (state: WorkbookState): SheetId[] =>
  SHEET_IDS.filter(
    (id) =>
      ["imported", "running", "failed"].includes(state[id].status) ||
      (state[id].status === "skipped" && state[id].result !== null),
  );
