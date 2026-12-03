import { isSafetyPath, isSafetySettingsPath } from "../safety/emergency-model";

/*
 * What the console shows while the active academy is suspended (ACA-3186, board
 * SafetyAlwaysSuspended on the care canvas). Pure, so the gate and its tests share it. The server
 * refuses every call into a suspended academy except child safety and the ways out
 * (services/platform/service-kit/read-only.ts); these views only explain that, they never open
 * anything the server refuses.
 *
 *   home             the suspended home on `/`: what stays open for child safety, what is paused, why
 *   safety           a safety screen, under the suspended banner
 *   safety-settings  a safety settings page: closed, the rules already set keep working (board F)
 *   paused           every other page: paused while suspended (board B)
 */
export type SuspendedView = "home" | "safety" | "safety-settings" | "paused";

export function suspendedView(pathname: string): SuspendedView {
  if (pathname === "/" || pathname === "") return "home";
  if (isSafetyPath(pathname)) return "safety";
  if (isSafetySettingsPath(pathname)) return "safety-settings";
  return "paused";
}

/** The suspended home's tiles, in the board's order. `path` is where each one opens. */
export const SAFETY_TILES = [
  { id: "registers", path: "/attendance/registers" },
  { id: "checkIn", path: "/front-desk" },
  { id: "visitors", path: "/front-desk/visitors" },
  { id: "concern", path: null },
  { id: "incidents", path: "/health/incidents" },
  { id: "medical", path: "/health/medical" },
  { id: "emergency", path: "/health/emergency" },
  { id: "safeguarding", path: "/health/safeguarding" },
] as const;

export type SafetyTileId = (typeof SAFETY_TILES)[number]["id"];

/** Every tile path opens under the suspended gate (a tile never leads to a paused page). */
export function tilePathsOpen(): boolean {
  return SAFETY_TILES.every((t) => t.path === null || isSafetyPath(t.path));
}

/** The board's "Paused while suspended" list, in its order. */
export const PAUSED_AREAS = ["money", "messages", "schedule", "people", "settings"] as const;

/** Registers the caller can still take today: the server's own `canTake` (GET /attendance/today). */
export function registersToTake(registers: readonly { canTake: boolean }[] | undefined): number {
  return registers?.filter((r) => r.canTake).length ?? 0;
}
