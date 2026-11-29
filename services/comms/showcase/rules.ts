import {
  isShowcaseDestination,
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
 */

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
      if (!f || f.status !== "active") return "athlete_archived";
      if (showcaseAthleteRefusals(f, { video, destination }).length > 0) return "consent_withdrawn";
    }
  }
  if (o.state === "published" && o.communityPostId && standing && !standing.has(o.communityPostId))
    return "post_removed";
  return null;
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
