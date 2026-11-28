import { LOCALE_META, type Locale } from "@/lib/i18n/locale";
import { loadDictionary } from "@/lib/marketing/content/dictionaries";
import { translate } from "@/lib/marketing/content/translate";
import { LIVE_SHOTS } from "@/lib/marketing/live-shots";
import { priceText } from "@/lib/marketing/prices/money";

import { HeroBoard } from "./hero-board-client";
import { BOARD_COPY, type BoardCopy, CURRENCY, VENUES } from "./hero-board-data";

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

/**
 * The board's words in `locale` (ui.md 5e Frames, "Product pictures speak the visitor's language"):
 * its English copy read through that language's website dictionary, the same lookup as the content.
 * English, or a language whose dictionary cannot be read, keeps the English copy.
 */
export async function boardCopy(locale: Locale): Promise<BoardCopy> {
  if (locale === "en") return BOARD_COPY;
  const dict = await loadDictionary(locale);
  return dict ? translate(BOARD_COPY, dict).value : BOARD_COPY;
}

/** The captured screen the working board replaces: its size and its styles' scope are read from it. */
export const HERO_BOARD_SHOT = "home/hero-today";

/**
 * The home hero's screen as a working example (./hero-board-client): the captured screen's size and
 * root class, so the board is drawn by the generated `.axl` rules at the same box as the `LiveShot`
 * it replaces (no layout shift, the same crop by the hero's foot). It speaks the page's language and
 * takes its direction, so it mirrors in Arabic, Persian and Urdu.
 */
export async function HeroBoardShot({
  theme,
  locale,
}: {
  theme?: "light" | "dark";
  /** The visitor's language. */
  locale: Locale;
}) {
  const load = LIVE_SHOTS[HERO_BOARD_SHOT];
  if (!load) return null;
  const shot = (await load()).default;
  const meta = LOCALE_META[locale];
  return (
    <HeroBoard
      amounts={amountTexts()}
      copy={await boardCopy(locale)}
      dir={meta.dir}
      lang={meta.htmlLang}
      rootClass={shot.rootClass}
      theme={theme ?? shot.theme}
      viewH={shot.viewH}
      viewW={shot.viewW}
    />
  );
}
