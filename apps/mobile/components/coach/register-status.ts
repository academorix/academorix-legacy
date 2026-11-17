/*
 * The register tile's status rules, pure (no React) so they are tested without React Native. The tile is a
 * switch: on = here (present, or late once marked); off = absent. Two small toggles under it mark a late
 * arrival or an excused absence; pressing the one that is on returns the athlete to present. Every status
 * the register sends is one the coach chose by one of these presses.
 */
import type { AttendanceStatus } from "@academorix/domain";

/** Present or late counts as here. */
export const isHere = (value: AttendanceStatus): boolean => value === "present" || value === "late";

/** A press on the tile itself: here goes to absent, anything else (absent, excused) to present. */
export const afterTilePress = (value: AttendanceStatus): AttendanceStatus =>
  isHere(value) ? "absent" : "present";

/** A press on the Late or Excused toggle: the one that is on returns to present, otherwise it is set. */
export const afterToggle = (
  value: AttendanceStatus,
  target: "late" | "excused",
): AttendanceStatus => (value === target ? "present" : target);
