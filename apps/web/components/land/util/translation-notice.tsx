import { CircleInfo } from "@gravity-ui/icons";

import type { Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";

/**
 * Shown above a page whose translation is incomplete (`pending`: the English document served
 * because no translation exists yet, or a draft with untranslated strings) or a legal draft
 * (`legalDraft`: the English version prevails). Copy comes from `siteSettings.notices`.
 */
export async function TranslationNotice({
  locale,
  kind,
}: {
  locale: Locale;
  kind: "pending" | "legalDraft";
}) {
  const { notices } = await getSiteSettings(locale);
  const [title, body] =
    kind === "legalDraft"
      ? [notices.legalDraftTitle, notices.legalDraftBody]
      : [notices.pendingTitle, notices.pendingBody];
  return (
    <div
      className="border-b border-separator bg-accent-soft px-(--ld-gutter) py-3 text-accent-soft-foreground"
      role="note"
    >
      <p className="ld-wrap flex items-start gap-2 text-sm">
        <CircleInfo aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
        <span>
          <strong className="font-semibold">{title}.</strong> {body}
        </span>
      </p>
    </div>
  );
}
