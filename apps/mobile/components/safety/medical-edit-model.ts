import type { Allergy, EmergencyContact, MedicalCard, MedicalCondition } from "@academorix/domain";

export interface MedicalFormFields {
  allergies: Allergy[];
  conditions: MedicalCondition[];
  medications: string[];
  contacts: EmergencyContact[];
  bloodType: string;
  /** The card version these fields came from (0 when there is no card yet). */
  version: number;
}

/** Fill the form only while it holds nothing yet and the card read has arrived (never on a refetch). */
export function shouldFillMedicalForm(loaded: boolean, dataArrived: boolean): boolean {
  return !loaded && dataArrived;
}

/**
 * The form's starting fields from the card read: independent copies (editing never touches the
 * query's data); no card yet starts with one empty emergency contact.
 */
export function medicalFormFields(
  card:
    | Pick<
        MedicalCard,
        "allergies" | "conditions" | "medications" | "emergencyContacts" | "bloodType" | "version"
      >
    | null
    | undefined,
): MedicalFormFields {
  const c = card ?? null;
  return {
    allergies: c ? c.allergies.map((a) => ({ ...a })) : [],
    conditions: c ? c.conditions.map((x) => ({ ...x })) : [],
    medications: c ? [...c.medications] : [],
    contacts: c
      ? c.emergencyContacts.map((x) => ({ ...x }))
      : [{ name: "", relationship: "", phone: "" }],
    bloodType: c?.bloodType ?? "",
    version: c?.version ?? 0,
  };
}
