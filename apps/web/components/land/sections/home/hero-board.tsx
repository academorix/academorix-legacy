import { LIVE_SHOTS } from "@/lib/marketing/live-shots";

import { HeroBoard } from "./hero-board-client";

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
      lang={shot.lang}
      rootClass={shot.rootClass}
      theme={theme ?? shot.theme}
      viewH={shot.viewH}
      viewW={shot.viewW}
    />
  );
}
