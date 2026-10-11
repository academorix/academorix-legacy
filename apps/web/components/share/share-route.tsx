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
 * instead of here. That needs, on this origin (not deployed yet — the values are per build):
 *   /.well-known/apple-app-site-association
 *     { "applinks": { "details": [ { "appIDs": ["<TEAM_ID>.<ios.bundleIdentifier>"],
 *       "components": [ { "/": "/s/*" }, { "/": "/ar/s/*" } ] } ] } }
 *     served as application/json, no redirect, no extension.
 *   /.well-known/assetlinks.json
 *     [ { "relation": ["delegate_permission/common.handle_all_urls"],
 *         "target": { "namespace": "android_app", "package_name": "<android.package>",
 *                     "sha256_cert_fingerprints": ["<release signing cert SHA-256>"] } } ]
 * plus `applinks:academorix.com` in the app's associated domains and an `autoVerify` intent
 * filter for `/s` and `/ar/s` (apps/mobile app.json).
 */
import type { Metadata } from "next";
import Link from "next/link";

import { Display, Eyebrow } from "@/components/marketing/display";
import { CtaLink } from "@/components/marketing/cta-link";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { StoreBadges } from "@/components/marketing/store-badges";
import { DEFAULT_LOCALE, LOCALE_META, localePath, type Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { SITE_NAME, absoluteUrl } from "@/lib/marketing/site";
import { SHARE_LABELS } from "@/lib/share/labels";
import { resolveShare } from "@/lib/share/resolve";

type Params = { params: Promise<{ token: string }> };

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

export function shareRoute(locale: Locale = DEFAULT_LOCALE) {
  const labels = SHARE_LABELS[locale];
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { token } = await params;
      const snap = await resolveShare(token);
      const title = snap
        ? [snap.displayName, snap.headline].filter(Boolean).join(" · ")
        : labels.unavailableTitle;
      const description = snap
        ? fill(labels.description, {
            headline: [snap.headline, snap.detail].filter(Boolean).join(" — "),
          })
        : labels.unavailableBody;
      const url = absoluteUrl(localePath(`/s/${token}`, locale));
      return {
        title,
        description,
        alternates: { canonical: url },
        robots: { index: false, follow: false },
        openGraph: {
          title,
          description,
          url,
          siteName: SITE_NAME,
          type: "website",
          locale: LOCALE_META[locale].ogLocale,
        },
        twitter: { card: "summary_large_image", title, description },
      };
    },

    async Page({ params }: Params) {
      const { token } = await params;
      const [snap, settings] = await Promise.all([resolveShare(token), getSiteSettings(locale)]);
      const home = localePath("/", locale);
      const eyebrow = snap
        ? [labels.kind[snap.kind], snap.sportName].filter(Boolean).join(" · ")
        : labels.unavailableEyebrow;
      return (
        <section
          aria-labelledby="share-title"
          className="px-4 pt-10 pb-16 sm:px-6 md:pt-16 md:pb-24 lg:px-10"
        >
          <div className="mx-auto flex max-w-3xl flex-col gap-8">
            <article className="dark relative isolate flex flex-col gap-5 overflow-hidden rounded-(--radius) bg-night p-6 text-chalk shadow-[0_0_0_1px_oklch(0.34_0.006_125)] sm:p-10">
              <span
                aria-hidden
                className="brand-pattern-slash-field absolute inset-0 -z-10 opacity-60"
              />
              <p className="flex items-center gap-3">
                <SpeedBar className="h-6 w-3" />
                <Eyebrow className="text-volt">{eyebrow}</Eyebrow>
              </p>
              <Display as="h1" id="share-title" size="xl">
                {snap ? snap.headline : labels.unavailableTitle}
              </Display>
              {snap ? (
                <div className="flex flex-col gap-2 text-lg">
                  {snap.displayName ? <p className="font-semibold">{snap.displayName}</p> : null}
                  {snap.detail ? <p className="text-chalk/80">{snap.detail}</p> : null}
                  {snap.academyName ? <p className="text-chalk/80">{snap.academyName}</p> : null}
                  <p className="text-sm text-chalk/60">
                    <time dateTime={snap.achievedOn}>
                      {fill(labels.achievedOn, { date: formatDay(snap.achievedOn, locale) })}
                    </time>
                  </p>
                </div>
              ) : (
                <p className="type-body-lg text-chalk/80">{labels.unavailableBody}</p>
              )}
            </article>

            {snap ? <p className="text-sm text-muted">{labels.privacyNote}</p> : null}

            <div className="flex flex-col gap-4">
              <h2 className="type-title">{labels.getTheApp}</h2>
              <StoreBadges labels={settings.labels.store} locale={locale} />
              <p>
                <CtaLink href={home} variant="secondary" track="share-learn-more">
                  {labels.learnMore}
                </CtaLink>
              </p>
              <p className="text-sm text-muted">
                <Link className="underline-offset-4 hover:underline" href={home}>
                  {labels.sharedWith}
                </Link>
              </p>
            </div>
          </div>
        </section>
      );
    },
  };
}
