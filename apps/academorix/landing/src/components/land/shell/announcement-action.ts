"use server";

import { isLocale } from "@/src/functions/i18n/locale.function";

import { announcementIfAnswered, type BarWords } from "../sections/founding/announcement";

/**
 * What the announcement bar shows on `path`, for a page whose promotions differ from the
 * site-wide ones (the shell renders once for every page and cannot know the path). Same data as the
 * server render (`GET /website/public/promotions`, cached 60 s); `"unavailable"` when the backend
 * did not answer, and the bar keeps what the server drew.
 */
export async function announcementForPath(
  path: string,
  locale: string,
): Promise<BarWords | null | "unavailable"> {
  if (typeof path !== "string" || !path.startsWith("/") || path.length > 200) return "unavailable";
  return announcementIfAnswered(path, isLocale(locale) ? locale : "en");
}
