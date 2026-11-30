import { isMinor, type IsoDate } from "@academorix/domain";

/** The athlete's own record decides; until it loads (no date of birth), stay minor-safe. */
export function isAdultAthlete(dateOfBirth: IsoDate | null | undefined, now: Date): boolean {
  return dateOfBirth ? !isMinor(dateOfBirth, now) : false;
}
