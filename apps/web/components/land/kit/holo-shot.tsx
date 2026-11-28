/**
 * Holo cards in a captured scene (owner round 4, round-2 defect 5): the coaching hero and the Night
 * player-card band keep the scene the board drew (the belt ladder, the certificate and the "Card
 * approved by" chip; Card Studio and "Who sees what") and only its flat cards become the app's holo
 * cards. The live screen hides its flat cards (`ld-holo-host`, styles/land/player-card.css) and each
 * holo card stands where one stood (`./holo-spots`), in the screen's own board coordinates, scaled
 * with the screen (`LiveShot` layers): the cards grow and shrink with the column the scene stands in,
 * so they stay inside the panel at every width.
 */
import type { CSSProperties, ReactNode } from "react";

import type { PlayerCardData, PlayerCardLabels } from "@/lib/marketing/content";

import { HOLO_BOX, HoloPlayerCard, type HoloTheme } from "./holo-player-card";
import { FLAT, holoSceneFor } from "./holo-spots";

/** Inline custom properties, typed without a cast (the Vars pattern of `./motion`). */
type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;
const vars = (v: Vars): CSSProperties => v;

/** The holo cards a scene shows in place of its flat cards. */
export type ShotHolo = {
  cards: readonly PlayerCardData[];
  labels: PlayerCardLabels;
  /** The theme the cards stand on (a band's, or the visitor's own). */
  theme: HoloTheme;
  /** Load the pictures at once (a scene in the first view). */
  eager?: boolean;
  /** A class on the layer (the hero's card entrance, `ld-hero-cards`). */
  className?: string;
};

/** What `LiveShot` draws with a screen: parts under or over it, and a class on its root. */
export type ShotLayers = {
  under?: ReactNode;
  over?: ReactNode;
  className?: string;
  hostClass: string;
};

/**
 * The layers that put a scene's holo cards in place of its flat cards, or nothing when the shot has
 * no spots or the content gives fewer cards than it has spots (the scene then stays as captured).
 */
export function holoLayers(name: string, holo: ShotHolo): ShotLayers | undefined {
  const scene = holoSceneFor(name, holo.cards.length);
  if (!scene) return undefined;
  const cards = scene.spots.map((s) => (
    <div
      key={holo.cards[s.card].key}
      className="ld-holo-spot"
      style={vars({
        "--x": `${s.x}px`,
        "--y": `${s.y}px`,
        "--t": s.transform,
        "--k": FLAT.width / HOLO_BOX.width,
        inlineSize: FLAT.width,
        blockSize: FLAT.height,
      })}
    >
      <HoloPlayerCard
        card={holo.cards[s.card]}
        eager={holo.eager}
        labels={holo.labels}
        theme={holo.theme}
      />
    </div>
  ));
  return {
    under: scene.layer === "under" ? cards : undefined,
    over: scene.layer === "over" ? cards : undefined,
    className: holo.className,
    hostClass: "ld-holo-host",
  };
}
