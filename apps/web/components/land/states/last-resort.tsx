"use client";

import { useSyncExternalStore } from "react";

import {
  copyLocale,
  localeOfPath,
  LOCALE_META,
  type CopyLocale,
  type Locale,
} from "@/lib/i18n/locale";

/*
 * The page of last resort: it draws when the site's own shell or content layer is what failed
 * (`app/global-error.tsx`, `app/not-found.tsx` for an address with no valid language). Nothing here
 * can read `siteSettings`, so the few words are kept in this file in the three languages, the same
 * sentences as `siteSettings.states` (keep them in step). The caller imports the site stylesheet
 * itself (no layout above it brings it). No stack, no message, nothing personal; a reference only
 * when Next gives a digest.
 */
const WORDS: Record<
  CopyLocale,
  {
    eyebrow: (code: string) => string;
    title: string;
    body: string;
    home: string;
    reference: string;
  }
> = {
  en: {
    eyebrow: (c) => `Error ${c}`,
    title: "Something went wrong on our side",
    body: "Your request did not go through and nothing was lost. We have been told and are looking at it.",
    home: "Back to home",
    reference: "Reference",
  },
  ar: {
    eyebrow: (c) => `خطأ ${c}`,
    title: "حدث خطأ من جهتنا",
    body: "لم يكتمل طلبك ولم يضع شيء. أُبلغنا بالأمر ونعمل عليه.",
    home: "العودة إلى الرئيسية",
    reference: "المرجع",
  },
  ru: {
    eyebrow: (c) => `Ошибка ${c}`,
    title: "Что-то пошло не так на нашей стороне",
    body: "Ваш запрос не выполнен, но ничего не потеряно. Мы уже знаем об этом и разбираемся.",
    home: "На главную",
    reference: "Код",
  },
};

const NOT_FOUND: Record<CopyLocale, { title: string; body: string }> = {
  en: {
    title: "We can't find that page",
    body: "The address may have changed, or the page may have moved. Nothing is wrong on your side.",
  },
  ar: {
    title: "لا نجد هذه الصفحة",
    body: "ربما تغيّر العنوان أو انتقلت الصفحة. لا شيء خاطئ من جهتك.",
  },
  ru: {
    title: "Мы не нашли эту страницу",
    body: "Адрес мог измениться, или страница переехала. С вашей стороны всё в порядке.",
  },
};

const subscribe = () => () => {};

/**
 * The address says which language; the server render (and the hydrating one) uses English until
 * the client knows.
 */
function useAddressLocale(): Locale {
  return useSyncExternalStore(
    subscribe,
    () => localeOfPath(window.location.pathname),
    () => "en",
  );
}

export function LastResort({
  kind,
  digest,
  onRetry,
}: {
  kind: "404" | "500";
  digest?: string;
  onRetry?: () => void;
}) {
  const locale = useAddressLocale();
  const w = WORDS[copyLocale(locale)];
  const nf = NOT_FOUND[copyLocale(locale)];
  const title = kind === "404" ? nf.title : w.title;
  const body = kind === "404" ? nf.body : w.body;
  const ref = (digest ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 8);
  const home = locale === "en" ? "/" : `/${locale}`;
  return (
    <main
      className="mx-auto flex min-h-screen max-w-[640px] flex-col justify-center gap-5 px-6 py-12"
      dir={LOCALE_META[locale].dir}
      lang={LOCALE_META[locale].htmlLang}
    >
      <p className="ld-eyebrow">{w.eyebrow(kind)}</p>
      <h1 className="ld-display">{title}</h1>
      <p className="ld-lead text-muted">{body}</p>
      {kind === "500" && ref.length >= 4 ? (
        <p className="ld-fine font-mono">
          {w.reference} {(ref.match(/.{1,4}/g) ?? []).join(" ")}
        </p>
      ) : null}
      <p className="ld-actions">
        <a
          className="inline-flex h-12 items-center rounded-(--radius) bg-accent px-5 text-base font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)] hover:bg-accent-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          href={home}
        >
          {w.home}
        </a>
        {onRetry ? (
          <button
            className="inline-flex h-12 items-center rounded-(--radius) px-5 text-base font-semibold shadow-[inset_0_0_0_1.5px_var(--field-border)] hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            type="button"
            onClick={onRetry}
          >
            {locale === "ar" ? "أعد المحاولة" : locale === "ru" ? "Повторить" : "Try again"}
          </button>
        ) : null}
      </p>
    </main>
  );
}
