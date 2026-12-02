/*
 * The phone rules every overlay shares (R1-15): the width below which the frame is the phone frame, the
 * sheet's rest points, and how a stack of layers folds on a phone. Moved out of the console's drawer model
 * so the confirm dialog and the phone sheet (shared parts) read them; the drawer model re-exports them.
 */

/** Below this width the shell is the phone shell: bottom bar, every overlay a sheet. */
export const PHONE_QUERY = "(max-width: 639px)";

/** The three rest points of a phone sheet, as fractions of the viewport: peek, half, full. */
export const PHONE_PEEK = 0.35;
export const PHONE_HALF = 0.6;
export const PHONE_FULL = 1;
export const PHONE_REST_POINTS: readonly number[] = [PHONE_PEEK, PHONE_HALF, PHONE_FULL];

/** A form is always full height: one rest point. Everything else rests at peek, half or full. */
export function phoneRestPoints(hasForm: boolean): readonly number[] {
  return hasForm ? [PHONE_FULL] : PHONE_REST_POINTS;
}

/** Layers a phone shows at once; a third replaces the second and carries a Back button. */
export const PHONE_MAX_DEPTH = 2;

/** On a phone the layer at `depth` is the one that replaces the second (a Back button, full screen). */
export const replacesSecond = (depth: number): boolean => depth > PHONE_MAX_DEPTH;

/** The size a layer takes on a phone: forms and replacing layers are full, as before otherwise. */
export function phoneLayerSize<S extends string>(
  depth: number,
  hasForm: boolean,
  asked: S,
): S | "full" {
  return replacesSecond(depth) || hasForm ? "full" : asked;
}
