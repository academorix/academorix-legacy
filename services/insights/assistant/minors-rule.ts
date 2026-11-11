/** DPIA C10, pure: an athlete record says under 18. No record (staff, guardians) → not a minor athlete. */
export const isMinorAthlete = (age: number | null): boolean => age !== null && age < 18;
