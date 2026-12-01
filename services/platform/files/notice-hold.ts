/*
 * Staff photo notice holds, the pure part (ACA-683 promotion #8c: ACA-2964, ACA-2965; #8d d2). No
 * I/O, so it runs under a plain unit test; `notice-holds.ts` reads what these rules need and writes
 * what they decide.
 *
 * A family-visible copy of a staff photo is shown only while its SOURCE photo (the staff photo its
 * copy chain starts at, tracked per source photo id: `staff_photo_source_id`) is cleared for
 * families right now: still the staff record's current approved photo, its staff member still
 * here, and the photo notice line acknowledged (tenancy's `staffPhotosShown` with `forFamilies`;
 * `staff.photo.requireAcknowledgement` on, the default; unknown counts as not acknowledged).
 * Otherwise (`sourceHoldReason`):
 *
 *   - `notice_pending`: the staff member has not acknowledged the notice (#8c);
 *   - `not_current`: the photo is no longer the current approved one (replaced, rejected) or its
 *     staff member left (#8d d2);
 *   - `source_gone`: the source photo's file is gone (withdrawn, removed, purged) (#8d d2).
 *
 * Then:
 *
 *   - the media library refuses to copy it (or any copy made from it, or anything held) into a
 *     slot families see (`copyRefusedForNotice`);
 *   - a family-visible copy already made from it is HELD (`notice_held_at`): signed for nobody,
 *     never deleted, and released by itself on the sweep once the reason clears (the
 *     acknowledgement, a return within the leaver window), never otherwise: a photo that is gone
 *     never comes back, so its copies stay held (`holdWanted` + `noticeHoldChange`). A Showcase
 *     output's community copies are held the same way, on Showcase's word (its sweep knows which
 *     pictures an output carries).
 *
 * All of it is behind the flag `staffPhoto.hideUnacknowledgedPublished` (off everywhere until the
 * adversarial verify passes), read per academy (#8d d4b: OFF at the global or the academy level
 * is off). Off: nothing is refused and every hold is released (the
 * flag is the kill switch), and no copy's source photo id is written (#8d d4, option (b):
 * `sourcesToRecord`; the media library's copy stores none either). An unreadable flag counts as
 * on for a refusal (fail safe) and as "no answer" for the sweep, which then changes nothing (a
 * hold is never dropped, nor placed, on an answer it didn't get).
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
  /**
   * The staff photo this copy carries, recorded per source photo id (`staff_photo_source_id`, #8d
   * d2): kept when a link of the chain is later deleted (a withdrawn or replaced photo). Null for an
   * original, for a copy of something else, and for a copy not recorded yet.
   */
  staffPhotoSourceId?: string | null;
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
 * the original is a staff photo that is not cleared for families (`rootPending`: its notice
 * pending, not the current approved photo, its staff member left; null = unknown).
 */
export function copyRefusedForNotice(input: {
  /** The flag: null = unreadable (counts as on). */
  flagOn: boolean | null;
  /** The slot purpose the copy is made for. */
  target: string;
  /** The source's chain (`chainOf`), null when unknown. */
  chain: readonly ChainLink[] | null;
  /**
   * Whether the original (a staff photo) is NOT cleared for families now (its notice pending, not
   * its staff record's current approved photo, its staff member left); null = unknown.
   */
  rootPending: boolean | null;
}): boolean {
  if (!familyVisibleTarget(input.target)) return false;
  if (input.flagOn === false) return false;
  const chain = input.chain;
  if (!chain || chain.length === 0) return true;
  if (chain.some((l) => l.held)) return true;
  // A copy that recorded a staff photo source carries one, whatever its chain says now.
  if (chain.some((l) => l.staffPhotoSourceId)) return input.rootPending !== false;
  const root = chain[chain.length - 1]!;
  if (root.purpose !== STAFF_PHOTO_PURPOSE) return false;
  return input.rootPending !== false;
}

/**
 * Should a family-visible copy be held now? `notCleared`: its source staff photo is not cleared for
 * families (`sourceHoldReason` answered a reason); `null` = no answer (the flag or the photo's
 * state could not be read): the sweep changes nothing on it. Flag off: never held.
 */
export function holdWanted(flagOn: boolean | null, notCleared: boolean | null): boolean | null {
  if (flagOn === null) return null;
  if (!flagOn) return false;
  return notCleared;
}

/** Why a copy of a staff photo is held (a value-free word, the audit's `reason`). */
export type SourceHoldReason = "notice_pending" | "not_current" | "source_gone";

/**
 * A source staff photo as the sweep read it. `gone`: no file row any more (or it is being deleted),
 * so it can never be the approved photo again. `shown`: tenancy says it is the staff record's
 * current approved photo and its staff member is still here. `noticePending`: tenancy says the
 * staff member has not acknowledged the notice line (or that is unknown).
 */
export interface SourcePhotoState {
  gone: boolean;
  shown: boolean;
  noticePending: boolean;
}

/**
 * Why copies of this source photo must be held now, or `false` when it is cleared for families.
 * `undefined` = no answer (the state could not be read): nothing changes.
 */
export function sourceHoldReason(
  state: SourcePhotoState | undefined,
): SourceHoldReason | false | undefined {
  if (!state) return undefined;
  if (state.gone) return "source_gone";
  if (!state.shown) return "not_current";
  if (state.noticePending) return "notice_pending";
  return false;
}

/** The change a copy needs: hold it, restore it, or nothing (also on no answer). */
export function noticeHoldChange(held: boolean, wanted: boolean | null): "hold" | "restore" | null {
  if (wanted === null) return null;
  if (wanted && !held) return "hold";
  if (!wanted && held) return "restore";
  return null;
}

/**
 * The copies a staff photo notice sweep decides about, each with its SOURCE staff photo id: every
 * family-visible copy, not taken down, that carries a staff photo. The source is, in order: the
 * one recorded on the copy (`staffPhotoSourceId`, which survives a deleted link), the original its
 * chain starts at when that is a staff photo, or the staff photo whose stored bytes the copy's
 * bytes are (`bySha`, from the staff photo hash store: a copy whose chain broke before it was
 * recorded). `record` is true when the copy has no source recorded yet (the sweep writes it).
 * Copies rooted elsewhere (a Showcase output, a community photo, a goal photo) are left alone:
 * Showcase decides for its own outputs' copies.
 */
export function staffPhotoCopies(
  files: ReadonlyMap<string, ChainLink & { hidden: boolean }>,
  maxDepth: number,
  bySha: ReadonlyMap<string, string> = new Map(),
): { copy: ChainLink; sourceId: string; record: boolean }[] {
  const out: { copy: ChainLink; sourceId: string; record: boolean }[] = [];
  for (const f of files.values()) {
    if (f.mediaSourceId === null || f.hidden || !familyVisibleTarget(f.purpose)) continue;
    if (f.purpose === STAFF_PHOTO_PURPOSE) continue;
    if (f.staffPhotoSourceId) {
      out.push({ copy: f, sourceId: f.staffPhotoSourceId, record: false });
      continue;
    }
    const along = sourceAlong(f, files, maxDepth);
    const sourceId = along.sourceId ?? (along.known ? undefined : bySha.get(f.id));
    if (!sourceId) continue;
    out.push({ copy: f, sourceId, record: true });
  }
  return out;
}

/**
 * Walk a copy's chain toward its original for the staff photo it carries: the first link that
 * recorded a source, or the original when it is a staff photo. `known`: the walk reached the
 * original (or a recorded source), so "no staff photo" is a real answer; false when a link is
 * missing, loops or the chain is past `maxDepth` (the bytes are then the only witness).
 */
export function sourceAlong(
  start: ChainLink,
  files: ReadonlyMap<string, ChainLink>,
  maxDepth: number,
): { sourceId?: string; known: boolean } {
  const seen = new Set<string>();
  let cur: ChainLink | undefined = start;
  for (let depth = 0; cur && depth <= maxDepth + 1; depth++) {
    if (seen.has(cur.id)) return { known: false };
    seen.add(cur.id);
    if (cur.staffPhotoSourceId) return { sourceId: cur.staffPhotoSourceId, known: true };
    if (cur.mediaSourceId === null)
      return cur.purpose === STAFF_PHOTO_PURPOSE
        ? { sourceId: cur.id, known: true }
        : { known: true };
    cur = files.get(cur.mediaSourceId);
  }
  return { known: false };
}

/**
 * The copies whose source photo id the sweep writes now (`staff_photo_source_id`, #8d d2): those
 * with none recorded yet, and only with the flag ON (#8d d4, CTO ruling 0 + option (b), the rule
 * of `hashRecordingAllowed`): off or unreadable, none is written (the sweep still releases).
 */
export function sourcesToRecord<T extends { record: boolean }>(
  flagOn: boolean | null,
  found: readonly T[],
): T[] {
  return flagOn === true ? found.filter((c) => c.record) : [];
}

/**
 * The staff photo a new library copy carries (recorded on it at copy time, only with the flag on,
 * #8d d4; `media-library.ts` doesn't even walk the chain for it otherwise): the source itself
 * when it is a staff photo, else what the source recorded, else the staff photo its chain starts
 * at; null when it carries none.
 */
export function copySourceOf(chain: readonly ChainLink[] | null): string | null {
  if (!chain || chain.length === 0) return null;
  const recorded = chain.find((l) => l.staffPhotoSourceId)?.staffPhotoSourceId;
  if (recorded) return recorded;
  const root = chain[chain.length - 1]!;
  return root.purpose === STAFF_PHOTO_PURPOSE ? root.id : null;
}
