import { Section, Text } from "@react-email/components";

import { DARK_HOOK } from "../components/dark-mode";
import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, isRtl, type EmailLocale } from "../i18n";
import { color, font, radius } from "../tokens";

/**
 * A scheduled report (Reports & exports → Schedules). The reporting job builds these props
 * per recipient from `previewReportDigest` in @academorix/api — re-checking that the
 * recipient may still open the report — so every value arrives pre-formatted.
 * Sent by `notifications/wiring.ts` through the Resend adapter.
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
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Scheduled report",
    intro: (name: string, scope: string) => `Hi ${name}, here is your report for ${scope}.`,
    empty: "Nothing to report for this period.",
    more: (n: number) => `And ${n} more row${n === 1 ? "" : "s"} in the full report.`,
    attached: (file: string) => `The full table is attached as ${file}.`,
    cta: "Open the report",
    schedule: (label: string) => `${label}. Change or stop it under Reports & exports → Schedules.`,
  },
  ar: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "تقرير مجدول",
    intro: (name: string, scope: string) => `مرحباً ${name}، إليك تقريرك عن ${scope}.`,
    empty: "لا يوجد ما يُبلَّغ عنه في هذه الفترة.",
    more: (n: number) =>
      n === 1
        ? "وهناك صف إضافي واحد في التقرير الكامل."
        : `وهناك ${n} صفوف إضافية في التقرير الكامل.`,
    attached: (file: string) => `الجدول الكامل مرفق باسم ${file}.`,
    cta: "فتح التقرير",
    schedule: (label: string) => `${label}. غيّره أو أوقفه من التقارير والتصدير ← الجداول الزمنية.`,
  },
  ru: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Запланированный отчёт",
    intro: (name: string, scope: string) => `Привет, ${name}! Вот ваш отчёт по ${scope}.`,
    empty: "Нечего сообщать за этот период.",
    more: (n: number) => {
      const forms = ["строка", "строки", "строк"];
      const form =
        n % 10 === 1 && n % 100 !== 11
          ? forms[0]
          : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100)
            ? forms[1]
            : forms[2];
      return `И ещё ${n} ${form} в полном отчёте.`;
    },
    attached: (file: string) => `Полная таблица приложена как ${file}.`,
    cta: "Открыть отчёт",
    schedule: (label: string) =>
      `${label}. Измените или остановите его в Отчёты и экспорт → Расписания.`,
  },
});

export const subject = (p: ReportDigestEmailProps) => copy(p.locale).subject(p);

const cell = {
  padding: "6px 8px",
  fontSize: 13,
  lineHeight: "18px",
  borderTop: `1px solid ${color.border}`,
} as const;

const smallPrint = { margin: "8px 0 0", fontSize: 13, color: color.muted } as const;

export default function ReportDigestEmail(p: ReportDigestEmailProps) {
  const t = copy(p.locale);
  const rtl = isRtl(p.locale);
  const [first, rest] = rtl ? (["right", "left"] as const) : (["left", "right"] as const);
  const more = p.totalRows - p.preview.rows.length;
  return (
    <Layout
      academy={p.academy}
      preview={`${p.reportTitle}: ${p.highlights.map((h) => `${h.label} ${h.value}`).join(" · ")}`}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{p.reportTitle}</Title>
      <Paragraph muted>{t.intro(p.recipientFirstName, p.scopeLabel)}</Paragraph>
      {p.highlights.length ? (
        <Facts locale={p.locale} rows={p.highlights.map((h) => [h.label, h.value] as const)} />
      ) : null}
      {p.preview.rows.length ? (
        <Section
          className={DARK_HOOK.rule}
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
                    align={i === 0 ? first : rest}
                    className={DARK_HOOK.muted}
                    style={{
                      padding: "8px",
                      fontFamily: rtl ? font.arabic : font.display,
                      fontSize: 12,
                      letterSpacing: rtl ? 0 : "0.04em",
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
                      align={j === 0 ? first : rest}
                      className={`${DARK_HOOK.rule} ${DARK_HOOK.text}`}
                      style={{ ...cell, color: color.graphite }}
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
        <Paragraph muted>{t.empty}</Paragraph>
      )}
      {more > 0 ? (
        <Text className={DARK_HOOK.muted} style={smallPrint}>
          {t.more(more)}
        </Text>
      ) : null}
      {p.attachmentName ? (
        <Text className={DARK_HOOK.muted} style={smallPrint}>
          {t.attached(p.attachmentName)}
        </Text>
      ) : null}
      <Cta href={p.reportUrl}>{t.cta}</Cta>
      <Text className={DARK_HOOK.muted} style={{ ...smallPrint, fontSize: 12 }}>
        {t.schedule(p.scheduleLabel)}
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
