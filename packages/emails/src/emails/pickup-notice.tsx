import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";

export interface PickupNoticeEmailProps {
  academy: Academy;
  athleteName: string;
  /** Name as recorded on the authorised pickup list. */
  collectedBy: string;
  /** Pre-formatted local time. */
  at: string;
  location: string;
  /** Recorded by (staff display name). */
  recordedBy: string;
  url: string;
  preferencesUrl: string;
  locale?: "en" | "ar";
}

export default function PickupNoticeEmail(p: PickupNoticeEmailProps) {
  return (
    <Layout
      academy={p.academy}
      preview={`${p.athleteName} was collected by ${p.collectedBy} at ${p.at}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason="Safeguarding notices keep children safe and can't be turned off."
      eyebrow={{ label: "Safeguarding", tone: "warning" }}
    >
      <Title>{p.athleteName} was collected</Title>
      <Facts
        rows={[
          ["Collected by", p.collectedBy],
          ["Time", p.at],
          ["Where", p.location],
          ["Recorded by", p.recordedBy],
        ]}
      />
      <Paragraph muted>If you didn't expect this, call the academy straight away.</Paragraph>
      <Cta href={p.url}>View in the app</Cta>
    </Layout>
  );
}

PickupNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  athleteName: "Layla",
  collectedBy: "Khalid Al Mansoori (father)",
  at: "Mon 28 Sep, 18:42",
  location: "Aquatics centre, main gate",
  recordedBy: "Hessa, front desk",
  url: "https://console.academorix.com/notifications",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PickupNoticeEmailProps;
