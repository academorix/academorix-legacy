/*
 * The presenter lock for auto-played stories (spec 053 Requirement 5.9, decision O4): at most
 * one auto story per foreground session and never within 2 minutes of the previous one. A
 * story the gate refuses stays Due. Pure and clock-injected, so it is unit-tested in node.
 * A foreground session ends after 30 minutes in the background.
 */
export const STORY_GAP_MS = 2 * 60_000;
export const SESSION_BREAK_MS = 30 * 60_000;

export function createStoryGate() {
  let shown = false;
  let last = 0;
  let backgroundedAt: number | null = null;
  return {
    canPlay: (now: number) => !shown && (last === 0 || now - last >= STORY_GAP_MS),
    markPlayed(now: number) {
      shown = true;
      last = now;
    },
    background(now: number) {
      backgroundedAt = now;
    },
    foreground(now: number) {
      if (backgroundedAt !== null && now - backgroundedAt >= SESSION_BREAK_MS) shown = false;
      backgroundedAt = null;
    },
    /** A different person signed in: nothing has been shown to them yet. */
    reset() {
      shown = false;
      last = 0;
      backgroundedAt = null;
    },
  };
}

export const storyGate = createStoryGate();
