/**
 * `/join#token=<token>` (ACA-2952: the token in the fragment, behind the server flag
 * `identity.appLinksInFragment`) or `/join/<token>` — where a family invite email points (services/academorix/people/src/modules/family_invites/actions/invites.action.ts) and
 * the address staff share from the app (apps/academorix/mobile app/share-academy.tsx). With the app
 * installed, iOS / Android open the link in the app (applinks `/join/*` in
 * `/.well-known/apple-app-site-association`, the `autoVerify` intent filter in apps/academorix/mobile
 * app.json). Here it means the app isn't installed or the link was opened on a computer: say to
 * get the app and open the link on the phone, and offer the app's own scheme for in-app browsers
 * that don't hand universal links over.
 *
 * The same page answers the other app-only links when the app isn't there (row 11.21): an
 * invoice link `/pay/inv_…` (src/components/pay/pay-route.tsx hands it over) and a sign link
 * `/documents/sign/<id>` — both claimed for universal links and e-mailed on the site host.
 *
 * Preview rule (apps/academorix/docs/src/internal/standards/share-surfaces.md): the page never resolves the token, so a crawler learns
 * nothing about the academy, the guardian or the child — generic title, the layout's brand card,
 * `noindex`, no Referer. The token is only placed in the app button.
 *
 * A family's referral link (`/join/<academy>?ref=<code>`, row 15.25) says a friend invited them
 * and shows the code to type in the app; the app button carries it too.
 */
import type { BrandIllustrationName } from "@academorix/brand/illustrations";
import { normalizeReferralCode } from "@academorix/domain";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { PlainShell } from "@/src/components/land/shell/plain-shell";
import { FlowHero, FlowLabel } from "@/src/components/land/sections/flows/flow-hero";
import { OpenInApp } from "@/src/components/land/sections/flows/open-in-app";
import { FlowStoreBadges } from "@/src/components/land/sections/flows/store-badges";
import { JoinOpen } from "@/src/components/join/join-open";
import {
  DEFAULT_LOCALE,
  copyLocale,
  isLocale,
  localePath,
  type CopyLocale,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import {
  FRAGMENT_JOIN_TOKEN,
  fragmentLocation,
  websiteLinksInFragment,
} from "@/src/functions/fragment-links.function";
import { getSiteSettings } from "@/src/constants/marketing/content";

interface JoinLabels {
  eyebrow: string;
  title: string;
  body: string;
  open: string;
  /** In the button while the app opens, and one sentence if the app did not take over. */
  opening: string;
  stillHere: string;
  /** The link has no usable token (cut off in a mail client): said instead of a dead page. */
  missing: string;
}

export type OpenInAppKind = "join" | "pay" | "sign";

/** The app route each kind opens (apps/academorix/mobile app/join, pay/[invoiceId], documents/sign/[id]). */
const APP_PATH: Record<OpenInAppKind, string> = {
  join: "join",
  pay: "pay",
  sign: "documents/sign",
};

/** The brand drawing beside each kind's words. */
const ART: Record<OpenInAppKind, BrandIllustrationName> = {
  join: "welcome-family",
  pay: "payment",
  sign: "signed-document",
};

const LABELS: Record<OpenInAppKind, Record<CopyLocale, JoinLabels>> = {
  join: {
    en: {
      eyebrow: "Invitation",
      title: "Open this invitation in the Academorix app",
      body: "You've been invited to join an academy on Academorix. Install the app, then open this link again on your phone.",
      open: "Open in the Academorix app",
      opening: "Opening the app…",
      stillHere: "Nothing happened? Install the app first, then press the button again.",
      missing: "This link is incomplete. Ask the academy for a new invitation.",
    },
    ar: {
      eyebrow: "دعوة",
      title: "افتح هذه الدعوة في تطبيق أكاديموريكس",
      body: "تمت دعوتك للانضمام إلى أكاديمية على أكاديموريكس. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك.",
      open: "افتح في تطبيق أكاديموريكس",
      opening: "جارٍ فتح التطبيق…",
      stillHere: "لم يحدث شيء؟ ثبّت التطبيق أولًا، ثم اضغط الزر مرة أخرى.",
      missing: "هذا الرابط غير مكتمل. اطلب من الأكاديمية دعوة جديدة.",
    },
    ru: {
      eyebrow: "Приглашение",
      title: "Откройте это приглашение в приложении Academorix",
      body: "Вас пригласили в академию на Academorix. Установите приложение и снова откройте эту ссылку на телефоне.",
      open: "Открыть в приложении Academorix",
      opening: "Открываем приложение…",
      stillHere:
        "Ничего не произошло? Сначала установите приложение, затем нажмите кнопку ещё раз.",
      missing: "Ссылка неполная. Попросите академию прислать новое приглашение.",
    },
  },
  pay: {
    en: {
      eyebrow: "Payment",
      title: "Open this invoice in the Academorix app",
      body: "An academy has sent you an invoice on Academorix. Install the app, then open this link again on your phone to see and pay it.",
      open: "Open in the Academorix app",
      opening: "Opening the app…",
      stillHere: "Nothing happened? Install the app first, then press the button again.",
      missing: "This link is incomplete. Ask the academy to send the invoice again.",
    },
    ar: {
      eyebrow: "الدفع",
      title: "افتح هذه الفاتورة في تطبيق أكاديموريكس",
      body: "أرسلت إليك أكاديمية فاتورة على أكاديموريكس. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك لعرضها ودفعها.",
      open: "افتح في تطبيق أكاديموريكس",
      opening: "جارٍ فتح التطبيق…",
      stillHere: "لم يحدث شيء؟ ثبّت التطبيق أولًا، ثم اضغط الزر مرة أخرى.",
      missing: "هذا الرابط غير مكتمل. اطلب من الأكاديمية إرسال الفاتورة مرة أخرى.",
    },
    ru: {
      eyebrow: "Оплата",
      title: "Откройте этот счёт в приложении Academorix",
      body: "Академия отправила вам счёт в Academorix. Установите приложение и снова откройте эту ссылку на телефоне, чтобы посмотреть и оплатить его.",
      open: "Открыть в приложении Academorix",
      opening: "Открываем приложение…",
      stillHere:
        "Ничего не произошло? Сначала установите приложение, затем нажмите кнопку ещё раз.",
      missing: "Ссылка неполная. Попросите академию отправить счёт ещё раз.",
    },
  },
  sign: {
    en: {
      eyebrow: "Signature",
      title: "Open this document in the Academorix app",
      body: "An academy has asked you to sign a document on Academorix. Install the app, then open this link again on your phone to read and sign it.",
      open: "Open in the Academorix app",
      opening: "Opening the app…",
      stillHere: "Nothing happened? Install the app first, then press the button again.",
      missing: "This link is incomplete. Ask the academy to send the document again.",
    },
    ar: {
      eyebrow: "توقيع",
      title: "افتح هذا المستند في تطبيق أكاديموريكس",
      body: "طلبت منك أكاديمية توقيع مستند على أكاديموريكس. ثبّت التطبيق، ثم افتح هذا الرابط مرة أخرى على هاتفك لقراءته وتوقيعه.",
      open: "افتح في تطبيق أكاديموريكس",
      opening: "جارٍ فتح التطبيق…",
      stillHere: "لم يحدث شيء؟ ثبّت التطبيق أولًا، ثم اضغط الزر مرة أخرى.",
      missing: "هذا الرابط غير مكتمل. اطلب من الأكاديمية إرسال المستند مرة أخرى.",
    },
    ru: {
      eyebrow: "Подпись",
      title: "Откройте этот документ в приложении Academorix",
      body: "Академия просит вас подписать документ в Academorix. Установите приложение и снова откройте эту ссылку на телефоне, чтобы прочитать и подписать его.",
      open: "Открыть в приложении Academorix",
      opening: "Открываем приложение…",
      stillHere:
        "Ничего не произошло? Сначала установите приложение, затем нажмите кнопку ещё раз.",
      missing: "Ссылка неполная. Попросите академию отправить документ ещё раз.",
    },
  },
};

// Invite tokens are `<tenantId>.<base64url>`; academy links carry a slug.
const TOKEN = /^[\w.-]{2,256}$/;

/** Row 15.25: shown when the join link carries a friend's referral code. */
const REFERRAL: Record<CopyLocale, { title: string; body: string; code: string }> = {
  en: {
    title: "A friend invited you to their academy",
    body: "Install the Academorix app and open this link again on your phone, then request a place for your child. Once your family starts, you both get the academy's reward.",
    code: "Referral code",
  },
  ar: {
    title: "دعاك صديق إلى أكاديميته",
    body: "ثبّت تطبيق أكاديموريكس وافتح هذا الرابط مرة أخرى على هاتفك، ثم اطلب مكانًا لطفلك. عندما تبدأ عائلتك، تحصلان كلاكما على مكافأة الأكاديمية.",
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
      const labels = byLocale[copyLocale(localeOf((await params).locale))];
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
      // ACA-2952: the bare `/join` page is the fragment form (`/join#token=…`): the token is read in the
      // browser only (JoinOpen), so the server shows the invitation's words and the button finds it.
      const fragmentForm = kind === "join" && !rawToken;
      const rawRef = kind === "join" ? (await searchParams)?.ref : undefined;
      const ref = normalizeReferralCode(typeof rawRef === "string" ? rawRef : null);
      // ACA-2990 (F20): with the switch on (OFF in production), an older `/join/<token>` link gets ONE
      // redirect to `/join#token=…`; the page then takes the fragment out of the address bar (JoinOpen).
      // A friend's referral code is not a credential and stays a query value. Nothing logs the token.
      if (
        kind === "join" &&
        token &&
        FRAGMENT_JOIN_TOKEN.test(token) &&
        websiteLinksInFragment(process.env.NEXT_PUBLIC_LINKS_IN_FRAGMENT)
      )
        redirect(fragmentLocation(localePath("/join", locale), token, ref ? { ref } : {}));
      const copy = copyLocale(locale);
      const labels = ref ? { ...byLocale[copy], ...REFERRAL[copy] } : byLocale[copy];
      const settings = await getSiteSettings(locale);
      return (
        <FlowHero
          eyebrow={labels.eyebrow}
          illustration={token || fragmentForm ? ART[kind] : "error"}
          lede={token || fragmentForm ? labels.body : labels.missing}
          title={labels.title}
          titleId="join-title"
        >
          <PlainShell bare />
          {ref ? (
            <div className="flex flex-col gap-1.5">
              <FlowLabel>{REFERRAL[copyLocale(locale)].code}</FlowLabel>
              <span
                className="w-fit rounded-(--radius) bg-surface-secondary px-3 py-1.5 font-mono text-2xl font-semibold tracking-widest tabular-nums"
                dir="ltr"
              >
                {ref}
              </span>
            </div>
          ) : null}
          <FlowStoreBadges
            inReview={settings.land.status.review}
            labels={settings.labels.store}
            locale={locale}
            newTabLabel={settings.labels.library.opensInNewTab}
          />
          {fragmentForm ? (
            <JoinOpen
              missing={labels.missing}
              open={labels.open}
              opening={labels.opening}
              refCode={ref}
              stillHere={labels.stillHere}
            />
          ) : null}
          {token ? (
            <OpenInApp
              opening={labels.opening}
              stillHere={labels.stillHere}
              href={`academorix://${APP_PATH[kind]}/${encodeURIComponent(token)}${ref ? `?ref=${ref}` : ""}`}
            >
              {labels.open}
            </OpenInApp>
          ) : null}
        </FlowHero>
      );
    },
  };
}
