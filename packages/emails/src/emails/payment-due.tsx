import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

export interface PaymentDueEmailProps {
  academy: Academy;
  payerFirstName: string;
  invoiceNumber: string;
  athleteName: string;
  /** Pre-formatted with `formatMoney` (integer minor units upstream — never floats). */
  amount: string;
  dueOn: string;
  payUrl: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PaymentDueEmailProps) => `Invoice ${p.invoiceNumber} is due on ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} due on ${p.dueOn}`,
    eyebrow: "Payment due",
    title: (n: string) => `Invoice ${n} is due soon`,
    body: (p: PaymentDueEmailProps) =>
      `Hi ${p.payerFirstName}, a friendly reminder that this invoice is due on ${p.dueOn}.`,
    athlete: "Athlete",
    invoice: "Invoice",
    amount: "Amount due",
    due: "Due",
    cta: (amount: string) => `Pay ${amount}`,
  },
  ar: {
    subject: (p: PaymentDueEmailProps) => `تستحق الفاتورة ${p.invoiceNumber} في ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} مستحقة في ${p.dueOn}`,
    eyebrow: "دفعة مستحقة",
    title: (n: string) => `اقترب موعد استحقاق الفاتورة ${n}`,
    body: (p: PaymentDueEmailProps) =>
      `مرحباً ${p.payerFirstName}، نذكّرك بأن موعد استحقاق هذه الفاتورة هو ${p.dueOn}.`,
    athlete: "الرياضي",
    invoice: "الفاتورة",
    amount: "المبلغ المستحق",
    due: "تاريخ الاستحقاق",
    cta: (amount: string) => `ادفع ${amount}`,
  },
});

export const subject = (p: PaymentDueEmailProps) => copy(p.locale).subject(p);

export default function PaymentDueEmail(p: PaymentDueEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{t.title(p.invoiceNumber)}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.athlete, p.athleteName],
          [t.invoice, p.invoiceNumber],
          [t.amount, p.amount],
          [t.due, p.dueOn],
        ]}
      />
      <Cta href={p.payUrl}>{t.cta(p.amount)}</Cta>
    </Layout>
  );
}

PaymentDueEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  invoiceNumber: "INV-2026-0142",
  athleteName: "Adam Al Mansoori",
  amount: "AED 450.00",
  dueOn: "1 Oct 2026",
  payUrl: "https://console.academorix.com/pay/inv_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentDueEmailProps;
