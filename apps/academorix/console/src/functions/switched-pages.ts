/*
 * Console pages an academy switch decides, beyond the person's permissions (lib/access.ts) and the build's module flags
 * (lib/modules.ts). The switches are the server's answer for the academy (its Member Config flags): the console never
 * decides them. A page whose switch is off is not listed in the nav or ⌘K; a typed link still opens it, and the page
 * then shows the server's own answer (for Vision: cameras are not switched on).
 */

/** The academy switches the console's listing asks about, as the server answered them. */
export interface AcademySwitches {
  /** Venue cameras: the platform kill switch (`venue.cameras.available`) and the academy's Ops switch (`venue.cameras`). */
  cameras: boolean;
}

/** Path prefix (segment-aware) → whether its switch is on. */
const SWITCHED_PAGES: readonly (readonly [prefix: string, on: (s: AcademySwitches) => boolean])[] =
  [
    // The Vision home (ACA-2830): camera health and "Add a stream".
    ["/vision", (s) => s.cameras],
  ];

const bare = (path: string) => (path.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";

/**
 * Whether a console path may be listed under the academy's switches: true for every path no switch decides, else the
 * switch's answer.
 */
export function switchedOn(path: string, switches: AcademySwitches): boolean {
  const p = bare(path);
  for (const [prefix, on] of SWITCHED_PAGES)
    if (p === prefix || p.startsWith(`${prefix}/`)) return on(switches);
  return true;
}
