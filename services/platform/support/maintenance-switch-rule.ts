/*
 * Maintenance mode (ACA-2928), the pure rules of the operator's switch. The switch itself lives at
 * the edge (a KV namespace the edge and Ops Workers share: apps/edge/src/maintenance.ts); the API
 * decides whether an operator may flip it and keeps the operator trail. Pure, so it is tested alone.
 *
 *   - on needs an end time in the future, at most 8 hours away (the switch then ends by itself);
 *   - off needs no end time (one sent is ignored);
 *   - a journal entry (a switch the trail could not take at once: the edge cron's, or a break-glass
 *     ON made in Ops while the API was down, by a member of the configured Access operators group:
 *     apps/operator/worker/break-glass.ts) is trimmed to known fields before it is recorded.
 */

/** The longest a manual switch may stay on. */
export const MAX_MAINTENANCE_MS = 8 * 3600 * 1000;
/** At most this many journal entries per call. */
export const MAX_JOURNAL_ENTRIES = 100;

export type MaintenanceRefusal =
  | "support_maintenance_end_time_required"
  | "support_maintenance_end_time_must_be_in_the_future"
  | "support_maintenance_end_time_at_most_8_hours";

export interface MaintenanceSwitch {
  on: boolean;
  until: string | null;
}

export type CheckedSwitch =
  | { ok: true; value: MaintenanceSwitch }
  | { ok: false; code: MaintenanceRefusal; message: string };

/** The switch an operator asked for, or why it is refused. */
export function checkSwitch(
  req: { on: boolean; until?: string | null },
  now: number,
): CheckedSwitch {
  if (!req.on) return { ok: true, value: { on: false, until: null } };
  const until = typeof req.until === "string" ? Date.parse(req.until) : Number.NaN;
  if (Number.isNaN(until))
    return {
      ok: false,
      code: "support_maintenance_end_time_required",
      message: "maintenance needs an end time",
    };
  if (until <= now)
    return {
      ok: false,
      code: "support_maintenance_end_time_must_be_in_the_future",
      message: "the end time must be in the future",
    };
  if (until - now > MAX_MAINTENANCE_MS)
    return {
      ok: false,
      code: "support_maintenance_end_time_at_most_8_hours",
      message: "the end time can be at most 8 hours away",
    };
  return { ok: true, value: { on: true, until: new Date(until).toISOString() } };
}

/** One journal entry as the Ops Worker sends it (apps/operator/worker/maintenance.ts). */
export interface MaintenanceJournalEntry {
  kind: "auto" | "manual" | "expired";
  on: boolean;
  at: string;
  by?: string;
  reason?: string;
  until?: string;
  streak?: number;
  /** Break-glass: the Access operators group that let the person switch while the API was away. */
  group?: string;
}

const KINDS = new Set(["auto", "manual", "expired"]);
const iso = (v: unknown): string | null =>
  typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
const text = (v: unknown, max: number): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined;

/** The entries worth recording (known kind, a boolean, a time), trimmed; at most MAX_JOURNAL_ENTRIES. */
export function cleanJournal(entries: unknown): MaintenanceJournalEntry[] {
  if (!Array.isArray(entries)) return [];
  const out: MaintenanceJournalEntry[] = [];
  for (const raw of entries.slice(0, MAX_JOURNAL_ENTRIES)) {
    const e = raw as Partial<MaintenanceJournalEntry> | null;
    const at = iso(e?.at);
    if (!e || !KINDS.has(e.kind as string) || typeof e.on !== "boolean" || !at) continue;
    const until = iso(e.until);
    const by = text(e.by, 200);
    const reason = text(e.reason, 500);
    const group = text(e.group, 200);
    out.push({
      kind: e.kind as MaintenanceJournalEntry["kind"],
      on: e.on,
      at,
      ...(by ? { by } : {}),
      ...(reason ? { reason } : {}),
      ...(until ? { until } : {}),
      ...(typeof e.streak === "number" && e.streak >= 0 ? { streak: Math.floor(e.streak) } : {}),
      ...(group ? { group } : {}),
    });
  }
  return out;
}

/** The operator-trail action of a switch. */
export const switchAction = (on: boolean): string =>
  on ? "maintenance.switched_on" : "maintenance.switched_off";

/** The operator-trail action of a journal entry (recorded after the fact). */
export function journalAction(e: MaintenanceJournalEntry): string {
  if (e.kind === "expired") return "maintenance.manual_expired";
  if (e.kind === "auto") return e.on ? "maintenance.auto_on" : "maintenance.auto_off";
  // ACA-2928 w2: with the API away only break-glass ON is accepted; an older "off" entry keeps its name.
  return e.on ? "maintenance.break_glass_on" : "maintenance.switched_off_offline";
}

/** The trail line of a journal entry: what, when, who (as Access named them), why. Never a member. */
export function journalBody(e: MaintenanceJournalEntry): string {
  const parts = [`${e.kind} ${e.on ? "on" : "off"} at ${e.at}`];
  if (e.until) parts.push(`until ${e.until}`);
  if (e.streak !== undefined) parts.push(`after ${e.streak} failed checks`);
  if (e.by) parts.push(`by ${e.by}`);
  if (e.group) parts.push(`(break-glass, Access group ${e.group})`);
  if (e.reason) parts.push(`— ${e.reason}`);
  return parts.join(" ");
}
