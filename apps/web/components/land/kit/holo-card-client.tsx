"use client";

/**
 * The holo player card's shell on the website: HeroUI Pro `HoloCard`, the same component the
 * console's card preview draws, dressed by the brand's one holo dressing (`holoCardDress`,
 * `@academorix/brand/card-frames`: the tier's ground and edge, the sport's surface pattern as its
 * texture). It tilts and its light follows the pointer; only a tier that has the sheen gets the
 * glare (`sheen`, the domain's `tierHasSheen`). HoloCard stays flat and still on its own under
 * `prefers-reduced-motion` (styles/land/player-card.css holds it still too).
 *
 * The texture is drawn in the literal colour of the theme the card stands on: a band's fixed theme,
 * or with `theme="page"` the visitor's own (next-themes' `resolvedTheme`, owner round 4). Until the
 * page is mounted the server's light texture is kept, so the server and the first client render
 * agree; the texture is a 35 % overlay, so the swap after hydration is barely visible.
 *
 * A client part because the compound parts (`HoloCard.Rotator` …) cannot be reached from a server
 * component; the face (`children`) is drawn on the server.
 */
import type { HoloCardDress } from "@academorix/brand/card-frames";
import { HoloCard } from "@heroui-pro/react/holo-card";
import { useTheme } from "next-themes";
import type { ReactNode } from "react";

import { useMounted } from "../util/use-mounted";

export function HoloShell({
  dress,
  patterns,
  sheen,
  theme,
  children,
}: {
  dress: HoloCardDress;
  /** The texture in each theme's literal colour. */
  patterns: { light: string; dark: string };
  sheen: boolean;
  /** The theme the card stands on: a band's fixed theme, or the visitor's own. */
  theme: "light" | "dark" | "page";
  children: ReactNode;
}) {
  const { resolvedTheme } = useTheme();
  const mounted = useMounted();
  const mode = theme === "page" ? (mounted && resolvedTheme === "dark" ? "dark" : "light") : theme;
  return (
    // A card in a scene: the tilt is gentler, a touch scroll stays with the page, and the card keeps
    // its size (the brand's variables size it).
    <HoloCard
      gradient={dress.gradient}
      maxTilt={10}
      patternSize={dress.patternSize}
      patternSrc={patterns[mode]}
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
