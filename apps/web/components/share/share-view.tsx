"use client";

import Link from "next/link";
import type { ShareSnapshot } from "@academorix/api";

import { Display, Eyebrow } from "@/components/marketing/display";
import { CtaLink } from "@/components/marketing/cta-link";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { StoreBadges } from "@/components/marketing/store-badges";
import { useSiteCopy } from "@/components/site/site-copy";
import { LOCALE_META, localePath, type Locale } from "@/lib/i18n/locale";
import type { SiteSettingsDoc } from "@/lib/marketing/content";
import { fill } from "@/lib/marketing/copy";
import { SHARE_LABELS } from "@/lib/share/labels";

/** "12 September 2026" / "12 سبتمبر 2026" in the page's language. */
function formatDay(iso: string, locale: Locale): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(`${LOCALE_META[locale].htmlLang}-u-nu-latn`, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The share page body: the snapshot's card, or the "link has expired" card when `snap` is null. */
export function ShareView({
  snap,
  locale,
  settings,
}: {
  snap: ShareSnapshot | null;
  locale: Locale;
  settings: SiteSettingsDoc;
}) {
  const labels = SHARE_LABELS[locale];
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
}

/** An unknown, expired or revoked link (the segment's `not-found.tsx`, answered with a 404). */
export function ShareUnavailable() {
  const { locale, settings } = useSiteCopy();
  return <ShareView locale={locale} settings={settings} snap={null} />;
}
