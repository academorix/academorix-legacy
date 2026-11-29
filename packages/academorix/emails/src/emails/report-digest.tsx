import { Section, Text } from "../react/react-email";

import { DARK_HOOK } from "../components/dark-mode";
import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, isRtl, type EmailLocale } from "../core/i18n";
import { color, font, radius } from "../core/tokens";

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
  hi: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "निर्धारित रिपोर्ट",
    intro: (name: string, scope: string) => `नमस्ते ${name}, ${scope} के लिए आपकी रिपोर्ट यह है।`,
    empty: "इस अवधि के लिए कुछ भी रिपोर्ट करने को नहीं है।",
    more: (n: number) => `और पूरी रिपोर्ट में ${n} और पंक्तियाँ हैं।`,
    attached: (file: string) => `पूरी तालिका ${file} के रूप में संलग्न है।`,
    cta: "रिपोर्ट खोलें",
    schedule: (label: string) => `${label}। इसे रिपोर्ट और एक्सपोर्ट → शेड्यूल में बदलें या बंद करें।`,
  },
  ur: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "طے شدہ رپورٹ",
    intro: (name: string, scope: string) =>
      `السلام علیکم ${name}، ${scope} کے لیے آپ کی رپورٹ یہ ہے۔`,
    empty: "اس مدت کے لیے رپورٹ کرنے کو کچھ نہیں۔",
    more: (n: number) => `اور مکمل رپورٹ میں مزید ${n} قطاریں ہیں۔`,
    attached: (file: string) => `مکمل جدول ${file} کے طور پر منسلک ہے۔`,
    cta: "رپورٹ کھولیں",
    schedule: (label: string) =>
      `${label}۔ اسے رپورٹس اور ایکسپورٹس ← شیڈولز میں تبدیل یا بند کریں۔`,
  },
  bn: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "নির্ধারিত রিপোর্ট",
    intro: (name: string, scope: string) => `নমস্কার ${name}, ${scope}-এর জন্য আপনার রিপোর্ট এখানে।`,
    empty: "এই সময়ের জন্য জানানোর মতো কিছু নেই।",
    more: (n: number) => `আর পূর্ণ রিপোর্টে আরও ${n}টি সারি আছে।`,
    attached: (file: string) => `পূর্ণ টেবিলটি ${file} হিসেবে সংযুক্ত।`,
    cta: "রিপোর্ট খুলুন",
    schedule: (label: string) => `${label}। রিপোর্ট ও এক্সপোর্ট → শিডিউল থেকে এটি বদলান বা বন্ধ করুন।`,
  },
  ml: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "ഷെഡ്യൂൾ ചെയ്ത റിപ്പോർട്ട്",
    intro: (name: string, scope: string) => `നമസ്കാരം ${name}, ${scope}-നുള്ള നിങ്ങളുടെ റിപ്പോർട്ട് ഇതാ.`,
    empty: "ഈ കാലയളവിൽ റിപ്പോർട്ട് ചെയ്യാൻ ഒന്നുമില്ല.",
    more: (n: number) => `പൂർണ്ണ റിപ്പോർട്ടിൽ ${n} വരികൾ കൂടിയുണ്ട്.`,
    attached: (file: string) => `പൂർണ്ണ പട്ടിക ${file} ആയി ചേർത്തിട്ടുണ്ട്.`,
    cta: "റിപ്പോർട്ട് തുറക്കുക",
    schedule: (label: string) =>
      `${label}. റിപ്പോർട്ടുകളും എക്സ്പോർട്ടുകളും → ഷെഡ്യൂളുകൾ എന്നതിൽ ഇത് മാറ്റുകയോ നിർത്തുകയോ ചെയ്യാം.`,
  },
  fil: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Naka-iskedyul na report",
    intro: (name: string, scope: string) =>
      `Kumusta, ${name}! Narito ang iyong report para sa ${scope}.`,
    empty: "Walang maire-report para sa panahong ito.",
    more: (n: number) => `At ${n} pang row sa buong report.`,
    attached: (file: string) => `Naka-attach ang buong table bilang ${file}.`,
    cta: "Buksan ang report",
    schedule: (label: string) => `${label}. Baguhin o itigil ito sa Reports & exports → Schedules.`,
  },
  fa: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "گزارش زمان‌بندی‌شده",
    intro: (name: string, scope: string) => `سلام ${name}، گزارش شما برای ${scope} اینجاست.`,
    empty: "برای این دوره موردی برای گزارش نیست.",
    more: (n: number) => `و ${n} ردیف دیگر در گزارش کامل.`,
    attached: (file: string) => `جدول کامل با نام ${file} پیوست شده است.`,
    cta: "باز کردن گزارش",
    schedule: (label: string) =>
      `${label}. آن را در گزارش‌ها و خروجی‌ها ← زمان‌بندی‌ها تغییر دهید یا متوقف کنید.`,
  },
  "zh-Hans": {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "定时报告",
    intro: (name: string, scope: string) => `${name}，你好：这是你的 ${scope} 报告。`,
    empty: "本期没有需要报告的内容。",
    more: (n: number) => `完整报告中还有 ${n} 行。`,
    attached: (file: string) => `完整表格已作为 ${file} 附上。`,
    cta: "打开报告",
    schedule: (label: string) => `${label}。可在“报告与导出 → 计划”中修改或停止。`,
  },
  fr: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Rapport planifié",
    intro: (name: string, scope: string) => `Bonjour ${name}, voici votre rapport pour ${scope}.`,
    empty: "Rien à signaler pour cette période.",
    more: (n: number) => `Et ${n} ligne${n === 1 ? "" : "s"} de plus dans le rapport complet.`,
    attached: (file: string) => `Le tableau complet est joint : ${file}.`,
    cta: "Ouvrir le rapport",
    schedule: (label: string) =>
      `${label}. Modifiez-le ou arrêtez-le dans Rapports et exports → Planifications.`,
  },
  es: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Informe programado",
    intro: (name: string, scope: string) => `Hola, ${name}: aquí tienes tu informe de ${scope}.`,
    empty: "No hay nada que informar en este periodo.",
    more: (n: number) => `Y ${n} fila${n === 1 ? "" : "s"} más en el informe completo.`,
    attached: (file: string) => `La tabla completa va adjunta como ${file}.`,
    cta: "Abrir el informe",
    schedule: (label: string) =>
      `${label}. Cámbialo o detenlo en Informes y exportaciones → Programaciones.`,
  },
  "pt-BR": {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Relatório agendado",
    intro: (name: string, scope: string) => `Olá, ${name}! Aqui está seu relatório de ${scope}.`,
    empty: "Nada a relatar neste período.",
    more: (n: number) => `E mais ${n} linha${n === 1 ? "" : "s"} no relatório completo.`,
    attached: (file: string) => `A tabela completa está anexada como ${file}.`,
    cta: "Abrir o relatório",
    schedule: (label: string) =>
      `${label}. Altere ou interrompa em Relatórios e exportações → Agendamentos.`,
  },
  de: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Geplanter Bericht",
    intro: (name: string, scope: string) => `Hallo ${name}, hier ist Ihr Bericht für ${scope}.`,
    empty: "Für diesen Zeitraum gibt es nichts zu berichten.",
    more: (n: number) => `Und ${n} weitere Zeile${n === 1 ? "" : "n"} im vollständigen Bericht.`,
    attached: (file: string) => `Die vollständige Tabelle ist als ${file} angehängt.`,
    cta: "Bericht öffnen",
    schedule: (label: string) =>
      `${label}. Ändern oder beenden Sie ihn unter Berichte & Exporte → Zeitpläne.`,
  },
  tr: {
    subject: (p: ReportDigestEmailProps) => `${p.reportTitle} · ${p.academy.name}`,
    eyebrow: "Planlı rapor",
    intro: (name: string, scope: string) => `Merhaba ${name}, ${scope} için raporunuz burada.`,
    empty: "Bu dönem için raporlanacak bir şey yok.",
    more: (n: number) => `Ve tam raporda ${n} satır daha.`,
    attached: (file: string) => `Tablonun tamamı ${file} olarak ekte.`,
    cta: "Raporu aç",
    schedule: (label: string) =>
      `${label}. Bunu Raporlar ve dışa aktarmalar → Planlar altından değiştirin veya durdurun.`,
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
