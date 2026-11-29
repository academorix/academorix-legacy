import type { NoticeText } from "#contracts";

import { NOTICE_TEXT } from "#core/notice.generated";

const own = (locale: string | null | undefined): Partial<NoticeText> | undefined => {
  if (typeof locale !== "string") return undefined;
  const tag = locale.trim().replace(/_/g, "-").toLowerCase();
  if (tag === "") return undefined;
  const keys = Object.keys(NOTICE_TEXT);
  const exact = keys.find((k) => k.toLowerCase() === tag);
  if (exact !== undefined) return NOTICE_TEXT[exact];
  const base = tag.split("-")[0];
  const sameLanguage = keys.find((k) => k.toLowerCase() === base);
  return sameLanguage === undefined ? undefined : NOTICE_TEXT[sameLanguage];
};

/**
 * The warning in the page's language: the exact catalogue (`pt-BR`), else its language (`ar-EG` →
 * `ar`), else English. Each line falls back to English on its own.
 */
export function resolveNoticeText(locale?: string | null): NoticeText {
  const words = own(locale);
  return {
    stop: words?.stop ?? NOTICE_TEXT.en.stop,
    warning: words?.warning ?? NOTICE_TEXT.en.warning,
  };
}
