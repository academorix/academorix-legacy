import type { Lang } from "./i18n.function";
import type { StatusKind } from "./products.ts";

/** The kinds a badge exists for. A Coming product has no pages and so no badge (brand check 29 Nov). */
export type BadgeKind = Exclude<StatusKind, "coming">;

/**
 * The status words per language, from the Help canvas v3 "states" board (CTO 29 Nov 2026). A module
 * that flags.ts keeps off by default is turned on per academy by an Academorix operator, so its
 * badge says "Off until your academy asks" (never "Turned on by your academy"). The Arabic and
 * Russian words wait for the native review with the rest of the site's interface words
 * (TRANSLATIONS.md).
 */
export const STATUS_WORDS: Record<Lang, Record<BadgeKind, string>> = {
  en: {
    live: "Live",
    academy: "Off until your academy asks",
    beta: "Beta",
    invitation: "Beta, by invitation",
  },
  ar: {
    live: "متاحة",
    academy: "مُطفأة حتى تطلبها أكاديميتك",
    beta: "تجريبية",
    invitation: "تجريبية، بدعوة",
  },
  ru: {
    live: "Доступно",
    academy: "Выключено, пока академия не попросит",
    beta: "Бета",
    invitation: "Бета, по приглашению",
  },
};
