/**
 * `/auth/magic#token=…` (ACA-2952: the token in the fragment, which the server never sees; behind the
 * server flag `identity.appLinksInFragment`), or an older `/auth/magic?token=…` — where the mobile
 * app's magic-link email points (services/id/identity
 * better-auth.ts `magicLinkURL`). With the app installed, iOS / Android open the link in the app
 * (applinks `/auth/magic*` in `/.well-known/apple-app-site-association`, the `autoVerify` intent
 * filter in apps/academorix/mobile app.json) and this page is never seen. Here it means the link was opened
 * on a computer or in a browser that skipped the app: say to open it on the phone, and offer the
 * app's own scheme as a button for in-app browsers that don't hand universal links over.
 *
 * The token is a credential: it is only placed in that button, never logged or sent to analytics,
 * the page is `noindex` and sends no Referer.
 */
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PlainShell } from "@/src/components/land/shell/plain-shell";
import { FlowHero } from "@/src/components/land/sections/flows/flow-hero";
import { MagicLinkOpen } from "@/src/components/auth/magic-link-open";
import {
  DEFAULT_LOCALE,
  copyLocale,
  isLocale,
  localePath,
  type CopyLocale,
} from "@/src/functions/i18n/locale.function";
import { fragmentLocation, websiteLinksInFragment } from "@/src/functions/fragment-links.function";

interface MagicLabels {
  eyebrow: string;
  title: string;
  body: string;
  open: string;
  opening: string;
  stillHere: string;
  missing: string;
}

const LABELS: Record<CopyLocale, MagicLabels> = {
  en: {
    eyebrow: "Sign-in link",
    title: "Open this link on your phone",
    body: "This link signs you in to the Academorix app. Open the email on the phone where the app is installed and tap the link there. It works once and expires after 15 minutes.",
    open: "Open in the Academorix app",
    opening: "Opening the app…",
    stillHere:
      "Nothing happened? Open this email on the phone where the app is installed, then press the button again.",
    missing: "This link is incomplete. Ask for a new one from the app's sign-in screen.",
  },
  ar: {
    eyebrow: "رابط تسجيل الدخول",
    title: "افتح هذا الرابط على هاتفك",
    body: "يسجّل هذا الرابط دخولك إلى تطبيق أكاديموريكس. افتح الرسالة على الهاتف المثبّت عليه التطبيق واضغط الرابط هناك. يعمل مرة واحدة وتنتهي صلاحيته بعد 15 دقيقة.",
    open: "افتح في تطبيق أكاديموريكس",
    opening: "جارٍ فتح التطبيق…",
    stillHere:
      "لم يحدث شيء؟ افتح هذه الرسالة على الهاتف المثبّت عليه التطبيق، ثم اضغط الزر مرة أخرى.",
    missing: "هذا الرابط غير مكتمل. اطلب رابطًا جديدًا من شاشة تسجيل الدخول في التطبيق.",
  },
  ru: {
    eyebrow: "Ссылка для входа",
    title: "Откройте эту ссылку на телефоне",
    body: "Эта ссылка выполняет вход в приложение Academorix. Откройте письмо на телефоне, где установлено приложение, и нажмите ссылку там. Она действует один раз и истекает через 15 минут.",
    open: "Открыть в приложении Academorix",
    opening: "Открываем приложение…",
    stillHere:
      "Ничего не произошло? Откройте это письмо на телефоне с установленным приложением и нажмите кнопку ещё раз.",
    missing: "Ссылка неполная. Запросите новую на экране входа в приложении.",
  },
};

type Params = { params: Promise<{ locale: string }> };
type Props = Params & { searchParams: Promise<{ token?: string | string[] }> };

const labelsFor = async (params: Params["params"]) => {
  const { locale } = await params;
  return LABELS[copyLocale(isLocale(locale) ? locale : DEFAULT_LOCALE)];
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
      // ACA-2990 (F20): with the switch on (OFF in production), an older `?token=` link gets ONE redirect to
      // the fragment form; the page then takes it out of the address bar (MagicLinkOpen). Nothing logs it.
      if (token && websiteLinksInFragment(process.env.NEXT_PUBLIC_LINKS_IN_FRAGMENT)) {
        const { locale } = await params;
        redirect(
          fragmentLocation(
            localePath("/auth/magic", isLocale(locale) ? locale : DEFAULT_LOCALE),
            token,
          ),
        );
      }
      // The fragment form's token is read in the browser only (MagicLinkOpen): the server never sees it.
      return (
        <FlowHero
          eyebrow={labels.eyebrow}
          illustration="security"
          lede={labels.body}
          title={labels.title}
          titleId="magic-title"
        >
          <PlainShell bare />
          <MagicLinkOpen
            missing={labels.missing}
            open={labels.open}
            opening={labels.opening}
            queryToken={token}
            stillHere={labels.stillHere}
          />
        </FlowHero>
      );
    },
  };
}
