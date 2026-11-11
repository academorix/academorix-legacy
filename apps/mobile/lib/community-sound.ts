/*
 * Community UI sounds (spec 055). The app has no audio dependency and no licensed sound files
 * yet (`expo-audio` is not installed), so this is the single hook point and does nothing. When
 * the owner approves a dependency and the sound files, play them here, and only when:
 *  - the device is not silent,
 *  - the member's "Community sounds" preference is on (default on for adults, off for athletes
 *    under 18: `home.minor`).
 * Callers already call it on react, post sent and live start; nothing else changes.
 */
export type CommunitySound = "react" | "postSent" | "liveStart";

export function playCommunitySound(kind: CommunitySound): void {
  void kind;
}
