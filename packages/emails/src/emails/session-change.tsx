import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";

export interface SessionChangeEmailProps {
  academy: Academy;
  change: "moved" | "cancelled";
  athleteName: string;
  sessionTitle: string;
  /** Pre-formatted in the recipient's timezone and locale. */
  when: string;
  previousWhen?: string | null;
  venue: string;
  reason?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: "en" | "ar";
}

export default function SessionChangeEmail(p: SessionChangeEmailProps) {
  const cancelled = p.change === "cancelled";
  const heading = cancelled ? `${p.sessionTitle} is cancelled` : `${p.sessionTitle} has moved`;
  const rows: [string, string][] = [
    ["Athlete", p.athleteName],
    [cancelled ? "Was" : "New time", p.when],
    ...(p.previousWhen && !cancelled ? ([["Was", p.previousWhen]] as [string, string][]) : []),
    ["Venue", p.venue],
    ...(p.reason ? ([["Reason", p.reason]] as [string, string][]) : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={heading}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{
        label: cancelled ? "Cancelled" : "Schedule change",
        tone: cancelled ? "danger" : "warning",
      }}
    >
      <Title>{heading}</Title>
      <Paragraph>
        {cancelled
          ? `There's no session for ${p.athleteName} at this time. Any make-up credit will appear in the app.`
          : `Please check the new details for ${p.athleteName}.`}
      </Paragraph>
      <Facts rows={rows} />
      <Cta href={p.url}>{cancelled ? "View schedule" : "Confirm attendance"}</Cta>
    </Layout>
  );
}

SessionChangeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  change: "moved",
  athleteName: "Adam",
  sessionTitle: "U10 Boys training",
  when: "Sat 3 Oct, 10:00–11:30",
  previousWhen: "Sat 3 Oct, 09:30–11:00",
  venue: "Pitch 3, Al Barsha",
  url: "https://console.academorix.com/events/evt_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies SessionChangeEmailProps;
