/**
 * Follow on a live board (CoachStudioLive "Following Sara Nasser · Stop following (Esc)") as plain
 * data: who can be followed, and what following them shows here. Type-only imports, so
 * `scripts/__tests__/studio-hub.test.mjs` runs it directly.
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PeerLike {
  key: string;
  name: string;
  view?: { step: number; viewport: Rect } | null;
}

/** A person can be followed once they have shared where they look. */
export function followable(p: PeerLike): boolean {
  return !!p.view;
}

export type FollowState =
  | { kind: "off" }
  /** The leader left the board: following stops and says so. */
  | { kind: "left"; name: string }
  | { kind: "following"; name: string; step: number; viewport: Rect | null };

/**
 * What following `key` shows: the leader's step (clamped to this board's steps) and view. A
 * leader who is gone (or never shared a view) ends it; `lastName` names them in the notice.
 */
export function followState(
  key: string | null,
  peers: readonly PeerLike[],
  steps: number,
  lastName: string | null,
): FollowState {
  if (!key) return { kind: "off" };
  const p = peers.find((x) => x.key === key);
  if (!p) return lastName ? { kind: "left", name: lastName } : { kind: "off" };
  const step = Math.min(Math.max(0, p.view?.step ?? 0), Math.max(0, steps));
  return { kind: "following", name: p.name, step, viewport: p.view?.viewport ?? null };
}

/** Whether two shared views differ enough to send again (0.1 m, or another step). */
export function sameView(
  a: { step: number; viewport: Rect } | null,
  b: { step: number; viewport: Rect } | null,
): boolean {
  if (!a || !b) return a === b;
  const near = (x: number, y: number) => Math.abs(x - y) < 0.05;
  return (
    a.step === b.step &&
    near(a.viewport.x, b.viewport.x) &&
    near(a.viewport.y, b.viewport.y) &&
    near(a.viewport.w, b.viewport.w) &&
    near(a.viewport.h, b.viewport.h)
  );
}
