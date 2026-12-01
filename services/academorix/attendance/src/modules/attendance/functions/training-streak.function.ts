// Academorix file contract:
// Purpose: The athlete's own training streak (FA-12d, ACA-702). Pure: the caller loads the athlete's marks on confirmed registers, newest register first. - `present` and `late` extend the streak; - `absent` ends it; - `excused` neither extends nor ends it (an agreed absence never costs a streak); - a register without a mark for the athlete (not on the roster then) is not in the input. `current` is the traili
// Boundary: what training-streak.function declares and nothing the rest of the attendance module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
/*
 * The athlete's own training streak (FA-12d, ACA-702). Pure: the caller loads the athlete's marks
 * on confirmed registers, newest register first.
 *
 *   - `present` and `late` extend the streak;
 *   - `absent` ends it;
 *   - `excused` neither extends nor ends it (an agreed absence never costs a streak);
 *   - a register without a mark for the athlete (not on the roster then) is not in the input.
 *
 * `current` is the trailing run up to the newest register; `best` the longest run in the window.
 */

export interface TrainingStreak {
  /** Sessions attended in a row, up to the latest confirmed register. */
  current: number;
  /** The longest run in the registers read (at least `current`). */
  best: number;
}

export function trainingStreak(newestFirst: readonly string[]): TrainingStreak {
  let current = 0;
  let run = 0;
  let best = 0;
  let open = true;
  for (const status of newestFirst) {
    if (status === "excused") continue;
    if (status === "present" || status === "late") {
      run++;
      if (open) current = run;
      if (run > best) best = run;
      continue;
    }
    // absent (or any unknown word): the run ends here.
    open = false;
    run = 0;
  }
  return { current, best };
}
