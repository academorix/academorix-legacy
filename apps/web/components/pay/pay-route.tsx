/**
 * `/pay/<token>` — the hosted invoice payment link (row 2.59, services/money/commerce/pay-links.ts).
 * A guardian without the app opens the emailed link and pays the amount due by card on the
 * academy's connected account. Invoice ids (`/pay/inv_…`) stay claimed by the app's universal
 * links; a pay-link token never starts with `inv_`, so it always lands here.
 *
 * The token is the credential: the page shows the academy, the invoice number and the amount —
 * no names, no lines — and its metadata never resolves it (generic title, `noindex`, no
 * Referer, the layout's brand card). A dead link (paid, void, expired, replaced) reads as one
 * "no longer valid" state. Settlement is the signed webhook; Stripe's `redirect_status` on the
 * return trip only chooses which message to show.
 */
import { formatMoney } from "@academorix/domain";
import { Alert, Card } from "@heroui/react";
import type { Metadata } from "next";

import { joinRoute } from "@/components/join/join-route";
import { Display, Eyebrow } from "@/components/marketing/display";
import { SpeedBar } from "@/components/marketing/speed-bar";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/lib/i18n/locale";
import { resolvePayLink } from "@/lib/pay/api";

import { PayForm, type PayFormLabels } from "./pay-form";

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
  form: PayFormLabels;
}

const PAY_LABELS: Record<Locale, PayLabels> = {
  en: {
    eyebrow: "Payment",
    title: "Pay your invoice",
    metaBody: "Pay an academy invoice securely by card.",
    invoice: "Invoice",
    amountDue: "Amount due",
    dueOn: "Due",
    afterPaying:
      "You pay this amount by card. Once your bank confirms it, the academy sees the invoice as paid.",
    goneTitle: "This payment link is no longer valid",
    goneBody:
      "It may have been paid, cancelled or replaced by a newer link. Ask the academy for a new one.",
    paidTitle: "Payment received",
    paidBody: "Thank you. The academy will see the invoice as paid in a moment.",
    processingTitle: "Payment processing",
    processingBody: "Your bank is confirming the payment. The invoice updates once it clears.",
    form: {
      pay: "Pay {amount}",
      loading: "Loading secure card form",
      notSetUp: "Card payments aren't set up for this link yet. Please contact the academy.",
      failed: "The payment didn't go through. Check the card details and try again.",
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
    goneTitle: "رابط الدفع هذا لم يعد صالحًا",
    goneBody: "ربما تم دفعه أو إلغاؤه أو استبداله برابط أحدث. اطلب رابطًا جديدًا من الأكاديمية.",
    paidTitle: "تم استلام الدفعة",
    paidBody: "شكرًا لك. ستظهر الفاتورة مدفوعة لدى الأكاديمية خلال لحظات.",
    processingTitle: "الدفعة قيد المعالجة",
    processingBody: "يؤكد البنك الدفعة الآن. تتحدّث الفاتورة فور اكتمالها.",
    form: {
      pay: "ادفع {amount}",
      loading: "جارٍ تحميل نموذج البطاقة الآمن",
      notSetUp: "الدفع بالبطاقة غير مُعدّ لهذا الرابط بعد. يرجى التواصل مع الأكاديمية.",
      failed: "لم تتم عملية الدفع. تحقّق من بيانات البطاقة وحاول مرة أخرى.",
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
    goneTitle: "Эта ссылка для оплаты больше не действует",
    goneBody:
      "Возможно, счёт уже оплачен, отменён или ссылка заменена новой. Попросите академию прислать новую.",
    paidTitle: "Оплата получена",
    paidBody: "Спасибо. Академия увидит счёт оплаченным через несколько секунд.",
    processingTitle: "Платёж обрабатывается",
    processingBody: "Банк подтверждает платёж. Счёт обновится, как только он пройдёт.",
    form: {
      pay: "Оплатить {amount}",
      loading: "Загружаем защищённую форму карты",
      notSetUp: "Оплата картой по этой ссылке пока не настроена. Свяжитесь с академией.",
      failed: "Платёж не прошёл. Проверьте данные карты и попробуйте ещё раз.",
      secure: "Данные карты передаются напрямую в Stripe; академия их не видит.",
    },
  },
};

type Params = {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

const localeOf = (raw: string): Locale => (isLocale(raw) ? raw : DEFAULT_LOCALE);

function Notice({
  status,
  title,
  body,
}: {
  status: "success" | "accent" | "warning";
  title: string;
  body: string;
}) {
  return (
    <Alert status={status}>
      <Alert.Indicator />
      <Alert.Content>
        <Alert.Title>{title}</Alert.Title>
        <Alert.Description>{body}</Alert.Description>
      </Alert.Content>
    </Alert>
  );
}

const openInApp = joinRoute("pay");

export function payRoute() {
  return {
    async generateMetadata({ params }: Pick<Params, "params">): Promise<Metadata> {
      const labels = PAY_LABELS[localeOf((await params).locale)];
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
      const labels = PAY_LABELS[locale];
      const returned = (await searchParams).redirect_status;
      const view = returned ? null : await resolvePayLink(token);
      const dateFmt = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
      return (
        <section
          aria-labelledby="pay-title"
          className="px-4 pt-10 pb-16 sm:px-6 md:pt-16 md:pb-24 lg:px-10"
        >
          <div className="mx-auto flex max-w-xl flex-col gap-6">
            <p className="flex items-center gap-3">
              <SpeedBar className="h-6 w-3" />
              <Eyebrow>{labels.eyebrow}</Eyebrow>
            </p>
            <Display as="h1" id="pay-title" size="md">
              {labels.title}
            </Display>
            {returned === "succeeded" ? (
              <Notice status="success" title={labels.paidTitle} body={labels.paidBody} />
            ) : returned === "processing" ? (
              <Notice status="accent" title={labels.processingTitle} body={labels.processingBody} />
            ) : !view ? (
              <Notice status="warning" title={labels.goneTitle} body={labels.goneBody} />
            ) : (
              <Card>
                <Card.Header className="flex-row items-center gap-3">
                  {view.academy.logoUrl ? (
                    <img
                      alt=""
                      className="size-12 shrink-0 rounded-(--radius) object-contain"
                      height={48}
                      src={view.academy.logoUrl}
                      width={48}
                    />
                  ) : null}
                  <div className="flex flex-col gap-1">
                    {view.academy.name ? <Card.Title>{view.academy.name}</Card.Title> : null}
                    <Card.Description>
                      {labels.invoice} {view.invoiceNumber}
                    </Card.Description>
                  </div>
                </Card.Header>
                <Card.Content className="flex flex-col gap-6">
                  <dl className="grid grid-cols-2 gap-4">
                    <div>
                      <dt className="text-sm text-muted">{labels.amountDue}</dt>
                      <dd className="type-title tabular-nums">
                        {formatMoney(view.amountDue, locale)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-sm text-muted">{labels.dueOn}</dt>
                      <dd className="text-lg">{dateFmt.format(new Date(view.dueOn))}</dd>
                    </div>
                  </dl>
                  <p className="text-sm text-muted">{labels.afterPaying}</p>
                  <PayForm
                    amountLabel={formatMoney(view.amountDue, locale)}
                    labels={labels.form}
                    locale={locale}
                    token={token}
                  />
                </Card.Content>
              </Card>
            )}
          </div>
        </section>
      );
    },
  };
}
