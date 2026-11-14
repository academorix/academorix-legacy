import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Money in: a payment received, a refund decided, or wallet credit added. Amounts arrive
 * formatted (`formatMoney` over integer minor units upstream).
 */
export interface PaymentReceiptEmailProps {
  academy: Academy;
  payerFirstName: string;
  kind: "payment" | "refund_approved" | "refund_declined" | "wallet_credit";
  amount: string;
  /** A part payment: what is still owed on the invoice after it (pre-formatted); null = paid in full. */
  balance?: string | null;
  /** Invoice number (payment), refund / credit reference. */
  reference?: string | null;
  athleteName?: string | null;
  /** Pre-formatted date. */
  on?: string | null;
  /** Credit reason or a refund decision note (staff-written, shown as is). */
  note?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Kind = PaymentReceiptEmailProps["kind"];

const copy = bilingual({
  en: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Receipt: ${p.amount}${p.reference ? ` for ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Your refund of ${p.amount} is approved`,
      refund_declined: (p: PaymentReceiptEmailProps) => `Update on your refund of ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `${p.amount} credit added to your account`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "Receipt",
      refund_approved: "Refund",
      refund_declined: "Refund",
      wallet_credit: "Credit",
    } satisfies Record<Kind, string>,
    title: {
      payment: "Thanks — payment received",
      refund_approved: "Your refund is approved",
      refund_declined: "Your refund wasn't approved",
      wallet_credit: "Credit added to your account",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) =>
        `Hi ${n}, we've received your payment. Keep this email as your receipt.`,
      refund_approved: (n: string) =>
        `Hi ${n}, your refund is approved. It usually reaches your card within 5–10 working days.`,
      refund_declined: (n: string) =>
        `Hi ${n}, the academy reviewed your refund request and couldn't approve it. Contact them if you have questions.`,
      wallet_credit: (n: string) =>
        `Hi ${n}, credit was added to your account. It's used automatically on your next invoice.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "Amount",
    balance: "Balance left",
    reference: "Reference",
    athlete: "Athlete",
    date: "Date",
    note: "Note",
    cta: "View billing",
  },
  ar: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `إيصال: ${p.amount}${p.reference ? ` للفاتورة ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `تمت الموافقة على استرداد ${p.amount}`,
      refund_declined: (p: PaymentReceiptEmailProps) => `تحديث بشأن طلب استرداد ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `أُضيف رصيد بقيمة ${p.amount} إلى حسابك`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "إيصال",
      refund_approved: "استرداد",
      refund_declined: "استرداد",
      wallet_credit: "رصيد",
    } satisfies Record<Kind, string>,
    title: {
      payment: "شكراً — استلمنا دفعتك",
      refund_approved: "تمت الموافقة على الاسترداد",
      refund_declined: "لم تتم الموافقة على الاسترداد",
      wallet_credit: "أُضيف رصيد إلى حسابك",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) => `مرحباً ${n}، استلمنا دفعتك. احتفظ بهذه الرسالة إيصالاً.`,
      refund_approved: (n: string) =>
        `مرحباً ${n}، تمت الموافقة على الاسترداد. يصل عادةً إلى بطاقتك خلال 5 إلى 10 أيام عمل.`,
      refund_declined: (n: string) =>
        `مرحباً ${n}، راجعت الأكاديمية طلب الاسترداد ولم تتمكن من الموافقة عليه. تواصل معها إن كانت لديك أسئلة.`,
      wallet_credit: (n: string) =>
        `مرحباً ${n}، أُضيف رصيد إلى حسابك وسيُستخدم تلقائياً في فاتورتك القادمة.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "المبلغ",
    balance: "الرصيد المتبقي",
    reference: "المرجع",
    athlete: "الرياضي",
    date: "التاريخ",
    note: "ملاحظة",
    cta: "عرض الفواتير",
  },
  ru: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Квитанция: ${p.amount}${p.reference ? ` для ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Ваш возврат ${p.amount} одобрен`,
      refund_declined: (p: PaymentReceiptEmailProps) => `Обновление по вашему возврату ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `${p.amount} зачислено на ваш счёт`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "Квитанция",
      refund_approved: "Возврат",
      refund_declined: "Возврат",
      wallet_credit: "Кредит",
    } satisfies Record<Kind, string>,
    title: {
      payment: "Спасибо — платёж получен",
      refund_approved: "Возврат одобрен",
      refund_declined: "Возврат не одобрен",
      wallet_credit: "Кредит зачислен на ваш счёт",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) =>
        `Привет, ${n}! Мы получили ваш платёж. Сохраните это письмо как квитанцию.`,
      refund_approved: (n: string) =>
        `Привет, ${n}! Ваш возврат одобрен. Обычно он зачисляется на вашу карту в течение 5–10 рабочих дней.`,
      refund_declined: (n: string) =>
        `Привет, ${n}! Академия рассмотрела ваш запрос на возврат и не смогла его одобрить. Свяжитесь с ней, если у вас есть вопросы.`,
      wallet_credit: (n: string) =>
        `Привет, ${n}! Кредит зачислен на ваш счёт и будет автоматически использован для следующего счёта.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "Сумма",
    balance: "Остаток к оплате",
    reference: "Референс",
    athlete: "Спортсмен",
    date: "Дата",
    note: "Примечание",
    cta: "Открыть счета",
  },
});

export const subject = (p: PaymentReceiptEmailProps) => copy(p.locale).subject[p.kind](p);

export default function PaymentReceiptEmail(p: PaymentReceiptEmailProps) {
  const t = copy(p.locale);
  const rows: (readonly [string, string])[] = [
    [t.amount, p.amount],
    ...(p.balance ? [[t.balance, p.balance] as const] : []),
    ...(p.reference ? [[t.reference, p.reference] as const] : []),
    ...(p.athleteName ? [[t.athlete, p.athleteName] as const] : []),
    ...(p.on ? [[t.date, p.on] as const] : []),
    ...(p.note ? [[t.note, p.note] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={subject(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{
        label: t.eyebrow[p.kind],
        tone: p.kind === "refund_declined" ? "warning" : "success",
      }}
    >
      <Title>{t.title[p.kind]}</Title>
      <Paragraph>{t.body[p.kind](p.payerFirstName)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

PaymentReceiptEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  kind: "payment",
  amount: "AED 450.00",
  reference: "INV-2026-0142",
  athleteName: "Adam Al Mansoori",
  on: "1 Oct 2026",
  url: "https://console.academorix.com/billing",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentReceiptEmailProps;
