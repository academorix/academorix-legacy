import { Section, Text } from "@react-email/components";

import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { color, font, radius } from "../tokens";

/**
 * A scheduled report (Reports & exports → Schedules). The reporting job builds these props
 * per recipient from `previewReportDigest` in @academorix/api — re-checking that the
 * recipient may still open the report — so every value arrives pre-formatted.
 * Sending waits on the Resend adapter (`ResendApiKey`, set by a human).
 */
export interface ReportDigestEmailProps {
  academy: Academy;
  recipientFirstName: string;
  reportTitle: string;
  /** "Downtown · Football · 2026-09-01 – 2026-09-28". */
  scopeLabel: string;
  /** "Every Monday at 07:00". */
  scheduleLabel: string;
  highlights: readonly { label: string; value: string; tone?: "danger" | "warning" }[];
  /** The first rows of the report's table, as display strings. */
  preview: { columns: readonly string[]; rows: readonly (readonly string[])[] };
  totalRows: number;
  reportUrl: string;
  /** Set when a CSV is attached (recipient holds `reports.export`). */
  attachmentName?: string | null;
  preferencesUrl: string;
  locale?: "en" | "ar";
}

const cell = {
  padding: "6px 8px",
  fontSize: 13,
  lineHeight: "18px",
  borderTop: `1px solid ${color.border}`,
} as const;

export default function ReportDigestEmail(p: ReportDigestEmailProps) {
  const more = p.totalRows - p.preview.rows.length;
  return (
    <Layout
      academy={p.academy}
      preview={`${p.reportTitle}: ${p.highlights.map((h) => `${h.label} ${h.value}`).join(" · ")}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: "Scheduled report", tone: "neutral" }}
    >
      <Title>{p.reportTitle}</Title>
      <Paragraph muted>
        Hi {p.recipientFirstName}, here is your report for {p.scopeLabel}.
      </Paragraph>
      {p.highlights.length ? (
        <Facts rows={p.highlights.map((h) => [h.label, h.value] as const)} />
      ) : null}
      {p.preview.rows.length ? (
        <Section
          style={{ margin: "16px 0 0", border: `1px solid ${color.border}`, borderRadius: radius }}
        >
          <table
            role="presentation"
            width="100%"
            cellPadding={0}
            cellSpacing={0}
            style={{ borderCollapse: "collapse" }}
          >
            <thead>
              <tr>
                {p.preview.columns.map((c, i) => (
                  <th
                    key={c}
                    align={i === 0 ? "left" : "right"}
                    style={{
                      padding: "8px",
                      fontFamily: font.display,
                      fontSize: 12,
                      letterSpacing: "0.04em",
                      textTransform: "uppercase",
                      color: color.muted,
                    }}
                  >
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.preview.rows.map((r, i) => (
                <tr key={i}>
                  {r.map((v, j) => (
                    <td
                      key={j}
                      align={j === 0 ? "left" : "right"}
                      style={{ ...cell, color: color.ink }}
                    >
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      ) : (
        <Paragraph muted>Nothing to report for this period.</Paragraph>
      )}
      {more > 0 ? (
        <Text style={{ margin: "8px 0 0", fontSize: 13, color: color.muted }}>
          And {more} more row{more === 1 ? "" : "s"} in the full report.
        </Text>
      ) : null}
      {p.attachmentName ? (
        <Text style={{ margin: "8px 0 0", fontSize: 13, color: color.muted }}>
          The full table is attached as {p.attachmentName}.
        </Text>
      ) : null}
      <Cta href={p.reportUrl}>Open the report</Cta>
      <Text style={{ margin: "8px 0 0", fontSize: 12, color: color.muted }}>
        {p.scheduleLabel}. Change or stop it under Reports &amp; exports → Schedules.
      </Text>
    </Layout>
  );
}

ReportDigestEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Reem",
  reportTitle: "Weekly attendance by team",
  scopeLabel: "All branches · 2026-09-01 – 2026-09-28",
  scheduleLabel: "Every Monday at 07:00",
  highlights: [
    { label: "Attendance", value: "88%" },
    { label: "Late", value: "7%" },
    { label: "No-shows", value: "6", tone: "warning" },
    { label: "At risk", value: "3", tone: "danger" },
  ],
  preview: {
    columns: ["Team", "Sessions", "Attendance", "No-shows"],
    rows: [
      ["U12 Girls", "8", "81%", "3"],
      ["U10 Boys", "8", "86%", "2"],
      ["Swim Squad", "12", "92%", "1"],
    ],
  },
  totalRows: 5,
  reportUrl: "https://console.academorix.com/reports/attendance?saved=srp_weekly_attendance",
  attachmentName: null,
  preferencesUrl: "https://console.academorix.com/settings/notifications",
} satisfies ReportDigestEmailProps;
