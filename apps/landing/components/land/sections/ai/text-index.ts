/**
 * Which block of words each part of the journey owns (`scroll-journey.tsx`): the intro is 0, then
 * for every chapter its own block, then one block per step, counted in reading order. The same
 * numbering the keyframes use (`Key.text`), computed once instead of counted while rendering.
 */
export function textIndexes(stepCounts: readonly number[]): {
  chapter: number[];
  steps: number[][];
} {
  let next = 1;
  const chapter: number[] = [];
  const steps: number[][] = [];
  for (const count of stepCounts) {
    chapter.push(next++);
    const own: number[] = [];
    for (let s = 0; s < count; s++) own.push(next++);
    steps.push(own);
  }
  return { chapter, steps };
}
