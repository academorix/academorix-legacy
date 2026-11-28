"use client";

/**
 * The website's holo player card in the theme it stands on: the shared card (`HoloPlayerCard`,
 * `@academorix/web-ui`, the same component as the console's card preview: HeroUI Pro `HoloCard`, the
 * brand's one dressing and the one face, no sheen on any tier) with its texture in the literal
 * colour of that theme. A band's fixed theme, or with `theme="page"` the visitor's own (next-themes'
 * `resolvedTheme`, owner round 4). Until the page is mounted the server's light texture is kept, so
 * the server and the first client render agree; the texture is a 35 % overlay, so the swap after
 * hydration is barely visible.
 *
 * A client part only because the theme is read on the client; the face's parts come from the server.
 */
import { HoloPlayerCard, type HoloPlayerCardProps } from "@academorix/web-ui";
import { useTheme } from "next-themes";

import { useMounted } from "../util/use-mounted";

export function HoloShell({
  patterns,
  theme,
  ...card
}: Omit<HoloPlayerCardProps, "patternSrc"> & {
  /** The texture in each theme's literal colour. */
  patterns: { light: string; dark: string };
  /** The theme the card stands on: a band's fixed theme, or the visitor's own. */
  theme: "light" | "dark" | "page";
}) {
  const { resolvedTheme } = useTheme();
  const mounted = useMounted();
  const mode = theme === "page" ? (mounted && resolvedTheme === "dark" ? "dark" : "light") : theme;
  return <HoloPlayerCard {...card} patternSrc={patterns[mode]} />;
}
