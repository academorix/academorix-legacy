import { InvalidInputError, zonedWallToUtc, type CredentialKind } from "@academorix/domain";

import { datesBetween, ROLE_MAX, weekdayOf } from "./rules.function";

/*
 * Shift templates: the pure half (no I/O). A template is a named weekly pattern for one venue
 * ("a normal Saturday"); applying it to a period makes DRAFT shifts. The service reads and writes
 * the rows; these functions only check a slot list and work out which shifts a period needs.
 *
 * A slot is a weekday (0 Sunday to 6 Saturday, in the academy's zone), a local start and end
 * minute (it may not cross midnight), a role, a head count (1..20: a slot for three people makes
 * three shifts, "seats" 1 to 3, because one shift holds one live assignment) and optionally the
 * credential a person needs (a safety credential kind, kept as the word only: safety decides).
 *
 * Exported signatures (keep this block current):
 *   type TemplateCredential = CredentialKind                     the safety credential kinds
 *   TEMPLATE_CREDENTIALS: readonly TemplateCredential[]
 *   interface SlotInput { weekday; startMinute; endMinute; role; requiredStaff?; requiredCredential?; offSite?; remoteAllowed? }
 *   interface CleanSlot { weekday; startMinute; endMinute; role; requiredStaff; requiredCredential | null; offSite; remoteAllowed }
 *   interface PlannedShift { slotId; seat; date; startsAt: Date; endsAt: Date; role; offSite; remoteAllowed }
 *   cleanSlots(input: unknown): CleanSlot[]                      validates and trims; throws InvalidInputError
 *   cleanTemplateName(v: unknown): string                        1..80 characters
 *   plannedShifts(slots, fromDate, toDate, timeZone): PlannedShift[]
 *                                                               every seat of every matching slot per day, in time order
 *   APPLY_MAX_DAYS, TEMPLATE_SLOTS_MAX, TEMPLATE_NAME_MAX
 */

export type TemplateCredential = CredentialKind;
export const TEMPLATE_CREDENTIALS = [
  "background_check",
  "licence",
  "first_aid",
  "safeguarding_training",
] as const satisfies readonly TemplateCredential[];

export const TEMPLATE_NAME_MAX = 80;
export const TEMPLATE_SLOTS_MAX = 100;
export const APPLY_MAX_DAYS = 92;

export interface SlotInput {
  weekday: number;
  startMinute: number;
  endMinute: number;
  role: string;
  requiredStaff?: number | null;
  requiredCredential?: string | null;
  offSite?: boolean | null;
  remoteAllowed?: boolean | null;
}

export interface CleanSlot {
  weekday: number;
  startMinute: number;
  endMinute: number;
  role: string;
  requiredStaff: number;
  requiredCredential: TemplateCredential | null;
  offSite: boolean;
  remoteAllowed: boolean;
}

export interface PlannedShift {
  slotId: string;
  seat: number;
  date: string;
  startsAt: Date;
  endsAt: Date;
  role: string;
  offSite: boolean;
  remoteAllowed: boolean;
}

const whole = (v: unknown, min: number, max: number, field: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max)
    throw new InvalidInputError(`${field} is a whole number from ${min} to ${max}`);
  return v;
};

export function cleanTemplateName(v: unknown): string {
  const t = typeof v === "string" ? v.trim() : "";
  if (!t || t.length > TEMPLATE_NAME_MAX)
    throw new InvalidInputError(`name is 1 to ${TEMPLATE_NAME_MAX} characters`);
  return t;
}

/** Checks a slot list (1..100 slots) and returns it cleaned; the first fault is the error. */
export function cleanSlots(input: unknown): CleanSlot[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > TEMPLATE_SLOTS_MAX)
    throw new InvalidInputError(`slots is a list of 1 to ${TEMPLATE_SLOTS_MAX} slots`);
  return input.map((raw: unknown, i): CleanSlot => {
    const s = (raw ?? {}) as Partial<SlotInput>;
    const at = `slots[${i}]`;
    const weekday = whole(s.weekday, 0, 6, `${at}.weekday`);
    const startMinute = whole(s.startMinute, 0, 1439, `${at}.startMinute`);
    const endMinute = whole(s.endMinute, 1, 1440, `${at}.endMinute`);
    if (endMinute <= startMinute)
      throw new InvalidInputError(`${at} must end after it starts (a slot can't cross midnight)`);
    const role = typeof s.role === "string" ? s.role.trim() : "";
    if (!role || role.length > ROLE_MAX)
      throw new InvalidInputError(`${at}.role is 1 to ${ROLE_MAX} characters`);
    const requiredStaff =
      s.requiredStaff === undefined || s.requiredStaff === null
        ? 1
        : whole(s.requiredStaff, 1, 20, `${at}.requiredStaff`);
    const cred = s.requiredCredential ?? null;
    if (cred !== null && !(TEMPLATE_CREDENTIALS as readonly string[]).includes(cred))
      throw new InvalidInputError(`${at}.requiredCredential is not a credential kind`);
    for (const f of ["offSite", "remoteAllowed"] as const)
      if (s[f] !== undefined && s[f] !== null && typeof s[f] !== "boolean")
        throw new InvalidInputError(`${at}.${f} is true or false`);
    return {
      weekday,
      startMinute,
      endMinute,
      role,
      requiredStaff,
      requiredCredential: cred as TemplateCredential | null,
      offSite: s.offSite ?? false,
      remoteAllowed: s.remoteAllowed ?? false,
    };
  });
}

const pad = (n: number): string => String(n).padStart(2, "0");
const wallOf = (date: string, minute: number): string =>
  `${date}T${pad(Math.floor(minute / 60) % 24)}:${pad(minute % 60)}`;

/** The instant a local date and minute of the day happen in the academy's zone (1440 = next midnight). */
function instantOf(date: string, minute: number, timeZone: string): Date {
  if (minute < 1440) return zonedWallToUtc(wallOf(date, minute), timeZone);
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return zonedWallToUtc(wallOf(next.toISOString().slice(0, 10), 0), timeZone);
}

/**
 * The shifts a period needs from a template: for each date from `fromDate` to `toDate` (both
 * included, at most 92 days) every seat of every slot of that weekday, with the slot's local times
 * turned into instants in the academy's zone. `slots` carry their public id.
 */
export function plannedShifts(
  slots: readonly (CleanSlot & { id: string })[],
  fromDate: string,
  toDate: string,
  timeZone: string,
): PlannedShift[] {
  const dates = datesBetween(fromDate, toDate);
  if (dates.length > APPLY_MAX_DAYS)
    throw new InvalidInputError(`a period is at most ${APPLY_MAX_DAYS} days`);
  const out: PlannedShift[] = [];
  for (const date of dates) {
    const weekday = weekdayOf(date);
    for (const s of slots.filter((x) => x.weekday === weekday))
      for (let seat = 1; seat <= s.requiredStaff; seat++)
        out.push({
          slotId: s.id,
          seat,
          date,
          startsAt: instantOf(date, s.startMinute, timeZone),
          endsAt: instantOf(date, s.endMinute, timeZone),
          role: s.role,
          offSite: s.offSite,
          remoteAllowed: s.remoteAllowed,
        });
  }
  return out.sort(
    (a, b) =>
      a.startsAt.getTime() - b.startsAt.getTime() ||
      a.slotId.localeCompare(b.slotId) ||
      a.seat - b.seat,
  );
}
