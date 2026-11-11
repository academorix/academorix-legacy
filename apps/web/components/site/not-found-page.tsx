"use client";

import { CtaLink } from "@/components/marketing/cta-link";
import { Display, Eyebrow } from "@/components/marketing/display";
import { MarkedTitle } from "@/components/marketing/sections/shell";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { localePath } from "@/lib/i18n/locale";

import { useSiteCopy } from "./site-copy";
import { SpotIllustration } from "./spot-illustration";

/** The 404 page; the locale and every word come from the surrounding layout's `siteSettings.notFound`. */
export function NotFoundPage() {
  const { locale, settings } = useSiteCopy();
  const { notFound } = settings;
  return (
    <section
      aria-labelledby="not-found-heading"
      className="dark bg-background px-4 pt-20 pb-24 text-foreground sm:px-6 md:pt-28 lg:px-10"
    >
      <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1fr_minmax(0,420px)]">
        <div className="flex flex-col gap-7">
          <Eyebrow>{notFound.eyebrow}</Eyebrow>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id="not-found-heading" size="xl">
              <MarkedTitle mark={notFound.titleMark} title={notFound.title} />
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{notFound.body}</p>
          <div className="flex flex-wrap gap-3">
            <CtaLink href={localePath(notFound.primary.href, locale)} size="lg">
              {notFound.primary.label}
            </CtaLink>
            {notFound.secondary ? (
              <CtaLink
                href={localePath(notFound.secondary.href, locale)}
                size="lg"
                variant="secondary"
              >
                {notFound.secondary.label}
              </CtaLink>
            ) : null}
          </div>
        </div>
        <SpotIllustration className="mx-auto w-full max-w-[280px]" name="error" />
      </div>
    </section>
  );
}
