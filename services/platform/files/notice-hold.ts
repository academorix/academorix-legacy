/*
 * Staff photo notice holds, the pure part (ACA-683 promotion #8c: ACA-2964, ACA-2965). No I/O, so
 * it runs under a plain unit test; `notice-holds.ts` reads what these rules need and writes what
 * they decide.
 *
 * While a staff member has not acknowledged the photo notice line (tenancy's `noticePending`, with
 * `staff.photo.requireAcknowledgement` on, the default; unknown counts as not acknowledged):
 *
 *   - the media library refuses to copy their photo (or any copy made from it, or anything held)
 *     into a slot families see (`copyRefusedForNotice`);
 *   - a family-visible copy already made from it is HELD (`notice_held_at`): signed for nobody,
 *     never deleted, and released by itself on the sweep after the acknowledgement
 *     (`holdWanted` + `noticeHoldChange`). A Showcase output's community copies are held the same
 *     way, on Showcase's word (its sweep knows which pictures an output carries).
 *
 * All of it is behind the platform flag `staffPhoto.hideUnacknowledgedPublished` (off everywhere
 * until the adversarial verify passes). Off: nothing is refused and every hold is released. An
 * unreadable flag counts as on for a refusal (fail safe) and as "no answer" for the sweep, which
 * then changes nothing (a hold is never dropped, nor placed, on an answer it didn't get).
 */

/** The platform flag gating both parts (read with `config.platformCapabilityFlag`). */
export const NOTICE_HIDE_FLAG = "staffPhoto.hideUnacknowledgedPublished";

/** The purpose of a staff member's approved photo (the root a staff photo copy chain starts at). */
export const STAFF_PHOTO_PURPOSE = "staff_official_photo";

/**
 * Library use targets that only staff ever see: an Activity comment (`activity_attachment`, the
 * workspace's staff readers; a guardian thread is staff-only too). Every other target, today
 * `community_media` (a community post families read), and any target added later, counts as
 * family-visible until it is listed here (fail safe).
 */
export const STAFF_ONLY_USE_TARGETS: readonly string[] = ["activity_attachment"];

/** Whether a copy made for this slot purpose can reach a family (anything not known staff-only). */
export const familyVisibleTarget = (purpose: string): boolean =>
  !STAFF_ONLY_USE_TARGETS.includes(purpose);

/** One file of a copy chain, as the rules need it (ids and purposes only). */
export interface ChainLink {
  id: string;
  purpose: string;
  ownerId: string | null;
  /** The file it was copied from (`media_source_id`); null for an original. */
  mediaSourceId: string | null;
  /** Held now for a staff photo notice. */
  held: boolean;
}

/**
 * The chain from `id` back to its original: `[the file, its source, …, the original]`. Null when a
 * link is missing (a source deleted or out of reach) or the chain is longer than `maxDepth` copies:
 * the root is then unknown, and callers treat unknown as "may carry a waiting staff photo".
 */
export function chainOf(
  id: string,
  files: ReadonlyMap<string, ChainLink>,
  maxDepth: number,
): ChainLink[] | null {
  const chain: ChainLink[] = [];
  const seen = new Set<string>();
  let cur = files.get(id);
  while (cur) {
    if (seen.has(cur.id)) return null;
    seen.add(cur.id);
    chain.push(cur);
    if (cur.mediaSourceId === null) return chain;
    if (chain.length > maxDepth) return null;
    cur = files.get(cur.mediaSourceId);
  }
  return null;
}

/**
 * Does the library refuse this copy (ACA-2965)? Only for a family-visible target, and never with
 * the flag off. Refused when the provenance is unknown, when anything in the chain is held, or when
 * the original is a staff photo whose notice is pending or unknown (`rootPending` null).
 */
export function copyRefusedForNotice(input: {
  /** The flag: null = unreadable (counts as on). */
  flagOn: boolean | null;
  /** The slot purpose the copy is made for. */
  target: string;
  /** The source's chain (`chainOf`), null when unknown. */
  chain: readonly ChainLink[] | null;
  /** Whether the original (a staff photo) waits for its notice; null = unknown. */
  rootPending: boolean | null;
}): boolean {
  if (!familyVisibleTarget(input.target)) return false;
  if (input.flagOn === false) return false;
  const chain = input.chain;
  if (!chain || chain.length === 0) return true;
  if (chain.some((l) => l.held)) return true;
  const root = chain[chain.length - 1]!;
  if (root.purpose !== STAFF_PHOTO_PURPOSE) return false;
  return input.rootPending !== false;
}

/**
 * Should a family-visible copy be held now? `null` = no answer (the flag or the notice state could
 * not be read): the sweep changes nothing on it. Flag off: never held.
 */
export function holdWanted(flagOn: boolean | null, rootPending: boolean | null): boolean | null {
  if (flagOn === null) return null;
  if (!flagOn) return false;
  return rootPending;
}

/** The change a copy needs: hold it, restore it, or nothing (also on no answer). */
export function noticeHoldChange(held: boolean, wanted: boolean | null): "hold" | "restore" | null {
  if (wanted === null) return null;
  if (wanted && !held) return "hold";
  if (!wanted && held) return "restore";
  return null;
}

/**
 * The copies a staff photo notice sweep decides about: family-visible copies, not taken down,
 * whose chain is known and starts at a staff photo. Copies rooted elsewhere (a Showcase output, a
 * community photo, a goal photo) are left alone: Showcase decides for its own outputs' copies.
 */
export function staffPhotoCopies(
  files: ReadonlyMap<string, ChainLink & { hidden: boolean }>,
  maxDepth: number,
): { copy: ChainLink; root: ChainLink }[] {
  const out: { copy: ChainLink; root: ChainLink }[] = [];
  for (const f of files.values()) {
    if (f.mediaSourceId === null || f.hidden || !familyVisibleTarget(f.purpose)) continue;
    if (f.purpose === STAFF_PHOTO_PURPOSE) continue;
    const chain = chainOf(f.id, files, maxDepth);
    const root = chain?.[chain.length - 1];
    if (!root || root.purpose !== STAFF_PHOTO_PURPOSE) continue;
    out.push({ copy: f, root });
  }
  return out;
}
