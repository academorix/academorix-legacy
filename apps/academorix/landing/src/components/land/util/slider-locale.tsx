"use client";

import type { ReactNode } from "react";
import { I18nProvider } from "react-aria-components";

import { intlTag } from "@/src/functions/i18n/locale.function";

import { useSiteCopy } from "./site-copy";

/**
 * Tells react-aria the page's locale for the sliders under it. React Aria reads the browser's
 * language, not `<html dir>`, so on /ar a slider kept its thumb and fill at the left while the tick
 * labels (a flex row) mirrored. With the locale set the track runs right to left with the ticks;
 * `-u-nu-latn` keeps Latin digits in the value (every page uses Latin digits).
 */
export function SliderLocale({ children }: { children: ReactNode }) {
  const { locale } = useSiteCopy();
  return <I18nProvider locale={intlTag(locale)}>{children}</I18nProvider>;
}
