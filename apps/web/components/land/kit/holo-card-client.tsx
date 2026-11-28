"use client";

/**
 * The holo player card's shell on the website: HeroUI Pro `HoloCard`, the same component the
 * console's card preview draws, dressed by the brand's one holo dressing (`holoCardDress`,
 * `@academorix/brand/card-frames`: the tier's ground and edge, the sport's surface pattern as its
 * texture). It tilts and its light follows the pointer; only a tier that has the sheen gets the
 * glare (`sheen`, the domain's `tierHasSheen`). HoloCard stays flat and still on its own under
 * `prefers-reduced-motion` (styles/land/player-card.css holds it still too).
 *
 * A client part because the compound parts (`HoloCard.Rotator` …) cannot be reached from a server
 * component; the face (`children`) is drawn on the server.
 */
import type { HoloCardDress } from "@academorix/brand/card-frames";
import { HoloCard } from "@heroui-pro/react/holo-card";
import type { ReactNode } from "react";

export function HoloShell({
  dress,
  sheen,
  children,
}: {
  dress: HoloCardDress;
  sheen: boolean;
  children: ReactNode;
}) {
  return (
    // A card in a row of cards: the tilt is gentler, a touch scroll stays with the page, and the
    // card keeps its size in the row (the brand's variables size it).
    <HoloCard
      gradient={dress.gradient}
      maxTilt={10}
      patternSize={dress.patternSize}
      patternSrc={dress.patternSrc}
      shineOpacity={0.75}
      style={{ flex: "none", ...dress.vars }}
      tiltOnTouch={false}
    >
      <HoloCard.Rotator>
        <HoloCard.Frame>
          <HoloCard.Surface style={dress.edge}>
            <HoloCard.Pattern />
            <HoloCard.Inset />
            <HoloCard.Content>{children}</HoloCard.Content>
            {sheen ? <HoloCard.Shine /> : null}
          </HoloCard.Surface>
        </HoloCard.Frame>
      </HoloCard.Rotator>
    </HoloCard>
  );
}
