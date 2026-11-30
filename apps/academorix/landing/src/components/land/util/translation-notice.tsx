import { CircleInfo } from "@gravity-ui/icons";

import type { Locale } from "@/src/functions/i18n/locale.function";
import { getSiteSettings, noticeStrings } from "@/src/constants/marketing/content";
import { noticeText, type NoticeKind } from "@/src/functions/marketing/translation-notice.function";

/**
 * Shown above a page whose translation is incomplete (`pending`: the English document served
 * because no translation exists yet, or a draft with untranslated strings), a legal draft
 * (`legalDraft`: "Pending legal review", the English version prevails), or an approved legal
 * document whose translation is not final (`legalTranslation`: "Translation pending. The English
 * version prevails."). See `noticeKind` / `noticeText` in `lib/marketing/translation-notice`.
 */
export async function TranslationNotice({ locale, kind }: { locale: Locale; kind: NoticeKind }) {
  const { notices } = await getSiteSettings(locale);
  const { title, body } = noticeText(kind, notices, await noticeStrings(locale));
  return (
    <div
      className="border-b border-separator bg-accent-soft px-(--ld-gutter) py-3 text-accent-soft-foreground"
      role="note"
    >
      <p className="ld-wrap flex items-start gap-2 text-sm">
        <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          {body ? (
            <>
              <strong className="font-semibold">{title}.</strong> {body}
            </>
          ) : (
            <strong className="font-semibold">{title}</strong>
          )}
        </span>
      </p>
    </div>
  );
}
