"use client";

import { buttonVariants, cn } from "@heroui/styles";

import { CtaLink } from "@/components/marketing/cta-link";
import { Display, Eyebrow } from "@/components/marketing/display";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { localePath } from "@/lib/i18n/locale";

import { useSiteCopy } from "./site-copy";
import { SpotIllustration } from "./spot-illustration";

/*
 * Copy for the error boundary. The Arabic strings are a working draft, like the rest of the
 * site's Arabic, and go through the same native review before launch.
 */
const COPY = {
  en: {
    eyebrow: "Error",
    title: "Something went wrong",
    body: "This page hit a problem on our side. Try again, or start from the home page.",
    retry: "Try again",
  },
  ar: {
    eyebrow: "خطأ",
    title: "حدث خطأ ما",
    body: "واجهت هذه الصفحة مشكلة من جهتنا. أعد المحاولة، أو ابدأ من الصفحة الرئيسية.",
    retry: "أعد المحاولة",
  },
  ru: {
    eyebrow: "Ошибка",
    title: "Что-то пошло не так",
    body: "На этой странице возникла проблема на нашей стороне. Попробуйте ещё раз или начните с главной страницы.",
    retry: "Попробовать ещё раз",
  },
} as const;

/** The route error boundary's page (`app/(en)/error.tsx`, `app/ar/error.tsx`). */
export function ErrorPage({ reset }: { reset: () => void }) {
  const { locale, settings } = useSiteCopy();
  const copy = COPY[locale];
  return (
    <section
      aria-labelledby="error-heading"
      className="dark bg-background px-4 pt-20 pb-24 text-foreground sm:px-6 md:pt-28 lg:px-10"
      role="alert"
    >
      <div className="mx-auto grid max-w-7xl items-center gap-10 lg:grid-cols-[1fr_minmax(0,420px)]">
        <div className="flex flex-col gap-7">
          <Eyebrow>{copy.eyebrow}</Eyebrow>
          <div className="flex gap-4 sm:gap-6">
            <SpeedBar className="w-3 sm:w-5" />
            <Display as="h1" id="error-heading" size="xl">
              {copy.title}
            </Display>
          </div>
          <p className="type-body-lg max-w-[60ch] text-muted">{copy.body}</p>
          <div className="flex flex-wrap gap-3">
            <button
              className={String(
                cn(
                  buttonVariants({ variant: "primary", size: "lg" }),
                  "rounded-(--radius) shadow-[0_0_0_1.5px_var(--keyline)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                ) ?? "",
              )}
              onClick={reset}
              type="button"
            >
              {copy.retry}
            </button>
            <CtaLink
              href={localePath(settings.notFound.primary.href, locale)}
              size="lg"
              variant="secondary"
            >
              {settings.notFound.primary.label}
            </CtaLink>
          </div>
        </div>
        <SpotIllustration className="mx-auto w-full max-w-[280px]" name="error" />
      </div>
    </section>
  );
}
