/**
 * `/join/<token>` — where a family invite email points (services/academy/people/invites.ts) and
 * the address staff share from the app (apps/mobile app/share-academy.tsx). With the app
 * installed, iOS / Android open the link in the app (applinks `/join/*` in
 * `/.well-known/apple-app-site-association`, the `autoVerify` intent filter in apps/mobile
 * app.json). Here it means the app isn't installed or the link was opened on a computer: say to
 * get the app and open the link on the phone, and offer the app's own scheme for in-app browsers
 * that don't hand universal links over.
 *
 * The same page answers the other app-only links when the app isn't there (row 11.21): an
 * invoice link `/pay/inv_…` (components/pay/pay-route.tsx hands it over) and a sign link
 * `/documents/sign/<id>` — both claimed for universal links and e-mailed on the site host.
 *
 * Preview rule (docs/SHARE-SURFACES.md): the page never resolves the token, so a crawler learns
 * nothing about the academy, the guardian or the child — generic title, the layout's brand card,
 * `noindex`, no Referer. The token is only placed in the app button.
 *
 * A family's referral link (`/join/<academy>?ref=<code>`, row 15.25) says a friend invited them
 * and shows the code to type in the app; the app button carries it too.
 */
import { normalizeReferralCode } from "@academorix/domain";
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

export type OpenInAppKind = "join" | "pay" | "sign";

/** The app route each kind opens (apps/mobile app/join, pay/[invoiceId], documents/sign/[id]). */
const APP_PATH: Record<OpenInAppKind, string> = {
  join: "join",
  pay: "pay",
  sign: "documents/sign",
};

const LABELS: Record<OpenInAppKind, Record<Locale, JoinLabels>> = {
  join: {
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
  },
  pay: {
    en: {
      eyebrow: "Payment",
      title: "Open this invoice in the Academorix app",
      body: "An academy has sent you an invoice on Academorix. Install the app, then open this link again on your phone to see and pay it.",
      open: "Open in the Academorix app",
    },
    ar: {
      eyebrow: "الدفع",
      title: "افتح هذه الفاتورة في تطبيق Academorix",
      body: "أرسلت إليك أكاديمية فاتورة على Academorix. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك لعرضها ودفعها.",
      open: "افتح في تطبيق Academorix",
    },
    ru: {
      eyebrow: "Оплата",
      title: "Откройте этот счёт в приложении Academorix",
      body: "Академия отправила вам счёт в Academorix. Установите приложение и снова откройте эту ссылку на телефоне, чтобы посмотреть и оплатить его.",
      open: "Открыть в приложении Academorix",
    },
  },
  sign: {
    en: {
      eyebrow: "Signature",
      title: "Open this document in the Academorix app",
      body: "An academy has asked you to sign a document on Academorix. Install the app, then open this link again on your phone to read and sign it.",
      open: "Open in the Academorix app",
    },
    ar: {
      eyebrow: "توقيع",
      title: "افتح هذا المستند في تطبيق Academorix",
      body: "طلبت منك أكاديمية توقيع مستند على Academorix. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك لقراءته وتوقيعه.",
      open: "افتح في تطبيق Academorix",
    },
    ru: {
      eyebrow: "Подпись",
      title: "Откройте этот документ в приложении Academorix",
      body: "Академия просит вас подписать документ в Academorix. Установите приложение и снова откройте эту ссылку на телефоне, чтобы прочитать и подписать его.",
      open: "Открыть в приложении Academorix",
    },
  },
};

// Invite tokens are `<tenantId>.<base64url>`; academy links carry a slug.
const TOKEN = /^[\w.-]{2,256}$/;

/** Row 15.25: shown when the join link carries a friend's referral code. */
const REFERRAL: Record<Locale, { title: string; body: string; code: string }> = {
  en: {
    title: "A friend invited you to their academy",
    body: "Install the Academorix app and open this link again on your phone, then request a place for your child. Once your family starts, you both get the academy's reward.",
    code: "Referral code",
  },
  ar: {
    title: "دعاك صديق إلى أكاديميته",
    body: "ثبّت تطبيق Academorix وافتح هذا الرابط مرة أخرى على هاتفك، ثم اطلب مكانًا لطفلك. عندما تبدأ عائلتك، تحصلان كلاكما على مكافأة الأكاديمية.",
    code: "رمز الإحالة",
  },
  ru: {
    title: "Друг пригласил вас в свою академию",
    body: "Установите приложение Academorix и снова откройте эту ссылку на телефоне, затем отправьте заявку на место для ребёнка. Когда ваша семья начнёт занятия, вы оба получите награду академии.",
    code: "Реферальный код",
  },
};

// The segment is `[token]` under /join and /pay, `[id]` under /documents/sign.
type Params = {
  params: Promise<{ locale: string; token?: string; id?: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

export function joinRoute(kind: OpenInAppKind = "join") {
  const byLocale = LABELS[kind];
  return {
    async generateMetadata({ params }: Params): Promise<Metadata> {
      const labels = byLocale[localeOf((await params).locale)];
      return {
        title: labels.title,
        description: labels.body,
        robots: { index: false, follow: false },
        referrer: "no-referrer",
      };
    },
    async Page({ params, searchParams }: Params) {
      const { locale: raw, token: t, id } = await params;
      const rawToken = t ?? id ?? "";
      const locale = localeOf(raw);
      const token = TOKEN.test(rawToken) ? rawToken : null;
      const rawRef = kind === "join" ? (await searchParams)?.ref : undefined;
      const ref = normalizeReferralCode(typeof rawRef === "string" ? rawRef : null);
      const labels = ref ? { ...byLocale[locale], ...REFERRAL[locale] } : byLocale[locale];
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
            {ref ? (
              <p className="flex flex-col gap-1">
                <span className="text-sm text-muted">{REFERRAL[locale].code}</span>
                <span dir="ltr" className="font-mono text-2xl font-semibold tracking-widest">
                  {ref}
                </span>
              </p>
            ) : null}
            <StoreBadges labels={settings.labels.store} locale={locale} />
            {token ? (
              <p>
                <a
                  href={`academorix://${APP_PATH[kind]}/${encodeURIComponent(token)}${ref ? `?ref=${ref}` : ""}`}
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
