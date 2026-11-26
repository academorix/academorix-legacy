import type { PickupPersonValues } from "@academorix/forms/schemas";

/** A person already on file, as far as the form needs it. */
export interface PickupPersonRecord {
  name: string;
  relationship: PickupPersonValues["relationship"];
  phone: string | null;
  validFrom: string;
  validUntil: string | null;
  /** null = any day. */
  days: readonly number[] | null;
}

/** A new person starts valid from today (the day the form opened), any day, no end date. */
export function pickupDefaultValues(todayIso: string): PickupPersonValues {
  return {
    name: "",
    relationship: "grandparent",
    phone: "",
    validFrom: todayIso,
    validUntil: "",
    anyDay: true,
    days: [],
  };
}

/** The form's values for a person already on file (the form is filled once, when the record arrives). */
export function pickupValuesFrom(existing: PickupPersonRecord): PickupPersonValues {
  return {
    name: existing.name,
    relationship: existing.relationship,
    phone: existing.phone ?? "",
    validFrom: existing.validFrom,
    validUntil: existing.validUntil ?? "",
    anyDay: existing.days === null,
    days: existing.days
      ? existing.days.map((d) => String(d) as PickupPersonValues["days"][number])
      : [],
  };
}

/**
 * The record the form was filled from: the first one seen for the person being edited, kept for
 * the life of the sheet (a refetch never refills the form). `id` empty = adding, nothing to wait for.
 */
export function pickupRecordToKeep<T>(
  id: string | undefined,
  kept: T | null,
  existing: T | undefined,
): T | null {
  return id && !kept && existing ? existing : null;
}

/** The form is ready to show: adding needs nothing, editing waits for the record. */
export function pickupFormReady(id: string | undefined, kept: unknown): boolean {
  return !id || kept !== null;
}

/**
 * Where the edit sheet stands for a person id: `new` (adding, no record), `loading` (the list is
 * not here), `ready` (the record for THIS id was found and kept), `missing` (the list is here and
 * has nobody with this id: an error with a retry, never an endless skeleton).
 */
export type PickupLookup = "new" | "loading" | "ready" | "missing";

export function pickupLookup(
  id: string | undefined,
  people: readonly { id: string }[] | undefined,
  kept: { id: string } | null,
): PickupLookup {
  if (!id) return "new";
  if (kept?.id === id) return "ready";
  if (!people) return "loading";
  return people.some((p) => p.id === id) ? "ready" : "missing";
}

/**
 * The photo ref a save carries for an edit: what the person picked (`null` clears it), else the one
 * on file for THIS person. A record that belongs to another person never lends its ref: an edit for
 * person A never carries person B's photo.
 */
export function pickupPhotoRef(
  id: string | undefined,
  record: { id?: string; photoRef?: string | null } | null | undefined,
  picked: string | null | undefined,
): string | null {
  if (picked !== undefined) return picked;
  return id && record && record.id === id ? (record.photoRef ?? null) : null;
}
