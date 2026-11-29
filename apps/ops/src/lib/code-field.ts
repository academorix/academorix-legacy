/*
 * The rules of the shared Ops code field (owner, 15 Nov night: "every code moves"). Pure, so they can
 * be tested without a browser; `components/code-field.tsx` turns them into motion.
 */

/** Digits arrive this far apart (ms): the owner's number. The wave and the shake use the same beat. */
export const CODE_BEAT_MS = 90;
/** One cell's own movement (ms): the console's 150 ms micro-interaction duration. */
export const CODE_CELL_MS = 150;

export type CodeStatus = "idle" | "verifying" | "valid" | "invalid";

/** Keep Latin digits only (Arabic-Indic and Persian digits are folded to Latin), cut to `length`. */
export function normaliseCode(input: string, length: number): string {
  const latin = input
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return latin.replace(/\D/g, "").slice(0, Math.max(0, length));
}

/**
 * Which cells should arrive in a staggered way after the value changed. Typing one digit is
 * already animated by the cell itself; a paste or an autofill adds several at once, and those
 * arrive one after another. Returns the cell indexes with their delay (ms).
 */
export function arrivals(prev: string, next: string): { index: number; delay: number }[] {
  if (next.length - prev.length < 2) return [];
  const out: { index: number; delay: number }[] = [];
  for (let i = prev.length; i < next.length; i += 1)
    out.push({ index: i, delay: (i - prev.length) * CODE_BEAT_MS });
  return out;
}

/** Delay (ms) of cell `index` in the success wave and in the shown-code arrival. */
export const waveDelay = (index: number): number => index * CODE_BEAT_MS;

/** The shake: four sideways steps one beat apart, back to rest (px; logical direction is not needed, it is symmetric). */
export const SHAKE_STEPS_PX = [0, -6, 6, -4, 4, 0] as const;

/** A status change that plays the success wave / the shake, exactly once per change. */
export function effectFor(prev: CodeStatus, next: CodeStatus): "wave" | "shake" | null {
  if (prev === next) return null;
  if (next === "valid") return "wave";
  if (next === "invalid") return "shake";
  return null;
}
