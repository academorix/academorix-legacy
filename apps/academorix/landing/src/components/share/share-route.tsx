/**
 * `/s/<token>` — the public page behind a share link from the app (a player card, an award,
 * a goal achieved, a match result). It shows the server's snapshot and nothing else: a young
 * athlete's first name + initial, the achievement and the sport — never a photo, a surname,
 * a branch or a place. Its own Open Graph card (`opengraph-image.tsx` next to the route) makes
 * WhatsApp, iMessage and X show a rich preview.
 *
 * The page is `noindex`: a share is personal, and it disappears when the link expires or is
 * revoked (then it says so, with the same calls to action).
 *
 * Universal links: when the app is installed, iOS / Android open `/s/<token>` in the app
 * instead of here, through `/.well-known/apple-app-site-association` and
 * `/.well-known/assetlinks.json` (app/.well-known), `applinks:academorix.com` in the app's
 * associated domains and its `autoVerify` intent filter (apps/academorix/mobile app.json).
 */
import type { Metadata } from "next";

import { Bars, Eyebrow, More, Title } from "@/src/components/land/kit/base";
import { BrandIllustration } from "@/src/components/site/spot-illustration";
import { Actions, Cta } from "@/src/components/land/kit/cta";
import { PlainShell } from "@/src/components/land/shell/plain-shell";
import { FlowStoreBadges } from "@/src/components/land/sections/flows/store-badges";
import {
  DEFAULT_LOCALE,
  LOCALE_META,
  copyLocale,
  isLocale,
  localePath,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { getSiteSettings } from "@/src/constants/marketing/content";
import { fill } from "@/src/constants/marketing/copy.constant";
import { defineShareMeta } from "@/src/functions/marketing/share-meta.function";
import { SHARE_LABELS } from "@/src/functions/share/labels.function";
import { sharePreviewText } from "@/src/functions/share/preview.function";
import { resolveShare } from "@/src/functions/share/resolve.function";

// The route sits under `[locale]`; the argument of `shareRoute` is only the fallback.
type Params = { params: Promise<{ locale?: string; token: string }> };

/** "12 September 2026" / "١٢ سبتمبر ٢٠٢٦" in the snapshot's language. */
function formatDay(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(LOCALE_META[locale].htmlLang, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function shareRoute(fallback: Locale = DEFAULT_LOCALE) {
  /** The page's language from its address (`/ar/s/<token>`), else the fallback. */
  const localeOf = (raw: string | undefined): Locale => (raw && isLocale(raw) ? raw : fallback);
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { token, locale: raw } = await params;
      const locale = localeOf(raw);
      const labels = SHARE_LABELS[copyLocale(locale)];
      const { title, description } = sharePreviewText(await resolveShare(token), labels);
      return {
        title,
        ...defineShareMeta({ path: `/s/${token}`, locale, title, description, noIndex: true }),
      };
    },

    async Page({ params }: Params) {
      const { token, locale: raw } = await params;
      const locale = localeOf(raw);
      const labels = SHARE_LABELS[copyLocale(locale)];
      const [snap, settings] = await Promise.all([resolveShare(token), getSiteSettings(locale)]);
      const home = localePath("/", locale);
      const eyebrow = snap
        ? [labels.kind[snap.kind], snap.sportName].filter(Boolean).join(" · ")
        : labels.unavailableEyebrow;
      return (
        <section aria-labelledby="share-title" className="ld-hero ld-flow">
          <PlainShell bare />
          <div className="ld-narrow flex flex-col gap-10">
            <article className="ld-share-card dark">
              <span aria-hidden className="brand-pattern-slash-field ld-share-field" />
              <Bars className="absolute end-6 top-8 max-sm:hidden" size="sm" />
              <Eyebrow>{eyebrow}</Eyebrow>
              <Title as="h1" className="ld-flow-t" id="share-title" size="display">
                {snap ? snap.headline : labels.unavailableTitle}
              </Title>
              {snap ? (
                <div className="flex flex-col gap-2">
                  {snap.displayName ? <p className="ld-h3">{snap.displayName}</p> : null}
                  {snap.detail ? <p className="ld-lead text-muted">{snap.detail}</p> : null}
                  {snap.academyName ? (
                    <p className="ld-lead text-muted">{snap.academyName}</p>
                  ) : null}
                  <p className="ld-fine">
                    <time dateTime={snap.achievedOn}>
                      {fill(labels.achievedOn, { date: formatDay(snap.achievedOn, locale) })}
                    </time>
                  </p>
                </div>
              ) : (
                <>
                  <p className="ld-lead text-muted">{labels.unavailableBody}</p>
                  <BrandIllustration className="w-40 max-w-full" name="error" />
                </>
              )}
            </article>

            {snap ? <p className="ld-fine -mt-6">{labels.privacyNote}</p> : null}

            <div className="flex flex-col items-start gap-4">
              <h2 className="ld-h3">{labels.getTheApp}</h2>
              <FlowStoreBadges
                inReview={settings.land.status.review}
                labels={settings.labels.store}
                locale={locale}
                newTabLabel={settings.labels.library.opensInNewTab}
              />
              <Actions>
                <Cta href={home} size="lg" track="share-learn-more" variant="secondary">
                  {labels.learnMore}
                </Cta>
              </Actions>
              <More href={home} track="share-shared-with">
                {labels.sharedWith}
              </More>
            </div>
          </div>
        </section>
      );
    },
  };
}
