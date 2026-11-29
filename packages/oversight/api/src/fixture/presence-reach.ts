/*
 * Who may read whose devices (PRESENCE-AND-PROOF.md, "bound devices"): an official's phone or browser is
 * seen by another only where their reach meets, never authority-wide. A manager with an office sees the
 * devices of the officials who work in that office; an official outside it is `not_found`, with the
 * same answer as an id that does not exist (spec 1, rule 2). Pure: it reads two reaches and nothing else.
 */

/** What a reach is made of (`WorldOfficial.all` and `.leaves`). */
export interface ReachOf {
  /** The whole jurisdiction. */
  all: boolean;
  /** The smallest areas the official may see. */
  leaves: readonly string[];
}

/** Whether `viewer`'s reach meets `other`'s: the whole jurisdiction meets every official who works anywhere. */
export function officialInReach(viewer: ReachOf, other: ReachOf): boolean {
  if (viewer.all) return true;
  return other.leaves.some((leaf) => viewer.leaves.includes(leaf));
}
