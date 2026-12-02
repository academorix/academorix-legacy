/*
 * Staff status (ACA-1837, services/workforce/workforce): the few words a coach or staff member shows so
 * a family and the front desk can see who is reachable without phoning. A closed list of WORDS, never
 * free text and never a place: a status says "In a session", not which pitch, room or venue.
 *
 *   on_the_pitch      out with the squad
 *   in_a_session      in a session
 *   off_today         not working today
 *   at_a_tournament   away at a tournament
 *
 * Every status clears itself: a session word at the end of its session, "off today" at the end of the
 * academy's local day, a tournament at the end the person gave (at most a week). The words are ids:
 * a client turns each into its own wording (`terminology()` / its translations), so no sport is named
 * here. Where a status came from is `source`: the person ("manual"), the rota and the sessions they
 * coach ("schedule"), or their clock-in together with a session ("clock").
 */

export type StaffStatusWord = "on_the_pitch" | "in_a_session" | "off_today" | "at_a_tournament";

// The type is written out (not read from the list) because Encore's parser reads it from a service's
// wire types and cannot follow an indexed access on a list.
export const STAFF_STATUS_WORDS: readonly StaffStatusWord[] = [
  "on_the_pitch",
  "in_a_session",
  "off_today",
  "at_a_tournament",
];

export const isStaffStatusWord = (v: unknown): v is StaffStatusWord =>
  typeof v === "string" && STAFF_STATUS_WORDS.some((w) => w === v);

/** Where a shown status came from. Only "manual" is stored as a person's choice; the rest are worked out. */
export type StaffStatusSource = "manual" | "schedule" | "clock";

export const STAFF_STATUS_SOURCES: readonly StaffStatusSource[] = ["manual", "schedule", "clock"];

export const isStaffStatusSource = (v: unknown): v is StaffStatusSource =>
  typeof v === "string" && STAFF_STATUS_SOURCES.some((s) => s === v);
