/** The card's face, in px: the front (HoloCard) and the back (card-back.tsx) share one box. */
export const CARD_W = 260;
export const CARD_H = 380;
/** Room around the face for the holo tilt (HoloCard's own `--holo-card-bleed`). */
export const CARD_BLEED = 16;
export const CARD_RADIUS = 12;
/** The full box a face occupies, bleed included. */
export const CARD_BOX_W = CARD_W + CARD_BLEED * 2;
export const CARD_BOX_H = CARD_H + CARD_BLEED * 2;
