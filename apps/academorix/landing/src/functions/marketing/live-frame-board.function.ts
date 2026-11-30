/**
 * The pure rules of the interactive boards and add-forms inside the captured product screens
 * (src/components/land/kit/live-frame-client.ts uses them; scripts/__tests__/live-frame.test.mjs pins them).
 */

/** An "Add" button of a captured screen: its label starts with Add / New / Create / Invite (or the Arabic). */
const ADD = /^(?:\+\s*)?(?:add|new|create|invite|إضافة|أضف|جديد|جديدة|إنشاء|دعوة)(?:\s|$)/i;

export const isAddLabel = (label: string): boolean => ADD.test(label.replace(/\s+/g, " ").trim());

export interface CardPos {
  /** The column, left to right as drawn. */
  col: number;
  /** The place inside the column. */
  at: number;
}

/**
 * Where a lifted card goes for a key: left/right move to the neighbouring column (the arrow that points to the
 * start side in a right-to-left screen is swapped), up/down move inside the column. The place is kept as far as
 * the new column allows. `sizes` is how many cards each column holds with the lifted card taken out.
 */
export function nextCardPos(
  pos: CardPos,
  key: string,
  sizes: readonly number[],
  rtl: boolean,
): CardPos {
  const last = sizes.length - 1;
  const clamp = (col: number, at: number): CardPos => ({
    col,
    at: Math.max(0, Math.min(at, sizes[col] ?? 0)),
  });
  const toStart = rtl ? "ArrowRight" : "ArrowLeft";
  const toEnd = rtl ? "ArrowLeft" : "ArrowRight";
  if (key === toStart) return clamp(Math.max(0, pos.col - 1), pos.at);
  if (key === toEnd) return clamp(Math.min(last, pos.col + 1), pos.at);
  if (key === "ArrowUp") return clamp(pos.col, pos.at - 1);
  if (key === "ArrowDown") return clamp(pos.col, pos.at + 1);
  return pos;
}

/** The index at which a card dropped at height `y` goes among the cards of a column (their vertical middles). */
export function dropIndex(middles: readonly number[], y: number): number {
  let at = 0;
  for (const m of middles) if (y > m) at += 1;
  return at;
}
