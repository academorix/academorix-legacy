/**
 * `/pay/<token>` — the hosted invoice payment link (row 2.59, services/academorix/money/commerce/src/modules/commerce/actions/pay-links.action.ts).
 * A guardian without the app opens the emailed link and pays the amount due by card on the
 * academy's connected account. Invoice ids (`/pay/inv_…`) stay claimed by the app's universal
 * links; a pay-link token never starts with `inv_`, so it always lands here.
 *
 * The token is the credential: the page shows the academy, the invoice number and the amount —
 * no names, no lines — and its metadata never resolves it (generic title, `noindex`, no
 * Referer, the layout's brand card). A dead link (paid, void, expired, replaced) reads as one
 * "no longer valid" state. Settlement is the signed webhook; Stripe's `redirect_status` on the
 * return trip only chooses which message to show (`src/functions/pay/state.function.ts`: ready, declined, paid,
 * processing, gone, and an `error` view for a value it does not know).
 *
 * Board PayLinkPage: the plain public shell (logo, language, footer; `PlainShell`), one 520 px
 * column on one ground, the academy first, then the title, the invoice panel and the card step.
 */
import { initialsOf } from "@academorix/ui/names";

import { Eyebrow, Title } from "@/src/components/land/kit/base";
import { Cta } from "@/src/components/land/kit/cta";
import { PlainShell } from "@/src/components/land/shell/plain-shell";
import { joinRoute } from "@/src/components/join/join-route";
import {
  DEFAULT_LOCALE,
  copyLocale,
  intlTag,
  isLocale,
  localePath,
  type CopyLocale,
  type Locale,
} from "@/src/functions/i18n/locale.function";
import { formatPrice } from "@/src/constants/marketing/prices/money.constant";
import { resolvePayLink, type PayLinkView } from "@/src/functions/pay/api.function";
import { payState, redirectStatusOf } from "@/src/functions/pay/state.function";
import type { Metadata } from "next";

import { PayForm, type PayFormLabels } from "./pay-form";
import { PayNotice } from "./pay-notice";
import { BrandIllustration } from "@/src/components/site/spot-illustration";

interface PayLabels {
  eyebrow: string;
  title: string;
  metaBody: string;
  invoice: string;
  amountDue: string;
  dueOn: string;
  afterPaying: string;
  goneTitle: string;
  goneBody: string;
  paidTitle: string;
  paidBody: string;
  processingTitle: string;
  processingBody: string;
  errorTitle: string;
  errorBody: string;
  back: string;
  form: PayFormLabels;
}

const PAY_LABELS: Record<CopyLocale, PayLabels> = {
  en: {
    eyebrow: "Payment",
    title: "Pay your invoice",
    metaBody: "Pay an academy invoice securely by card.",
    invoice: "Invoice",
    amountDue: "Amount due",
    dueOn: "Due",
    afterPaying:
      "You pay this amount by card. Once your bank confirms it, the academy sees the invoice as paid.",
    goneTitle: "This payment link is no longer valid.",
    goneBody:
      "It may have been paid, cancelled or replaced by a newer link. Ask the academy for a new one.",
    paidTitle: "Payment received.",
    paidBody: "Thank you. The academy will see the invoice as paid in a moment.",
    processingTitle: "Payment processing.",
    processingBody: "Your bank is confirming the payment. The invoice updates once it clears.",
    errorTitle: "We couldn't read the result of this payment.",
    errorBody: "Check your email or ask the academy whether it went through before you pay again.",
    back: "Back to the invoice",
    form: {
      pay: "Pay {amount}",
      loading: "Loading secure card form",
      cardLabel: "Card payment",
      notSetUpTitle: "Card payments aren't set up for this link yet.",
      notSetUpBody: "Please contact the academy.",
      failed: "The payment didn't go through. Check the card details and try again.",
      confirmUnknown:
        "We could not confirm the payment. Check your connection, then reload this page to see its status.",
      loadFailedTitle: "We couldn't load the card form.",
      loadFailedBody:
        "Check your connection and try again. If it keeps happening, contact the academy.",
      retry: "Try again",
      secure: "Card details go straight to Stripe; the academy never sees them.",
    },
  },
  ar: {
    eyebrow: "الدفع",
    title: "ادفع فاتورتك",
    metaBody: "ادفع فاتورة الأكاديمية بأمان بالبطاقة.",
    invoice: "الفاتورة",
    amountDue: "المبلغ المستحق",
    dueOn: "تاريخ الاستحقاق",
    afterPaying: "تدفع هذا المبلغ بالبطاقة. وبعد أن يؤكده البنك، ترى الأكاديمية الفاتورة مدفوعة.",
    goneTitle: "رابط الدفع هذا لم يعد صالحًا.",
    goneBody: "ربما تم دفعه أو إلغاؤه أو استبداله برابط أحدث. اطلب رابطًا جديدًا من الأكاديمية.",
    paidTitle: "تم استلام الدفعة.",
    paidBody: "شكرًا لك. ستظهر الفاتورة مدفوعة لدى الأكاديمية خلال لحظات.",
    processingTitle: "الدفعة قيد المعالجة.",
    processingBody: "يؤكد البنك الدفعة الآن. تتحدّث الفاتورة فور اكتمالها.",
    errorTitle: "تعذّرت قراءة نتيجة هذه الدفعة.",
    errorBody: "راجع بريدك الإلكتروني أو اسأل الأكاديمية إن كانت الدفعة قد تمّت قبل أن تدفع مرة أخرى.",
    back: "العودة إلى الفاتورة",
    form: {
      pay: "ادفع {amount}",
      loading: "جارٍ تحميل نموذج البطاقة الآمن",
      cardLabel: "الدفع بالبطاقة",
      notSetUpTitle: "الدفع بالبطاقة غير مُعدّ لهذا الرابط بعد.",
      notSetUpBody: "يرجى التواصل مع الأكاديمية.",
      failed: "لم تتم عملية الدفع. تحقّق من بيانات البطاقة وحاول مرة أخرى.",
      confirmUnknown:
        "تعذّر تأكيد الدفعة. تحقّق من اتصالك بالإنترنت، ثم أعد تحميل هذه الصفحة لمعرفة حالتها.",
      loadFailedTitle: "تعذّر تحميل نموذج البطاقة.",
      loadFailedBody: "تحقّق من اتصالك بالإنترنت وحاول مرة أخرى. وإن تكرّر ذلك فتواصل مع الأكاديمية.",
      retry: "حاول مرة أخرى",
      secure: "تذهب بيانات البطاقة مباشرة إلى Stripe، ولا تراها الأكاديمية.",
    },
  },
  ru: {
    eyebrow: "Оплата",
    title: "Оплатите счёт",
    metaBody: "Безопасная оплата счёта академии картой.",
    invoice: "Счёт",
    amountDue: "К оплате",
    dueOn: "Срок оплаты",
    afterPaying:
      "Вы оплачиваете эту сумму картой. Когда банк подтвердит платёж, академия увидит счёт оплаченным.",
    goneTitle: "Эта ссылка для оплаты больше не действует.",
    goneBody:
      "Возможно, счёт уже оплачен, отменён или ссылка заменена новой. Попросите академию прислать новую.",
    paidTitle: "Оплата получена.",
    paidBody: "Спасибо. Академия увидит счёт оплаченным через несколько секунд.",
    processingTitle: "Платёж обрабатывается.",
    processingBody: "Банк подтверждает платёж. Счёт обновится, как только он пройдёт.",
    errorTitle: "Не удалось определить результат этого платежа.",
    errorBody: "Проверьте почту или спросите академию, прошёл ли платёж, прежде чем платить снова.",
    back: "Вернуться к счёту",
    form: {
      pay: "Оплатить {amount}",
      loading: "Загружаем защищённую форму карты",
      cardLabel: "Оплата картой",
      notSetUpTitle: "Оплата картой по этой ссылке пока не настроена.",
      notSetUpBody: "Свяжитесь с академией.",
      failed: "Платёж не прошёл. Проверьте данные карты и попробуйте ещё раз.",
      confirmUnknown:
        "Не удалось подтвердить платёж. Проверьте подключение к интернету, затем перезагрузите страницу, чтобы увидеть его статус.",
      loadFailedTitle: "Не удалось загрузить форму карты.",
      loadFailedBody:
        "Проверьте подключение к интернету и попробуйте ещё раз. Если это повторяется, свяжитесь с академией.",
      retry: "Повторить",
      secure: "Данные карты передаются напрямую в Stripe; академия их не видит.",
    },
  },
};

type Params = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

/** The academy, first on the page (board: crest, then the name). Nothing when the link is gone. */
function AcademyRow({ academy }: { academy: PayLinkView["academy"] }) {
  if (!academy.name && !academy.logoUrl) return null;
  return (
    <div className="pay-academy">
      {academy.logoUrl ? (
        <img
          alt=""
          className="pay-crest"
          height={32}
          referrerPolicy="no-referrer"
          src={academy.logoUrl}
          width={32}
        />
      ) : academy.name ? (
        <span aria-hidden="true" className="pay-crest">
          {initialsOf(academy.name)}
        </span>
      ) : null}
      {academy.name ? <b>{academy.name}</b> : null}
    </div>
  );
}

const openInApp = joinRoute("pay");

export function payRoute() {
  return {
    async generateMetadata({ params }: Pick<Params, "params">): Promise<Metadata> {
      const labels = PAY_LABELS[copyLocale(localeOf((await params).locale))];
      return {
        title: labels.title,
        description: labels.metaBody,
        robots: { index: false, follow: false },
        referrer: "no-referrer",
      };
    },
    async Page({ params, searchParams }: Params) {
      const { locale: raw, token } = await params;
      // `/pay/inv_…` is the app's invoice link (a universal link): here only without the app.
      if (token.startsWith("inv_")) return openInApp.Page({ params });
      const locale = localeOf(raw);
      const labels = PAY_LABELS[copyLocale(locale)];
      const returned = redirectStatusOf((await searchParams).redirect_status);
      const view = await resolvePayLink(token);
      const state = payState(returned, view !== null);
      // Day first ("26 Nov 2026", as drawn): English reads as en-GB here; Latin digits everywhere.
      const dateFmt = new Intl.DateTimeFormat(
        locale === "en" ? "en-GB-u-nu-latn" : intlTag(locale),
        { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" },
      );
      const amount = view ? formatPrice(view.amountDue) : "";
      return (
        <section aria-labelledby="pay-title" className="pay">
          <PlainShell />
          <div className="pay-col">
            {view ? <AcademyRow academy={view.academy} /> : null}
            <div className="pay-head">
              <Eyebrow>{labels.eyebrow}</Eyebrow>
              <Title as="h1" className="pay-t" id="pay-title" size="h1">
                {labels.title}
              </Title>
            </div>
            {state === "paid" ||
            state === "processing" ||
            state === "gone" ||
            state === "error" ||
            !view ? (
              // The link's end states replace the form: each carries its brand illustration (ui.md,
              // "Full-page states always carry a brand illustration"); the words carry the meaning.
              <div
                aria-hidden="true"
                className="pointer-events-none w-full max-w-[200px] select-none"
              >
                <BrandIllustration
                  name={
                    state === "paid"
                      ? "pennant-win"
                      : state === "processing"
                        ? "payment"
                        : state === "gone" || !view
                          ? "error"
                          : "payment"
                  }
                />
              </div>
            ) : null}
            {state === "paid" ? (
              <PayNotice tone="paid" title={labels.paidTitle}>
                {labels.paidBody}
              </PayNotice>
            ) : state === "processing" ? (
              <PayNotice tone="processing" title={labels.processingTitle}>
                {labels.processingBody}
              </PayNotice>
            ) : state === "gone" || !view ? (
              <PayNotice tone="gone" title={labels.goneTitle}>
                {labels.goneBody}
              </PayNotice>
            ) : state === "error" ? (
              <>
                <PayNotice tone="error" title={labels.errorTitle}>
                  {labels.errorBody}
                </PayNotice>
                <Cta
                  className="self-start"
                  href={localePath(`/pay/${token}`, locale)}
                  size="md"
                  track="pay.back"
                  variant="secondary"
                >
                  {labels.back}
                </Cta>
              </>
            ) : (
              <>
                <dl className="pay-sheet">
                  <div className="pay-kv">
                    <dt>{labels.invoice}</dt>
                    <dd>
                      <bdi>{view.invoiceNumber}</bdi>
                    </dd>
                  </div>
                  <div className="pay-kv">
                    <dt>{labels.amountDue}</dt>
                    <dd>
                      <bdi>{amount}</bdi>
                    </dd>
                  </div>
                  <div className="pay-kv">
                    <dt>{labels.dueOn}</dt>
                    <dd>
                      <bdi>{dateFmt.format(new Date(view.dueOn))}</bdi>
                    </dd>
                  </div>
                </dl>
                <p className="pay-note">{labels.afterPaying}</p>
                <PayForm
                  amountLabel={amount}
                  declined={state === "declined"}
                  labels={labels.form}
                  locale={locale}
                  token={token}
                />
              </>
            )}
          </div>
        </section>
      );
    },
  };
}
