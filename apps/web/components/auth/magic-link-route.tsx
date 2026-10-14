/**
 * `/auth/magic?token=…` — where the mobile app's magic-link email points (services/platform/identity
 * better-auth.ts `magicLinkURL`). With the app installed, iOS / Android open the link in the app
 * (applinks `/auth/magic*` in `/.well-known/apple-app-site-association`, the `autoVerify` intent
 * filter in apps/mobile app.json) and this page is never seen. Here it means the link was opened
 * on a computer or in a browser that skipped the app: say to open it on the phone, and offer the
 * app's own scheme as a button for in-app browsers that don't hand universal links over.
 *
 * The token is a credential: it is only placed in that button, never logged or sent to analytics,
 * the page is `noindex` and sends no Referer.
 */
import type { Metadata } from "next";

import { Display, Eyebrow } from "@/components/marketing/display";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/locale";

interface MagicLabels {
  eyebrow: string;
  title: string;
  body: string;
  open: string;
  missing: string;
}

const LABELS: Record<Locale, MagicLabels> = {
  en: {
    eyebrow: "Sign-in link",
    title: "Open this link on your phone",
    body: "This link signs you in to the Academorix app. Open the email on the phone where the app is installed and tap the link there. It works once and expires after 15 minutes.",
    open: "Open in the Academorix app",
    missing: "This link is incomplete. Ask for a new one from the app's sign-in screen.",
  },
  ar: {
    eyebrow: "رابط تسجيل الدخول",
    title: "افتح هذا الرابط على هاتفك",
    body: "يسجّل هذا الرابط دخولك إلى تطبيق Academorix. افتح الرسالة على الهاتف المثبّت عليه التطبيق واضغط الرابط هناك. يعمل مرة واحدة وتنتهي صلاحيته بعد 15 دقيقة.",
    open: "افتح في تطبيق Academorix",
    missing: "هذا الرابط غير مكتمل. اطلب رابطًا جديدًا من شاشة تسجيل الدخول في التطبيق.",
  },
  ru: {
    eyebrow: "Ссылка для входа",
    title: "Откройте эту ссылку на телефоне",
    body: "Эта ссылка выполняет вход в приложение Academorix. Откройте письмо на телефоне, где установлено приложение, и нажмите ссылку там. Она действует один раз и истекает через 15 минут.",
    open: "Открыть в приложении Academorix",
    missing: "Ссылка неполная. Запросите новую на экране входа в приложении.",
  },
};

type Params = { params: Promise<{ locale: string }> };
type Props = Params & { searchParams: Promise<{ token?: string | string[] }> };

const labelsFor = async (params: Params["params"]) => {
  const { locale } = await params;
  return LABELS[isLocale(locale) ? locale : DEFAULT_LOCALE];
};

export function magicLinkRoute() {
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      return {
        title: (await labelsFor(params)).title,
        robots: { index: false, follow: false },
        referrer: "no-referrer",
      };
    },
    async Page({ params, searchParams }: Props) {
      const labels = await labelsFor(params);
      const raw = (await searchParams).token;
      const token = typeof raw === "string" && /^[\w-]{8,256}$/.test(raw) ? raw : null;
      return (
        <section
          aria-labelledby="magic-title"
          className="px-4 pt-10 pb-16 sm:px-6 md:pt-16 md:pb-24 lg:px-10"
        >
          <div className="mx-auto flex max-w-2xl flex-col gap-6">
            <p className="flex items-center gap-3">
              <SpeedBar className="h-6 w-3" />
              <Eyebrow>{labels.eyebrow}</Eyebrow>
            </p>
            <Display as="h1" id="magic-title" size="md">
              {labels.title}
            </Display>
            <p className="text-lg text-muted">{token ? labels.body : labels.missing}</p>
            {token ? (
              <p>
                <a
                  href={`academorix://magic-link?token=${encodeURIComponent(token)}`}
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
