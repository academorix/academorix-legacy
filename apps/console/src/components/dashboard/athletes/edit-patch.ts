/*
 * What the athlete edit form changed, against the athlete it loaded. Only those fields are sent
 * (with the version the form loaded), so a field nobody touched, the medical note above all, is
 * never written back over a colleague's change. Pure: `scripts/__tests__/athlete-edit-patch.test.mjs`.
 */

export interface AthleteEditBase {
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  gender: string;
  medicalNotes: string | null;
}

export interface AthleteEditValues {
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  medicalNotes: string;
}

export type AthleteEditPatch = Partial<AthleteEditBase>;

export function athleteEditPatch(base: AthleteEditBase, v: AthleteEditValues): AthleteEditPatch {
  const patch: AthleteEditPatch = {};
  const firstName = v.firstName.trim();
  const lastName = v.lastName.trim();
  const medicalNotes = v.medicalNotes.trim() || null;
  if (firstName !== base.firstName) patch.firstName = firstName;
  if (lastName !== base.lastName) patch.lastName = lastName;
  if (v.dateOfBirth && v.dateOfBirth !== base.dateOfBirth) patch.dateOfBirth = v.dateOfBirth;
  if (v.gender && v.gender !== base.gender) patch.gender = v.gender;
  if (medicalNotes !== (base.medicalNotes?.trim() || null)) patch.medicalNotes = medicalNotes;
  return patch;
}
