"use client";

import { NotFoundPage } from "@/src/components/site/not-found-page";

import { useSiteCopy } from "../util/site-copy";
import { ErrorScreen } from "./error-screen";

/**
 * The 404 inside the site's shell (header and footer stay): `src/app/[locale]/not-found.tsx`. Words
 * from `siteSettings.states.notFound`; until the dataset carries them, the earlier page draws.
 */
export function LandNotFound() {
  const { locale, settings } = useSiteCopy();
  const { states } = settings;
  if (!states) return <NotFoundPage />;
  return <ErrorScreen copy={states.notFound} kind="404" locale={locale} search={states.search} />;
}
