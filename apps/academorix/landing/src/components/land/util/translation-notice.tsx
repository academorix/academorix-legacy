import { CircleInfo } from "@gravity-ui/icons";

import type { Locale } from "@/src/functions/i18n/locale.function";
import { getSiteSettings, noticeStrings } from "@/src/constants/marketing/content";
import {
  legalLangAttrs,
  legalWordsOf,
} from "@/src/constants/marketing/content/legal-text.constant";
import { noticeText, type NoticeKind } from "@/src/functions/marketing/translation-notice.function";

/**
 * Shown above a page whose translation is incomplete (`pending`: the English document served
 * because no translation exists yet, or a draft with untranslated strings), a legal draft
 * (`legalDraft`: "Pending legal review", the English version prevails), or an approved legal
 * document whose translation is not final (`legalTranslation`: "Translation pending. The English
 * version prevails."). See `noticeKind` / `noticeText` in `lib/marketing/translation-notice`.
 *
 * The two legal notices are legal text (the English version prevails): in a language with no native
 * review recorded they read in the approved English, marked `lang="en"` and `dir="ltr"` (ACA-2837).
 */
export async function TranslationNotice({ locale, kind }: { locale: Locale; kind: NoticeKind }) {
  const { notices } = await getSiteSettings(locale);
  const legal = kind === "legalDraft" || kind === "legalTranslation";
  const strings = legal && legalWordsOf(locale) === "approved" ? {} : await noticeStrings(locale);
  const { title, body } = noticeText(kind, notices, strings);
  return (
    <div
      className="border-b border-separator bg-accent-soft px-(--ld-gutter) py-3 text-accent-soft-foreground"
      role="note"
    >
      <p className="ld-wrap flex items-start gap-2 text-sm">
        <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span {...(legal ? legalLangAttrs(locale) : {})}>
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
