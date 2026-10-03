import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";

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
  locale?: "en" | "ar";
}

export default function PaymentFailedEmail(p: PaymentFailedEmailProps) {
  return (
    <Layout
      academy={p.academy}
      preview={`We couldn't take ${p.amount} for ${p.invoiceNumber}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason="Failed-payment notices are always sent so a membership is never paused without warning."
      eyebrow={{ label: "Payment failed", tone: "danger" }}
    >
      <Title>We couldn't take your payment</Title>
      <Paragraph>
        Hi {p.payerFirstName}, the payment for {p.athleteName}'s invoice didn't go through. Nothing
        has changed yet — update your card or pay another way to keep the membership active.
      </Paragraph>
      <Facts
        rows={[
          ["Invoice", p.invoiceNumber],
          ["Amount", p.amount],
          ["Reason", p.reason],
          ...(p.pausesOn ? ([["Membership pauses on", p.pausesOn]] as [string, string][]) : []),
        ]}
      />
      <Cta href={p.updateCardUrl} tone="danger">
        Update payment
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
