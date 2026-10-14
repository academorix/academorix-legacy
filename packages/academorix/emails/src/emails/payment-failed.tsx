import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

export interface PaymentFailedEmailProps {
  academy: Academy;
  payerFirstName: string;
  invoiceNumber: string;
  athleteName: string;
  /** Pre-formatted with `formatMoney`. */
  amount: string;
  /** Provider-safe reason ("Card declined"), never raw processor output. */
  reason: string;
  /** When the membership pauses if unpaid (dunning). */
  pausesOn?: string | null;
  updateCardUrl: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PaymentFailedEmailProps) => `Action needed: payment for ${p.invoiceNumber} failed`,
    preview: (p: PaymentFailedEmailProps) => `We couldn't take ${p.amount} for ${p.invoiceNumber}`,
    mandatory:
      "Failed-payment notices are always sent so a membership is never paused without warning.",
    eyebrow: "Payment failed",
    title: "We couldn't take your payment",
    body: (p: PaymentFailedEmailProps) =>
      `Hi ${p.payerFirstName}, the payment for ${p.athleteName}'s invoice didn't go through. Nothing has changed yet — update your card or pay another way to keep the membership active.`,
    invoice: "Invoice",
    amount: "Amount",
    reason: "Reason",
    pauses: "Membership pauses on",
    cta: "Update payment",
  },
  ar: {
    subject: (p: PaymentFailedEmailProps) => `إجراء مطلوب: تعذّر دفع الفاتورة ${p.invoiceNumber}`,
    preview: (p: PaymentFailedEmailProps) => `تعذّر تحصيل ${p.amount} للفاتورة ${p.invoiceNumber}`,
    mandatory: "نرسل إشعارات تعذّر الدفع دائماً حتى لا يتوقف أي اشتراك دون تنبيه مسبق.",
    eyebrow: "تعذّر الدفع",
    title: "تعذّر تحصيل دفعتك",
    body: (p: PaymentFailedEmailProps) =>
      `مرحباً ${p.payerFirstName}، لم تكتمل دفعة فاتورة ${p.athleteName}. لم يتغير شيء بعد — حدّث بطاقتك أو ادفع بطريقة أخرى ليبقى الاشتراك فعّالاً.`,
    invoice: "الفاتورة",
    amount: "المبلغ",
    reason: "السبب",
    pauses: "يتوقف الاشتراك في",
    cta: "تحديث وسيلة الدفع",
  },
  ru: {
    subject: (p: PaymentFailedEmailProps) =>
      `Требуется действие: платёж для ${p.invoiceNumber} не прошёл`,
    preview: (p: PaymentFailedEmailProps) =>
      `Не удалось списать ${p.amount} для ${p.invoiceNumber}`,
    mandatory:
      "Уведомления о неуспешных платежах всегда отправляются, чтобы подписка не приостанавливалась без предупреждения.",
    eyebrow: "Платёж не прошёл",
    title: "Не удалось списать платёж",
    body: (p: PaymentFailedEmailProps) =>
      `Привет, ${p.payerFirstName}! Платёж для счета ${p.athleteName} не прошёл. Пока ничего не изменилось — обновите данные карты или оплатите другим способом, чтобы подписка оставалась активной.`,
    invoice: "Счёт",
    amount: "Сумма",
    reason: "Причина",
    pauses: "Подписка приостановится",
    cta: "Обновить способ оплаты",
  },
});

export const subject = (p: PaymentFailedEmailProps) => copy(p.locale).subject(p);

export default function PaymentFailedEmail(p: PaymentFailedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "danger" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.invoice, p.invoiceNumber],
          [t.amount, p.amount],
          [t.reason, p.reason],
          ...(p.pausesOn ? ([[t.pauses, p.pausesOn]] as const) : []),
        ]}
      />
      <Cta href={p.updateCardUrl} tone="danger">
        {t.cta}
      </Cta>
    </Layout>
  );
}

PaymentFailedEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  invoiceNumber: "INV-2026-0142",
  athleteName: "Adam",
  amount: "AED 450.00",
  reason: "Card declined",
  pausesOn: "8 Oct 2026",
  updateCardUrl: "https://console.academorix.com/pay/inv_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentFailedEmailProps;
