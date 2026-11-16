"use client";

import { buttonVariants, cn } from "@heroui/styles";

import { Actions, Cta } from "@/components/land/kit/cta";
import { FlowHero } from "@/components/land/sections/flows/flow-hero";
import { copyLocale, localePath } from "@/lib/i18n/locale";

import { useSiteCopy } from "./site-copy";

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
  const copy = COPY[copyLocale(locale)];
  return (
    <FlowHero
      eyebrow={copy.eyebrow}
      illustration="error"
      lede={copy.body}
      role="alert"
      size="display"
      title={copy.title}
      titleId="error-heading"
    >
      <Actions>
        <button
          className={String(
            cn(
              buttonVariants({ variant: "primary", size: "lg" }),
              "h-12 rounded-(--radius) px-5 text-base whitespace-nowrap shadow-[0_0_0_1.5px_var(--keyline)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
            ) ?? "",
          )}
          data-volt=""
          onClick={reset}
          type="button"
        >
          {copy.retry}
        </button>
        <Cta
          href={localePath(settings.notFound.primary.href, locale)}
          size="lg"
          track="error.home"
          variant="outline"
        >
          {settings.notFound.primary.label}
        </Cta>
      </Actions>
    </FlowHero>
  );
}
