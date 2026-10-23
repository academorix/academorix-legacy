/**
 * #16: the logo to show in `mode` and the tile it needs. Each slot is the background a logo is
 * made for: its own slot shows as is; a single logo from the other slot sits on a tile of the
 * background it was made for (a white logo on a dark tile) — never a forced white tile.
 */
export function logoForMode<T>(
  pair: { light: T | null; dark: T | null },
  mode: "light" | "dark",
): { logo: T | null; tile: "light" | "dark" | null } {
  const own = pair[mode];
  if (own) return { logo: own, tile: null };
  const other = mode === "dark" ? "light" : "dark";
  const logo = pair[other];
  return logo ? { logo, tile: other } : { logo: null, tile: null };
}

/** The slots an academy actually uploaded, from a theme output's filled-in pair. */
export const ownLogos = (o: {
  light: string | null;
  dark: string | null;
  darkDerived?: boolean;
  lightDerived?: boolean;
}) => ({ light: o.lightDerived ? null : o.light, dark: o.darkDerived ? null : o.dark });

/** Tile fills that contrast with a logo made for that background. */
export const LOGO_TILE = { light: "#FFFFFF", dark: "#18181B" } as const;
