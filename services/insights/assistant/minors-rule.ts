/** DPIA C10, pure: an athlete record says under 18. No record (staff, guardians) → not a minor athlete. */
export const isMinorAthlete = (age: number | null): boolean => age !== null && age < 18;

/** The refusal an athlete under 18 gets from every AI entry point (minors.ts). */
export const MINOR_AI_OFF = "Academorix AI is not available for athletes under 18";
