/**
 * `/join/<token>` — where a family invite email points (services/academy/people/invites.ts) and
 * the address staff share from the app (apps/mobile app/share-academy.tsx). With the app
 * installed, iOS / Android open the link in the app (applinks `/join/*` in
 * `/.well-known/apple-app-site-association`, the `autoVerify` intent filter in apps/mobile
 * app.json). Here it means the app isn't installed or the link was opened on a computer: say to
 * get the app and open the link on the phone, and offer the app's own scheme for in-app browsers
 * that don't hand universal links over.
 *
 * Preview rule (docs/SHARE-SURFACES.md): the page never resolves the token, so a crawler learns
 * nothing about the academy, the guardian or the child — generic title, the layout's brand card,
 * `noindex`, no Referer. The token is only placed in the app button.
 */
import type { Metadata } from "next";

import { Display, Eyebrow } from "@/components/marketing/display";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { StoreBadges } from "@/components/marketing/store-badges";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/locale";
import { getSiteSettings } from "@/lib/marketing/content";

interface JoinLabels {
  eyebrow: string;
  title: string;
  body: string;
  open: string;
}

const JOIN_LABELS: Record<Locale, JoinLabels> = {
  en: {
    eyebrow: "Invitation",
    title: "Open this invitation in the Academorix app",
    body: "You've been invited to join an academy on Academorix. Install the app, then open this link again on your phone.",
    open: "Open in the Academorix app",
  },
  ar: {
    eyebrow: "دعوة",
    title: "افتح هذه الدعوة في تطبيق Academorix",
    body: "تمت دعوتك للانضمام إلى أكاديمية على Academorix. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك.",
    open: "افتح في تطبيق Academorix",
  },
  ru: {
    eyebrow: "Приглашение",
    title: "Откройте это приглашение в приложении Academorix",
    body: "Вас пригласили в академию на Academorix. Установите приложение и снова откройте эту ссылку на телефоне.",
    open: "Открыть в приложении Academorix",
  },
};

// Invite tokens are `<tenantId>.<base64url>`; academy links carry a slug.
const TOKEN = /^[\w.-]{2,256}$/;

type Params = { params: Promise<{ locale: string; token: string }> };

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

export function joinRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const labels = JOIN_LABELS[localeOf((await params).locale)];
      return {
        title: labels.title,
        description: labels.body,
        robots: { index: false, follow: false },
        referrer: "no-referrer",
      };
    },
    async Page({ params }: Params) {
      const { locale: raw, token: rawToken } = await params;
      const locale = localeOf(raw);
      const labels = JOIN_LABELS[locale];
      const token = TOKEN.test(rawToken) ? rawToken : null;
      const settings = await getSiteSettings(locale);
      return (
        <section
          aria-labelledby="join-title"
          className="px-4 pt-10 pb-16 sm:px-6 md:pt-16 md:pb-24 lg:px-10"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-6">
            <p className="flex items-center gap-3">
              <SpeedBar className="h-6 w-3" />
              <Eyebrow>{labels.eyebrow}</Eyebrow>
            </p>
            <Display as="h1" id="join-title" size="md">
              {labels.title}
            </Display>
            <p className="text-lg text-muted">{labels.body}</p>
            <StoreBadges labels={settings.labels.store} locale={locale} />
            {token ? (
              <p>
                <a
                  href={`academorix://join/${encodeURIComponent(token)}`}
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center rounded-(--radius) bg-volt px-5 font-semibold text-ink"
                >
                  {labels.open}
                </a>
              </p>
            ) : null}
          </div>
        </section>
      );
    },
  };
}
