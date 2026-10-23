/** Which sport rows start open: all of them up to three sports, else only the first. */
export function initiallyOpen<T extends string>(sports: readonly T[]): T[] {
  return sports.length > 3 ? sports.slice(0, 1) : [...sports];
}

/** The chosen age groups in the template's order (the row summary lists them as typed there). */
export function chosenAges(all: readonly string[], chosen: readonly string[]): string[] {
  return all.filter((g) => chosen.includes(g));
}
