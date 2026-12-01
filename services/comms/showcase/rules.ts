import {
  isShowcaseDestination,
  showcaseOutputExpired,
  isShowcaseFormat,
  isShowcaseVideoFormat,
  showcaseAthleteRefusals,
  type ShowcaseAthleteFacts,
  type ShowcaseDestination,
  type ShowcaseTakedownReason,
} from "@academorix/domain";

/*
 * Showcase's service-side rules that need no I/O, kept apart so they run under a plain unit test:
 * whether an output may be shown now, why a sweep takes an output down, and whether a chosen
 * community audience fits every picture's own. Callers pass what they read (the library's listed
 * file ids, the roster's facts, the posts that still stand).
 *
 * A take-down is final, so the sweep never acts on an answer it didn't get: every list another
 * service answers up to a cap is asked in chunks under that cap (`inChunks`), and an athlete a
 * capped roster leaves out is unknown, never "archived".
 */

/** The most ids one call to files or community answers for (`libraryMediaShown`, posts standing). */
export const SHOWCASE_ASK_MAX = 500;

/**
 * Ask for every id, in chunks of at most `size`, and merge the answers. A chunk that fails fails
 * the whole ask (the caller turns that into "no answer"); nothing past a cap is ever read as gone.
 */
export async function inChunks<R>(
  ids: readonly string[],
  ask: (chunk: string[]) => Promise<readonly R[]>,
  size = SHOWCASE_ASK_MAX,
): Promise<R[]> {
  const unique = [...new Set(ids)];
  const out: R[] = [];
  for (let i = 0; i < unique.length; i += size) out.push(...(await ask(unique.slice(i, i + size))));
  return out;
}

// --- the staff photo notice line (ACA-683, freeze promotion #8b) --------------------------------

/**
 * The listing for a moment whose result reaches families (adding a picture, queueing, the worker's
 * start, publishing): a staff photo the library lists but whose staff member has not acknowledged
 * the notice line yet counts as not listed, so every check that needs "listed" refuses it, an
 * output made before the acknowledgement included. The waiting ids stay named so the refusal can
 * say why. An unreadable listing stays unreadable (the checks fail closed on it).
 */
export function withoutNoticePending<I>(l: {
  listed: ReadonlyMap<string, I> | null;
  noticePending: ReadonlySet<string>;
}): { listed: Map<string, I> | null; noticePending: Set<string> } {
  const noticePending = new Set(l.noticePending);
  if (!l.listed) return { listed: null, noticePending };
  return {
    listed: new Map([...l.listed].filter(([id]) => !noticePending.has(id))),
    noticePending,
  };
}

/**
 * Whether any of these pictures is a staff photo waiting for its staff member's notice
 * acknowledgement: adding, queueing and publishing then refuse with
 * `showcase_staff_photo_notice_pending` (no picture id in the words).
 */
export const noticeBlocks = (
  fileIds: readonly string[],
  noticePending: ReadonlySet<string>,
): boolean => fileIds.some((id) => noticePending.has(id));

/** What a rule reads of an output. */
export interface OutputFacts {
  state: string;
  format: string;
  destination: string | null | undefined;
  fileId: string | null | undefined;
  communityPostId: string | null | undefined;
}

/** What an output carries (`showcase_output_sources`). */
export interface Carried {
  kind: string;
  refId: string;
}

/** The roster as a rule reads it: was it answered, and each athlete's facts. */
export interface RosterFacts {
  ok: boolean;
  facts: ReadonlyMap<string, ShowcaseAthleteFacts>;
  /**
   * The list people answered stopped at its cap: an athlete missing from it is not known to be
   * gone (archived, erased), so the sweep takes nothing down for them on this answer.
   */
  capped?: boolean;
}

const isVideo = (format: string) => isShowcaseFormat(format) && isShowcaseVideoFormat(format);

/**
 * May this output be shown now (requirement 3.3)? Every picture still listed by the library and
 * every athlete's consent standing for its format and destination. Unknown is no.
 */
export function outputShowable(
  o: OutputFacts,
  carried: readonly Carried[],
  listed: ReadonlySet<string> | null,
  roster: RosterFacts,
  destination?: ShowcaseDestination,
): boolean {
  if (o.state === "taken_down" || !o.fileId || listed === null) return false;
  const dest: ShowcaseDestination =
    destination ??
    (o.destination && isShowcaseDestination(o.destination) ? o.destination : "community");
  const video = isVideo(o.format);
  for (const c of carried) {
    if (c.kind === "file" && !listed.has(c.refId)) return false;
    if (
      c.kind === "athlete" &&
      showcaseAthleteRefusals(roster.facts.get(c.refId), { video, destination: dest }).length > 0
    )
      return false;
  }
  return true;
}

/**
 * Why the sweep takes this output down, or null (requirement 6). The sweep only calls it with the
 * library's answer in hand; an unanswered roster skips the athlete part (a take-down is final).
 */
export function takedownReason(
  o: OutputFacts,
  carried: readonly Carried[],
  listed: ReadonlySet<string>,
  roster: RosterFacts,
  standing: ReadonlySet<string> | null,
): ShowcaseTakedownReason | null {
  if (carried.some((c) => c.kind === "file" && !listed.has(c.refId))) return "source_taken_down";
  if (roster.ok) {
    const video = isVideo(o.format);
    const destination = o.destination === "website" ? "website" : "community";
    for (const c of carried) {
      if (c.kind !== "athlete") continue;
      const f = roster.facts.get(c.refId);
      if (!f && roster.capped) continue;
      if (!f || f.status !== "active") return "athlete_archived";
      if (showcaseAthleteRefusals(f, { video, destination }).length > 0) return "consent_withdrawn";
    }
  }
  if (o.state === "published" && o.communityPostId && standing && !standing.has(o.communityPostId))
    return "post_removed";
  return null;
}

/**
 * Is this queued or rendering job to be taken down (requirement 6.2)? A picture the library no
 * longer lists, or an athlete whose consent is gone. With no roster answer, or an athlete a capped
 * roster leaves out, the athlete part takes nothing down (a take-down is final).
 */
export function jobTakenDown(
  job: { format: string; fileIds: readonly string[]; athleteIds: readonly string[] },
  listed: ReadonlySet<string>,
  roster: RosterFacts,
): boolean {
  if (!job.fileIds.every((id) => listed.has(id))) return true;
  if (!roster.ok) return false;
  const video = isVideo(job.format);
  return job.athleteIds.some((a) => {
    const f = roster.facts.get(a);
    if (!f && roster.capped) return false;
    return showcaseAthleteRefusals(f, { video, destination: "community" }).length > 0;
  });
}

/**
 * The review hold a taken-down output needs now (requirement 6.6, spec 055 CD-19): held while the
 * community post made from it is under an open report, a child-safety hold or an escalation to the
 * safeguarding lead; released when that closes. `null` when nothing changes.
 */
export function reviewHoldChange(held: boolean, underReview: boolean): "hold" | "release" | null {
  if (underReview && !held) return "hold";
  if (!underReview && held) return "release";
  return null;
}

/**
 * Should a published output be hidden from families now for a staff photo notice (ACA-683
 * promotion #8c, ACA-2964)? Hidden while any picture it carries is a staff photo whose staff member
 * has not acknowledged the notice line (or a copy held for one): `pending` is the library's
 * `noticePending` for the carried pictures. Hide, never delete; it comes back by itself once
 * nothing it carries waits.
 *
 * `null` = no change this run: an output that isn't published (an unpublished render reaches no
 * family; a take-down is final and already hides everything), the flag unreadable, or the library
 * not answering. Flag off: never hidden (so every hidden output is restored).
 */
export function noticeHideWanted(
  o: { state: string },
  carriedFileIds: readonly string[],
  pending: ReadonlySet<string> | null,
  flagOn: boolean | null,
): boolean | null {
  if (o.state !== "published") return null;
  if (flagOn === null) return null;
  if (!flagOn) return false;
  if (pending === null) return null;
  return carriedFileIds.some((id) => pending.has(id));
}

/** The change a published output needs: hide it, restore it, or nothing (also on no answer). */
export function noticeHideChange(
  hidden: boolean,
  wanted: boolean | null,
): "hide" | "restore" | null {
  if (wanted === null) return null;
  if (wanted && !hidden) return "hide";
  if (!wanted && hidden) return "restore";
  return null;
}

/**
 * Is a taken-down output's row due for deletion (requirement 9.1)? Never while it is held for a
 * review; once the review closes, 30 days from the close (closing starts the window, CD-19),
 * otherwise 30 days from the take-down.
 */
export function takenDownExpired(
  o: {
    takenDownAt: Date | null | undefined;
    reviewHeldAt: Date | null | undefined;
    reviewClosedAt: Date | null | undefined;
  },
  now: Date,
): boolean {
  if (o.reviewHeldAt) return false;
  const from = o.reviewClosedAt ?? o.takenDownAt;
  return from !== null && from !== undefined && showcaseOutputExpired(from, now);
}

/**
 * The chosen audience lies at or below every picture's own (requirement 3.4). `null` means the
 * picture has no narrower audience (an approved staff photo).
 */
export function audienceFits(
  scopePath: string,
  audiences: ReadonlyMap<string, string | null>,
): boolean {
  for (const base of audiences.values()) {
    if (base === null) continue;
    if (!(scopePath === base || scopePath.startsWith(`${base}.`))) return false;
  }
  return true;
}
