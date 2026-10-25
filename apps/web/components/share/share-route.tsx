/**
 * `/s/<token>` — the public page behind a share link from the app (a player card, an award,
 * a goal achieved, a match result). It shows the server's snapshot and nothing else: a young
 * athlete's first name + initial, the achievement and the sport — never a photo, a surname,
 * a branch or a place. Its own Open Graph card (`opengraph-image.tsx` next to the route) makes
 * WhatsApp, iMessage and X show a rich preview.
 *
 * The page is `noindex`: a share is personal, and it disappears when the link expires or is
 * revoked (then it says so, with the same calls to action).
 *
 * Universal links: when the app is installed, iOS / Android open `/s/<token>` in the app
 * instead of here, through `/.well-known/apple-app-site-association` and
 * `/.well-known/assetlinks.json` (app/.well-known), `applinks:academorix.com` in the app's
 * associated domains and its `autoVerify` intent filter (apps/mobile app.json).
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";
import { defineShareMeta } from "@/lib/marketing/share-meta";
import { SHARE_LABELS } from "@/lib/share/labels";
import { sharePreviewText } from "@/lib/share/preview";
import { resolveShare } from "@/lib/share/resolve";

import { ShareView } from "./share-view";

type Params = { params: Promise<{ locale: string; token: string }> };

/** The route's locale (`/ar/s/…` → `ar`); anything unknown reads as English. */
const localeOf = (l: string): Locale => (isLocale(l) ? l : DEFAULT_LOCALE);

/**
 * Route exports for `/[locale]/s/<token>`. Reads the locale from route params. An unknown,
 * expired or revoked token answers 404 with the "link has expired" card (`not-found.tsx`).
 */
export function shareRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const { token, locale: l } = await params;
      const locale = localeOf(l);
      const labels = SHARE_LABELS[locale];
      const { title, description } = sharePreviewText(await resolveShare(token), labels);
      return {
        title,
        ...defineShareMeta({ path: `/s/${token}`, locale, title, description, noIndex: true }),
      };
    },

    async Page({ params }: Params) {
      const { token, locale: l } = await params;
      const locale = localeOf(l);
      const [snap, settings] = await Promise.all([resolveShare(token), getSiteSettings(locale)]);
      if (!snap) notFound();
      return <ShareView locale={locale} settings={settings} snap={snap} />;
    },
  };
}
