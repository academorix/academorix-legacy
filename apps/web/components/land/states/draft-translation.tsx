import { Check, Pencil } from "@gravity-ui/icons";

import { localePath, type Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";

import { Eyebrow, More, Title } from "../kit/base";
import { Cta } from "../kit/cta";

/**
 * A page that is published in English but is still a draft in the visitor's language (board
 * LandPreviewBanner, "This page is still a draft in Arabic"): said plainly, with the English page
 * as the way on and the home page. A visitor never sees the draft itself. Server component; the
 * words are `siteSettings.states.draftTranslation`, in the visitor's language.
 *
 * `eyebrow` is the page's own area name (a sport, a product), `englishHref` the page's English
 * address. A page mounts this instead of the draft when the locale's document is unpublished.
 */
export async function DraftTranslation({
  locale,
  englishHref,
  eyebrow,
}: {
  locale: Locale;
  englishHref: string;
  eyebrow?: string;
}) {
  const { states } = await getSiteSettings(locale);
  if (!states) return null;
  const copy = states.draftTranslation;
  return (
    <section aria-labelledby="st-draft-t" className="st-draft">
      <div className="st-draft-copy">
        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
        <Title as="h1" className="st-title" id="st-draft-t" mark={copy.titleMark} size="display">
          {copy.title}
        </Title>
        <p className="ld-lead text-muted">{copy.body}</p>
        <div className="ld-actions">
          <Cta href={localePath(englishHref, "en")} size="lg" track="draft.english">
            {copy.readEnglish}
          </Cta>
          <More href={localePath(copy.homeHref, locale)} track="draft.home">
            {copy.home}
          </More>
        </div>
      </div>
      <div aria-hidden="true" className="st-pair">
        <div className="st-doc live">
          {/* words-ok: language code in the aria-hidden pair art */}
          <span className="code">EN</span>
          <i />
          <i />
          <i />
          <i />
          <span className="st-doc-s">
            <Check />
            {copy.englishStatus}
          </span>
        </div>
        <div className="st-doc draft">
          <span className="code">{locale.toUpperCase()}</span>
          <i />
          <i />
          <i />
          <i />
          <span className="st-doc-s">
            <Pencil />
            {copy.translationStatus}
          </span>
        </div>
      </div>
    </section>
  );
}
