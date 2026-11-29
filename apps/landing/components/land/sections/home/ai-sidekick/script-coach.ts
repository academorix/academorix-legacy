/**
 * The coach demo's script as frames (ACA-2386), pure so it can be tested without a browser.
 *
 * The prototype's script, beat for beat: a short lead, the question typed into the composer (30 ms a
 * character), sent, the four steps (each 640 ms working, then ticked), the answer streamed a word
 * every 44 ms, the attendance block, the drill, then the "Needs your yes" card. Each frame is what
 * the panel shows; `holds[i]` is how long frame `i` stays before the next. The demo only moves from
 * one frame to the next while it may play, so a pause holds the frame on screen.
 */

export interface CoachFrame {
  /** Characters of the question typed into the composer. */
  typed: number;
  composer: "idle" | "typing" | "sent";
  /** The question has landed in the conversation. */
  asked: boolean;
  /** Step rows shown, and how many of them are ticked. */
  steps: number;
  ticked: number;
  /** The AI mark streaks while steps are working. */
  thinking: boolean;
  /** Words of the answer shown; `streaming` while more are coming. */
  words: number;
  streaming: boolean;
  /** Result blocks shown: 1 the attendance block, 2 the drill too. */
  blocks: number;
  /** The "Needs your yes" card is shown. */
  action: boolean;
  /** The U12 session is lit in the console once the focus step is ticked. */
  lit: boolean;
}

export interface CoachTimeline {
  frames: CoachFrame[];
  holds: number[];
}

/** The prototype's timing (ms). */
export const COACH_TIMING = {
  lead: 380,
  char: 30,
  typedRest: 220,
  sent: 140,
  asked: 280,
  stepWork: 640,
  stepRest: 150,
  word: 44,
  sayRest: 220,
  stagger: 45,
  blockRest: 220,
  minBlock: 260,
  action: 300,
} as const;

const START: CoachFrame = {
  typed: 0,
  composer: "idle",
  asked: false,
  steps: 0,
  ticked: 0,
  thinking: false,
  words: 0,
  streaming: false,
  blocks: 0,
  action: false,
  lit: false,
};

/**
 * Frames for a question of `askChars` characters, `stepCount` steps, an answer of `sayWords` words
 * and result blocks with `blockRows` staggered rows each (the attendance block, then the drill).
 */
export function coachTimeline(
  askChars: number,
  stepCount: number,
  sayWords: number,
  blockRows: readonly number[],
): CoachTimeline {
  const T = COACH_TIMING;
  const frames: CoachFrame[] = [];
  const holds: number[] = [];
  let cur = START;
  const push = (next: Partial<CoachFrame>, hold: number) => {
    cur = { ...cur, ...next };
    frames.push(cur);
    holds.push(hold);
  };

  push({}, T.lead);
  for (let i = 1; i <= askChars; i++) {
    push({ composer: "typing", typed: i }, i === askChars ? T.typedRest : T.char);
  }
  push({ composer: "sent" }, T.sent);
  push({ composer: "idle", typed: 0, asked: true }, T.asked);
  for (let s = 1; s <= stepCount; s++) {
    push({ steps: s, thinking: true }, T.stepWork);
    push({ ticked: s, lit: cur.lit || s === stepCount }, T.stepRest);
  }
  for (let w = 1; w <= sayWords; w++) {
    push(
      { thinking: false, words: w, streaming: w < sayWords },
      w === sayWords ? T.sayRest : T.word,
    );
  }
  blockRows.forEach((rows, i) => {
    push({ blocks: i + 1 }, Math.max(T.minBlock, rows * T.stagger + T.blockRest));
  });
  push({ action: true }, T.action);
  return { frames, holds };
}

/** The whole script played through: what reduced motion and "Skip to the answer" show. */
export function finalFrame(timeline: CoachTimeline): number {
  return timeline.frames.length - 1;
}
