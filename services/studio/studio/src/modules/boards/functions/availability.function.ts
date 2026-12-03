/**
 * A Studio player's availability on the team's board roster, from the RSVP and medical's status
 * words (Studio's `medical_status` read model, fed by `medical-status-changed`).
 *
 * ACA-3992 (special category): every coach of the team reads this note, so it is never a
 * diagnosis. An injured player reads "Not cleared to play" whatever note is stored (a row written
 * before medical stopped publishing the injury's label still holds it); a return-to-play
 * restriction is coach-safe and stays. The stored note is also cut at the subscriber
 * (`storedStatusNote`), so the label is not kept either.
 */

/** What an injured player's availability note says (never the injury). */
export const INJURED_NOTE = "Not cleared to play";

/** Studio's stored medical status words for one athlete. */
export interface MedicalWords {
  status: string;
  statusNote?: string | null;
  clearance: string;
}

/** A player's availability and its note. */
export interface PlayerAvailability {
  availability: "available" | "unavailable" | "doubtful";
  note: string | null;
}

/**
 * The note Studio stores from a `medical-status-changed` event: none while injured (the note an
 * injured player shows is fixed, `INJURED_NOTE`), the coach-safe words otherwise.
 */
export function storedStatusNote(status: string, note: string | null): string | null {
  return status === "injured" ? null : note;
}

/**
 * One player's availability: a declined RSVP first, then the medical words (injured, an expired
 * or missing pre-participation clearance); a recently cleared player shows the restriction.
 */
export function playerAvailability(input: {
  declined: boolean;
  medical: MedicalWords | null;
}): PlayerAvailability {
  const m = input.medical;
  if (input.declined) return { availability: "unavailable", note: "Not coming" };
  if (m?.status === "injured") return { availability: "unavailable", note: INJURED_NOTE };
  if (m?.clearance === "expired")
    return { availability: "unavailable", note: "Medical clearance expired" };
  if (m?.clearance === "unknown")
    return { availability: "doubtful", note: "No medical clearance on file" };
  return {
    availability: "available",
    note: m?.status === "cleared" ? (m.statusNote ?? null) : null,
  };
}
