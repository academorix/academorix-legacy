/*
 * Settings → Users & access, the grant drawer's end date (ACA-2885, after B2). Pure: it builds what the
 * drawer sends and decides nothing about who may do what; the server's grant checks (B1, B2) do.
 * The drawer picks a day; a grant's stored end may be any time of day (one given through the API),
 * so the end is sent only when the person changed the day. Resending an unchanged day as its last
 * second would move such an end later and the server would refuse even a note change.
 * `grant-change-model.test.ts` runs it with `node:test`.
 */
import type { ChangeAccessGrantInput } from "@academorix/api";

/**
 * The day the drawer shows for a stored end: its UTC date (`YYYY-MM-DD`), or null for an open end.
 *
 * @param expiresAt - The grant's stored end (ISO 8601), or null / undefined for none.
 * @returns The end's UTC day, or null.
 */
export function grantEndDay(expiresAt: string | null | undefined): string | null {
  return expiresAt ? expiresAt.slice(0, 10) : null;
}

/**
 * The end a grant ends up with for the day in the drawer, and whether the person changed it.
 * The same day as the stored end keeps the stored end exactly (whatever its time of day); another
 * day ends at that day's last second in UTC; no day is an open end.
 *
 * @param current - The grant's stored end, or null / undefined for an open end or a new grant.
 * @param day - The drawer's date field value (`YYYY-MM-DD`, or empty / null for none).
 * @returns The end to show or send, and `changed` when it differs from the stored day.
 */
export function grantEnd(
  current: string | null | undefined,
  day: unknown,
): { expiresAt: string | null; changed: boolean } {
  const picked = typeof day === "string" && day ? day : null;
  if (picked === grantEndDay(current)) return { expiresAt: current ?? null, changed: false };
  return { expiresAt: picked ? `${picked}T23:59:59Z` : null, changed: true };
}

/**
 * What the edit drawer sends to change a grant: the note and conditions, plus `expiresAt` only
 * when the person changed the day. Left out, the server keeps the stored end untouched; sent, the
 * server's B2 check refuses any later or open end on a restricted grant.
 *
 * @param args - The write's idempotency key, the grant id and stored end, and the form's values.
 * @returns The change input for `useChangeAccessGrant`.
 */
export function grantChangeInput(args: {
  idempotencyKey: string;
  id: string;
  current: string | null | undefined;
  day: unknown;
  note: string | null;
  conditions: readonly string[];
}): ChangeAccessGrantInput {
  const end = grantEnd(args.current, args.day);
  return {
    idempotencyKey: args.idempotencyKey,
    id: args.id,
    ...(end.changed ? { expiresAt: end.expiresAt } : {}),
    note: args.note,
    conditions: [...args.conditions],
  };
}
