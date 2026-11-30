"use client";

import { Actions, Cta } from "@/src/components/land/kit/cta";
import { FlowHero } from "@/src/components/land/sections/flows/flow-hero";
import { localePath } from "@/src/functions/i18n/locale.function";

import { useSiteCopy } from "./site-copy";

/** The 404 page; the locale and every word come from the surrounding layout's `siteSettings.notFound`. */
export function NotFoundPage() {
  const { locale, settings } = useSiteCopy();
  const { notFound } = settings;
  return (
    <FlowHero
      eyebrow={notFound.eyebrow}
      illustration="error"
      lede={notFound.body}
      mark={notFound.titleMark}
      size="display"
      title={notFound.title}
      titleId="not-found-heading"
    >
      <Actions>
        <Cta href={localePath(notFound.primary.href, locale)} size="lg" track="404.primary">
          {notFound.primary.label}
        </Cta>
        {notFound.secondary ? (
          <Cta
            href={localePath(notFound.secondary.href, locale)}
            size="lg"
            track="404.secondary"
            variant="secondary"
          >
            {notFound.secondary.label}
          </Cta>
        ) : null}
      </Actions>
    </FlowHero>
  );
}
