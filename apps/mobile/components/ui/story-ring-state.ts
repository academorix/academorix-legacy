/*
 * The geometry of a story ring (kit: `mk-sr`, a 76 ring around a 64 face; ui.md 5g.2 faces: 64 in a
 * header or a story). Pure, so it is tested without React Native. The ring and the gap always add
 * up to 6, so every state is 76 wide and a tray of mixed states stays on one line. Each state also
 * differs by more than colour: unseen is thick, seen is thin, live carries a tag, own is dashed
 * with a plus.
 */
export type StoryRingState = "unseen" | "seen" | "live" | "own";

export const STORY_FACE = 64;
/** Ring plus gap on each side of the face. */
export const STORY_RING_SPACE = 6;
export const STORY_OUTER = STORY_FACE + 2 * STORY_RING_SPACE;

export interface StoryRingSpec {
  ringWidth: number;
  gap: number;
  dashed: boolean;
  /** The kind of mark beside the ring: a LIVE tag under it, or a plus badge on it. */
  mark: "live" | "add" | null;
}

export function ringSpec(state: StoryRingState): StoryRingSpec {
  switch (state) {
    case "unseen":
      return { ringWidth: 3, gap: 3, dashed: false, mark: null };
    case "seen":
      return { ringWidth: 1.5, gap: 4.5, dashed: false, mark: null };
    case "live":
      return { ringWidth: 3, gap: 3, dashed: false, mark: "live" };
    case "own":
      return { ringWidth: 2, gap: 4, dashed: true, mark: "add" };
  }
}
