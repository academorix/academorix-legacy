"use client";

import { useI18n } from "fumadocs-ui/contexts/i18n";

import { isLang, type Lang } from "@/src/functions/i18n.function";

/** The page's language, as the root layout gave it to Fumadocs' i18n provider (`RootProvider`). */
export function useHelpLang(): Lang {
  const { locale } = useI18n();
  return isLang(locale) ? locale : "en";
}
