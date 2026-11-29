/*
 * The family access-log line for an owner's or admin's view of a team's match video (the owner's
 * ruling of 18 Nov: "owner and admins, each view logged", shown in the family's access log like a
 * medical read). The pure part; no Encore, no I/O. One line per consented child of the match, for a
 * viewer who is not that child's guardian or the child; the same viewer and child within ten
 * minutes is one line (the video page makes many reads). Ids in, a count out.
 */

/** At most this many children per call (a squad). */
export const VIDEO_ACCESS_MAX = 200;

/** The access-log resource word for these lines. */
export const VIDEO_ACCESS_RESOURCE = "video_match";

/** The access-log line (the `reason` column). English: the access log is stored in English. */
export function videoAccessLine(member: string): string {
  const who = member.replace(/\s+/g, " ").trim().slice(0, 80) || "a member";
  return `${who} (owner or admin) opened the team's match video`;
}
