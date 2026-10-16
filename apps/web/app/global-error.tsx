"use client";

import { useEffect, useState } from "react";

import "@/styles/globals.css";

import { reportError } from "@/lib/error-reporting";

/*
 * The last boundary: it renders when the root layout itself fails, so it replaces the whole
 * document (own `<html>`) and can't use the site's providers or copy. Plain brand-token markup,
 * the message in the visitor's locale (read from the path once mounted). The error is reported.
 */
const COPY = {
  en: { dir: "ltr", title: "Something went wrong", retry: "Try again" },
  ar: { dir: "rtl", title: "حدث خطأ ما", retry: "أعد المحاولة" },
  ru: { dir: "ltr", title: "Что-то пошло не так", retry: "Попробовать ещё раз" },
} as const;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const [locale, setLocale] = useState<keyof typeof COPY>("en");
  useEffect(() => {
    reportError(error, { area: "root", ...(error.digest ? { digest: error.digest } : {}) });
  }, [error]);
  useEffect(() => {
    const first = window.location.pathname.split("/")[1];
    if (first === "ar" || first === "ru") setLocale(first);
  }, []);
  const copy = COPY[locale];
  return (
    <html className="dark" dir={copy.dir} lang={locale}>
      <body className="grid min-h-dvh place-items-center bg-background px-4 text-foreground">
        <div className="flex flex-col items-center gap-6 text-center" role="alert">
          <h1 className="type-h2">{copy.title}</h1>
          <button
            className="rounded-(--radius) bg-accent px-6 py-3 font-semibold text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            onClick={reset}
            type="button"
          >
            {copy.retry}
          </button>
        </div>
      </body>
    </html>
  );
}
