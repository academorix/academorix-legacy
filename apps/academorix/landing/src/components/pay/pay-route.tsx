/**
 * `/pay#token=…` — the hosted invoice payment link (row 2.59, services/pay/commerce/src/modules/commerce/actions/pay-links.action.ts).
 * A guardian without the app opens the emailed link and pays the amount due by card on the
 * academy's connected account. Invoice ids (`/pay/inv_…`) stay claimed by the app's universal
 * links; a pay-link token never starts with `inv_`.
 *
 * ACA-2952 u5: the token rides the FRAGMENT, which no server, CDN log, Page Shield report, `Referer`
 * or link preview ever sees. The page is drawn in the browser (`PayOpen`: the fragment, then
 * `POST /api/pay/view` with the token in the body; the card step only after the address is clean).
 * An older `/pay/<token>` link gets ONE redirect to the fragment form (no-referrer, noindex; the
 * Stripe return's query is kept). The page shows the academy, the invoice number and the amount —
 * no names, no lines — and its metadata never resolves the token (generic title, `noindex`, no
 * Referer, the layout's brand card). A dead link (paid, void, expired, replaced) reads as one "no
 * longer valid" state. Settlement is the signed webhook; Stripe's `redirect_status` on the return
 * trip only chooses which message to show (`src/functions/pay/state.function.ts`).
 *
 * Board PayLinkPage: the plain public shell (logo, language, footer; `PlainShell`), one 520 px
 * column on one ground, the academy first, then the title, the invoice panel and the card step.
 */
import { redirect } from "next/navigation";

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
import type { Metadata } from "next";

import type { PayFormLabels } from "./pay-form";
import { PayOpen } from "./pay-open";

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
  params: Promise<{ locale: string; token?: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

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
      if (token?.startsWith("inv_")) return openInApp.Page({ params });
      const locale = localeOf(raw);
      // ACA-2952 u5: an older link's token in the path: ONE redirect to the fragment form. A Stripe
      // return trip's query (`redirect_status`, …) is kept; nothing logs the token.
      if (token) {
        const query = new URLSearchParams();
        for (const [k, v] of Object.entries(await searchParams))
          for (const one of Array.isArray(v) ? v : v === undefined ? [] : [v]) query.append(k, one);
        const q = query.toString();
        redirect(
          `${localePath("/pay", locale)}${q ? `?${q}` : ""}#${new URLSearchParams({ token }).toString()}`,
        );
      }
      const labels = PAY_LABELS[copyLocale(locale)];
      return (
        <section aria-labelledby="pay-title" className="pay">
          <PlainShell />
          <div className="pay-col">
            <PayOpen
              // Day first ("26 Nov 2026", as drawn): English reads as en-GB here; Latin digits everywhere.
              dateLocale={locale === "en" ? "en-GB-u-nu-latn" : intlTag(locale)}
              labels={labels}
              locale={locale}
              payPath={localePath("/pay", locale)}
            />
          </div>
        </section>
      );
    },
  };
}
