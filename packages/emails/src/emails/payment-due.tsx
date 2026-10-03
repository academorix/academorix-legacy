import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";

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
  locale?: "en" | "ar";
}

export default function PaymentDueEmail(p: PaymentDueEmailProps) {
  return (
    <Layout
      academy={p.academy}
      preview={`${p.amount} due on ${p.dueOn}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: "Payment due", tone: "neutral" }}
    >
      <Title>Invoice {p.invoiceNumber} is due soon</Title>
      <Paragraph>
        Hi {p.payerFirstName}, a friendly reminder that this invoice is due on {p.dueOn}.
      </Paragraph>
      <Facts
        rows={[
          ["Athlete", p.athleteName],
          ["Invoice", p.invoiceNumber],
          ["Amount due", p.amount],
          ["Due", p.dueOn],
        ]}
      />
      <Cta href={p.payUrl}>Pay {p.amount}</Cta>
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
