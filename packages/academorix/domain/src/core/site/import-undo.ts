/*
 * Undo for an import (Oryx import, row MS-1e / G11). Pure rule: which rows an import CREATED may be taken out again.
 * The services record a batch (the rows one import run created, by table and id, in the same transaction as the import) and,
 * on an undo, read what has happened to those rows since. This file decides; the services delete.
 *
 * The rule is cautious and says why:
 *  - only rows the batch CREATED are ever candidates; a row the import only matched (`exists`) is never in the batch;
 *  - a created row that something now depends on (an attendance mark, a roster place, an invoice, a message) stays, with the
 *    reasons, so an undo never takes away work people did after the import;
 *  - a batch already undone cannot be undone twice, and an old batch (default 14 days) is refused: after that the rows are the
 *    academy's own and are removed one by one;
 *  - a batch with a row outside the part of the academy the caller manages is refused as a whole: the import's own door checks
 *    each row's place, so the undo does too, and a half undo by one person would leave the rest out of everyone's reach;
 *  - rows go out children first (the caller passes the order), so a parent never goes before what hangs on it.
 * No clock here: the caller passes `now`.
 */

export interface ImportedRow {
  /** The table (or kind) the importing service wrote, e.g. `athletes`, `sessions`. */
  table: string;
  id: string;
}

export interface ImportBatch {
  id: string;
  /** ISO time the import ran. */
  importedAt: string;
  status: "done" | "undone";
  /** Only rows the import created. */
  created: readonly ImportedRow[];
}

/** What the service found hanging on one created row now: plain words such as "3 attendance marks". Empty or absent = free. */
export interface RowUse {
  table: string;
  id: string;
  usedBy: readonly string[];
}

export interface UndoRules {
  /** Tables the undo knows how to remove, children first: a table not listed is kept, never guessed. */
  order: readonly string[];
  /** Oldest batch an undo may still take out, in days (default 14). */
  maxAgeDays?: number;
  /** Created rows the caller may not manage (outside their part of the academy). One of them refuses the whole undo. */
  outsideReach?: readonly ImportedRow[];
}

export interface KeptRow extends ImportedRow {
  reasons: string[];
}

export type UndoPlan =
  | { ok: false; reason: string }
  | { ok: true; remove: ImportedRow[]; keep: KeptRow[]; counts: { remove: number; keep: number } };

export const DEFAULT_UNDO_MAX_AGE_DAYS = 14;
const DAY_MS = 24 * 60 * 60 * 1000;

const key = (r: ImportedRow): string => `${r.table}\u0000${r.id}`;

/** What an undo of `batch` would do, given what hangs on its rows now. Same input, same plan. */
export function planUndo(
  batch: ImportBatch,
  usage: readonly RowUse[],
  rules: UndoRules,
  now: string,
): UndoPlan {
  if (batch.status === "undone")
    return { ok: false, reason: "This import has already been undone." };
  const imported = Date.parse(batch.importedAt);
  const at = Date.parse(now);
  if (!Number.isFinite(imported) || !Number.isFinite(at))
    return { ok: false, reason: "The import time or today's time is not a real time." };
  const maxAge = rules.maxAgeDays ?? DEFAULT_UNDO_MAX_AGE_DAYS;
  if (at - imported > maxAge * DAY_MS)
    return {
      ok: false,
      reason: `This import is more than ${maxAge} days old. Its rows are the academy's own now: remove them one by one.`,
    };

  const created = new Set(batch.created.map(key));
  if ((rules.outsideReach ?? []).some((r) => created.has(key(r))))
    return {
      ok: false,
      reason:
        "Part of this import is outside the part of the academy you manage. An owner, or an admin over all of it, can undo it.",
    };

  const used = new Map<string, readonly string[]>();
  for (const u of usage) used.set(key(u), u.usedBy);
  const rank = new Map(rules.order.map((t, i): [string, number] => [t, i]));

  const seen = new Set<string>();
  const remove: ImportedRow[] = [];
  const keep: KeptRow[] = [];
  for (const row of batch.created) {
    if (seen.has(key(row))) continue;
    seen.add(key(row));
    if (!rank.has(row.table)) {
      keep.push({ ...row, reasons: ["This kind of row is not part of the undo rules."] });
      continue;
    }
    const by = used.get(key(row)) ?? [];
    if (by.length > 0) keep.push({ ...row, reasons: by.map((b) => `In use: ${b}`) });
    else remove.push({ table: row.table, id: row.id });
  }
  // Children first, then by id so the order is the same every time.
  remove.sort(
    (a, b) => (rank.get(a.table) ?? 0) - (rank.get(b.table) ?? 0) || a.id.localeCompare(b.id),
  );
  return { ok: true, remove, keep, counts: { remove: remove.length, keep: keep.length } };
}

/** An imported session as it stands now: the fields a person can change after the import. */
export interface ImportedSessionState {
  version: number;
  notes: string | null;
  sessionPlanId: string | null;
  lineupId: string | null;
  coachStaffIds: readonly string[];
  resourceIds: readonly string[];
  fixtureId: string | null;
  meetAt: string | null;
  pictureFileId: string | null;
  /** ISO time the import wrote the session (null = not an imported session). */
  importedAt: string | null;
  /** ISO time of the last change the app recorded. */
  updatedAt: string;
}

/**
 * What a person has done to an imported session since the import, in plain words (empty = untouched). The import writes no notes,
 * no plan, no lineup, no coaches, no resources, no match, no meeting time, no picture and version 1, so any of them set, a version
 * above 1 or a change recorded after the import time means someone worked on it, and the undo keeps it (the lead's rule: an undo
 * never takes away what people did after the import).
 */
export function sessionChangesSinceImport(s: ImportedSessionState): string[] {
  const out: string[] = [];
  if (s.notes !== null && s.notes.trim() !== "") out.push("notes written since the import");
  if (s.sessionPlanId !== null) out.push("a session plan attached");
  if (s.lineupId !== null) out.push("a lineup attached");
  if (s.coachStaffIds.length > 0) out.push("coaches assigned");
  if (s.resourceIds.length > 0) out.push("resources booked");
  if (s.fixtureId !== null) out.push("linked to a match");
  if (s.meetAt !== null) out.push("a meeting time set");
  if (s.pictureFileId !== null) out.push("a picture added");
  const imported = s.importedAt === null ? Number.NaN : Date.parse(s.importedAt);
  const updated = Date.parse(s.updatedAt);
  const changedLater =
    s.version > 1 ||
    s.importedAt === null ||
    (Number.isFinite(imported) && Number.isFinite(updated) && updated > imported);
  if (changedLater && out.length === 0) out.push("changed since the import");
  return out;
}

/** How long one import run may take to write an athlete and its team place: a place written within it is the import's own. */
export const IMPORT_ROW_SLACK_MS = 5 * 60 * 1000;

/** One team place of an imported athlete, as it stands now (ISO times). */
export interface PlacementTimes {
  createdAt: string;
  updatedAt: string;
}

/**
 * How many of an imported athlete's team places a person made or changed after the import (lead ruling 1c): the import writes the
 * athlete and its first place together, so a place created or changed more than `IMPORT_ROW_SLACK_MS` after the athlete is someone's
 * later work, and the undo keeps the athlete (archiving would end that place). A time that does not parse counts as changed.
 */
export function placementsChangedSinceImport(
  athleteCreatedAt: string,
  placements: readonly PlacementTimes[],
): number {
  const born = Date.parse(athleteCreatedAt);
  if (!Number.isFinite(born)) return placements.length;
  let changed = 0;
  for (const p of placements) {
    const created = Date.parse(p.createdAt);
    const updated = Date.parse(p.updatedAt);
    if (
      !Number.isFinite(created) ||
      !Number.isFinite(updated) ||
      created - born > IMPORT_ROW_SLACK_MS ||
      updated - born > IMPORT_ROW_SLACK_MS
    )
      changed += 1;
  }
  return changed;
}
