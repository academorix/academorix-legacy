import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Documents & forms → a child's guardians: a document is expiring, a copy was returned, or a form
 * is waiting to be signed. Sent only to the child's guardians (AGENTS.md PII: documents).
 */
export interface DocumentRequestEmailProps {
  academy: Academy;
  recipientFirstName: string;
  kind: "expiring" | "rejected" | "signature";
  athleteFirstName: string;
  /** "Passport", "Medical consent form" — the document or form. */
  documentLabel: string;
  /** Expiring: pre-formatted expiry date. Signature: pre-formatted due date. */
  dateLabel?: string | null;
  /** Rejected: the staff member's reason (shown as written). */
  reason?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Kind = DocumentRequestEmailProps["kind"];

const copy = bilingual({
  en: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is expiring`,
      rejected: (p: DocumentRequestEmailProps) =>
        `A new copy of ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is needed`,
      signature: (p: DocumentRequestEmailProps) => `Please sign: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "Document expiring",
      rejected: "New copy needed",
      signature: "Signature needed",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} is expiring. Upload a renewed copy so training isn't interrupted.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, the academy couldn't accept the copy of ${p.athleteFirstName}'s ${p.documentLabel.toLowerCase()} you uploaded. Please upload a new one.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Hi ${n}, ${p.documentLabel} for ${p.athleteFirstName} is waiting for your signature.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "Athlete",
    document: "Document",
    expires: "Expires",
    due: "Sign by",
    reason: "Reason",
    cta: {
      expiring: "Upload a new copy",
      rejected: "Upload a new copy",
      signature: "Review and sign",
    },
  },
  ar: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `تقترب صلاحية ${p.documentLabel} الخاص بـ ${p.athleteFirstName} من الانتهاء`,
      rejected: (p: DocumentRequestEmailProps) =>
        `مطلوب نسخة جديدة من ${p.documentLabel} الخاص بـ ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `يُرجى التوقيع: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "مستند تنتهي صلاحيته",
      rejected: "مطلوب نسخة جديدة",
      signature: "مطلوب توقيع",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، تقترب صلاحية ${p.documentLabel} الخاص بـ ${p.athleteFirstName} من الانتهاء. ارفع نسخة مجددة كي لا تتوقف التمارين.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، لم تتمكن الأكاديمية من قبول نسخة ${p.documentLabel} الخاص بـ ${p.athleteFirstName} التي رفعتها. يُرجى رفع نسخة جديدة.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `مرحباً ${n}، ينتظر ${p.documentLabel} الخاص بـ ${p.athleteFirstName} توقيعك.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "الرياضي",
    document: "المستند",
    expires: "تنتهي الصلاحية",
    due: "وقّع قبل",
    reason: "السبب",
    cta: { expiring: "رفع نسخة جديدة", rejected: "رفع نسخة جديدة", signature: "المراجعة والتوقيع" },
  },
  ru: {
    subject: {
      expiring: (p: DocumentRequestEmailProps) =>
        `Срок действия документа ${p.documentLabel} для ${p.athleteFirstName} истекает`,
      rejected: (p: DocumentRequestEmailProps) =>
        `Требуется новая копия документа ${p.documentLabel} для ${p.athleteFirstName}`,
      signature: (p: DocumentRequestEmailProps) => `Пожалуйста, подпишите: ${p.documentLabel}`,
    } satisfies Record<Kind, (p: DocumentRequestEmailProps) => string>,
    eyebrow: {
      expiring: "Документ истекает",
      rejected: "Требуется новая копия",
      signature: "Требуется подпись",
    },
    body: {
      expiring: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Срок действия документа ${p.documentLabel} для ${p.athleteFirstName} истекает. Загрузите обновлённую копию, чтобы тренировки не прерывались.`,
      rejected: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Академия не смогла принять копию документа ${p.documentLabel} для ${p.athleteFirstName}, которую вы загрузили. Пожалуйста, загрузите новую.`,
      signature: (n: string, p: DocumentRequestEmailProps) =>
        `Привет, ${n}! Документ ${p.documentLabel} для ${p.athleteFirstName} ожидает вашей подписи.`,
    } satisfies Record<Kind, (n: string, p: DocumentRequestEmailProps) => string>,
    athlete: "Спортсмен",
    document: "Документ",
    expires: "Истекает",
    due: "Подписать до",
    reason: "Причина",
    cta: {
      expiring: "Загрузить новую копию",
      rejected: "Загрузить новую копию",
      signature: "Проверить и подписать",
    },
  },
});

export const subject = (p: DocumentRequestEmailProps) => copy(p.locale).subject[p.kind](p);

export default function DocumentRequestEmail(p: DocumentRequestEmailProps) {
  const t = copy(p.locale);
  const rows: (readonly [string, string])[] = [
    [t.athlete, p.athleteFirstName],
    [t.document, p.documentLabel],
    ...(p.dateLabel && p.kind !== "rejected"
      ? [[p.kind === "expiring" ? t.expires : t.due, p.dateLabel] as const]
      : []),
    ...(p.reason && p.kind === "rejected" ? [[t.reason, p.reason] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={subject(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow[p.kind], tone: p.kind === "signature" ? "neutral" : "warning" }}
      markup={emailMarkup(subject(p), { type: "ViewAction", name: t.cta[p.kind], url: p.url })}
    >
      <Title>{subject(p)}</Title>
      <Paragraph>{t.body[p.kind](p.recipientFirstName, p)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta[p.kind]}</Cta>
    </Layout>
  );
}

DocumentRequestEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  kind: "expiring",
  athleteFirstName: "Adam",
  documentLabel: "Passport",
  dateLabel: "15 Oct 2026",
  url: "https://console.academorix.com/documents",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies DocumentRequestEmailProps;
