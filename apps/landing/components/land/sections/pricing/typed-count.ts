/** What the field holds while typing: a whole number in [min, max] on the step, else null (wait for commit). */
export function typedCount(text: string, min: number, max: number, step: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < min || n > max || (n - min) % step !== 0) return null;
  return n;
}
