/**
 * The parts the medical card view shows, in order (D6, ACA-2107).
 *
 * `heldBack` = the on-duty coach without the guardian's Medical sharing consent: the server sent
 * the emergency information only (`cardScope: "emergency"`). The view then shows ONE "not shared"
 * callout in place of conditions, medication and blood type, never their empty states ("None
 * recorded.", "Not recorded"): an empty list there would read as "no conditions, no medication",
 * which a coach could act on.
 */
export type MedicalCardPart =
  | "allergies"
  | "heldBack"
  | "conditions"
  | "medication"
  | "contacts"
  | "bloodType";

export function medicalCardParts(heldBack: boolean): readonly MedicalCardPart[] {
  return heldBack
    ? ["allergies", "heldBack", "contacts"]
    : ["allergies", "conditions", "medication", "contacts", "bloodType"];
}

/** The parts whose empty state says "none recorded" / "not recorded". */
export const EMPTY_STATE_PARTS: readonly MedicalCardPart[] = [
  "conditions",
  "medication",
  "bloodType",
];
