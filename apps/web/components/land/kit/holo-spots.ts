/**
 * Where a captured scene's flat cards stand (owner round 4): the places `./holo-shot` puts the app's
 * holo cards. Data only, so the tests read it without the card's client shell.
 *
 * Each spot copies a flat card's place from the captured markup
 * (`lib/marketing/live-shots/generated/<name>.ts`): its start and top offset in board px and the
 * wrapper's transform (origin at the start corner). A wrapper rotated about its centre and scaled
 * inside is written as that one transform: `translate(130px, 190px) rotate(…) translate(-130px,
 * -190px) scale(…)` is a rotation about the centre of the 260 × 380 card box. `layer` says whether the
 * cards paint under the screen (the scene's chips and certificate stand on the cards, as on the board)
 * or over it (the cards stand on Card Studio's panel). Re-read the spots when a shot is re-grabbed.
 */

/** The board's flat card box (`.mc-hcw`, 260 × 380): a holo card fills the same box. */
export const FLAT: Readonly<{ width: number; height: number }> = { width: 260, height: 380 };

/** A rotation about the centre of the flat card box, then a scale from its start corner. */
const turned = (deg: number, scale: number) =>
  `translate(${FLAT.width / 2}px, ${FLAT.height / 2}px) rotate(${deg}deg) translate(${-FLAT.width / 2}px, ${-FLAT.height / 2}px) scale(${scale})`;

/** One flat card's place: the content card it shows (index), its offset and its transform. */
export type HoloSpot = { card: number; x: number; y: number; transform: string };

/** A scene's spots, in paint order, and the layer they paint on. */
export type HoloScene = { layer: "under" | "over"; spots: readonly HoloSpot[] };

export const HOLO_SPOTS: Readonly<Record<string, HoloScene>> = {
  // the swimming card behind, Layla's card in front of it; the chips and the certificate on top
  "tours-run/coach-hero": {
    layer: "under",
    spots: [
      { card: 1, x: 690, y: 60, transform: "scale(1.2) rotate(5deg)" },
      { card: 0, x: 430, y: 30, transform: "scale(1.2) rotate(-5deg)" },
    ],
  },
  "tours-run/coach-hero-phone": {
    layer: "under",
    spots: [
      { card: 1, x: 96, y: 46, transform: "scale(0.95) rotate(8deg)" },
      { card: 0, x: 10, y: 30, transform: "scale(0.95) rotate(-5deg)" },
    ],
  },
  // Card Studio (880 px wide, scaled 0.78 at 40, 56): Layla's card centred in its middle column, at
  // 20 + 250 + 20 + (350 - 260) / 2 = 335 and 20 + 6 = 26 in the panel; the lane and belt cards in
  // front of the panel
  "tours-run/coach-card": {
    layer: "over",
    spots: [
      { card: 0, x: 40 + 335 * 0.78, y: 56 + 26 * 0.78, transform: "scale(0.78)" },
      { card: 1, x: 170, y: 360, transform: turned(-5, 0.8) },
      { card: 2, x: 396, y: 392, transform: turned(-5, 0.8) },
    ],
  },
  // the same panel scaled 0.42 at 18, 28
  "tours-run/coach-card-phone": {
    layer: "over",
    spots: [
      { card: 0, x: 18 + 335 * 0.42, y: 28 + 26 * 0.42, transform: "scale(0.42)" },
      { card: 1, x: 34, y: 250, transform: turned(-5, 0.62) },
      { card: 2, x: 206, y: 290, transform: turned(-5, 0.62) },
    ],
  },
};

/**
 * The spots of a scene that has them and that `cards` content cards fill, or nothing (a scene the
 * content gives fewer cards than it has spots stays as captured).
 */
export function holoSceneFor(name: string, cards: number): HoloScene | undefined {
  const scene = Object.hasOwn(HOLO_SPOTS, name) ? HOLO_SPOTS[name] : undefined;
  return scene && scene.spots.every((s) => s.card < cards) ? scene : undefined;
}
