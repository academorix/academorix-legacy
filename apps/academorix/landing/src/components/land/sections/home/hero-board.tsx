import { LIVE_SHOTS } from "@/src/constants/marketing/live-shots";
import { priceText } from "@/src/constants/marketing/prices/money.constant";

import { HeroBoard } from "./hero-board-client";
import { CURRENCY, VENUES } from "./hero-board-data";

/**
 * Every amount on the board as text, formatted here on the server: `Intl` output can differ between
 * the server and a browser engine, and the first render must be the same on both (hydration).
 */
function amountTexts(): Record<number, string> {
  const out: Record<number, string> = {};
  for (const v of VENUES) {
    out[v.overdueMinor] = priceText(v.overdueMinor, CURRENCY);
    for (const r of v.money) out[r.amountMinor] = priceText(r.amountMinor, CURRENCY);
  }
  return out;
}

/** The captured screen the working board replaces: its size and its styles' scope are read from it. */
export const HERO_BOARD_SHOT = "home/hero-today";

/**
 * The home hero's screen as a working example (./hero-board-client): the captured screen's size, root
 * class and language, so the board is drawn by the generated `.axl` rules at the same box as the
 * `LiveShot` it replaces (no layout shift, the same crop by the hero's foot).
 */
export async function HeroBoardShot({ theme }: { theme?: "light" | "dark" }) {
  const shot = (await LIVE_SHOTS[HERO_BOARD_SHOT]!()).default;
  return (
    <HeroBoard
      amounts={amountTexts()}
      lang={shot.lang}
      rootClass={shot.rootClass}
      theme={theme ?? shot.theme}
      viewH={shot.viewH}
      viewW={shot.viewW}
    />
  );
}
