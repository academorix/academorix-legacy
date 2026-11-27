import { Layout } from "../components/layout";
import { Cta, Facts, Note, Paragraph, Title } from "../components/parts";
import { type EmailCopy, type EmailLocale } from "../i18n";

/**
 * Academorix → the people who manage an academy's own domain (boards EditorDomain, EditorHubDomain):
 * the DNS steps sent on request, "it is live", and "needs attention" when a live domain's daily
 * check finds a changed record or a certificate problem. Academorix's own mail (no academy frame):
 * it is about the academy's domain on Academorix. Never carries a person's name or a secret: the
 * records are public DNS entries.
 */
export interface DomainStatusEmailProps {
  kind: "steps" | "live" | "attention";
  hostname: string;
  /** What the domain serves. */
  purpose: "console" | "website" | "hub";
  /** The records to add (steps, attention). */
  records?: readonly { type: "TXT" | "CNAME"; name: string; value: string }[];
  /** Attention: what the check found at the name ("parking.registrar.example"), when it points elsewhere. */
  found?: string | null;
  /** Attention: the problem is the certificate, not DNS. */
  certificateProblem?: boolean;
  /** Attention: pre-formatted day the domain stops opening if nothing changes ("28 Nov 2026"). */
  opensUntil?: string | null;
  /** The academy's free address, where visitors land afterwards. */
  freeAddress?: string | null;
  /** Console → Settings → Domains (the academy's) or the organisation's website page. */
  manageUrl: string;
  locale?: EmailLocale;
}

const TABLE = {
  en: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `DNS steps for ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} is live`
          : `${p.hostname} needs attention`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "The two records to add at your domain provider."
        : p.kind === "live"
          ? "Visitors reach it on your own domain now."
          : "A record changed or the certificate has a problem.",
    eyebrow: "Your domain",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "the hub page"
        : p.purpose === "website"
          ? "the academy website"
          : "the console",
    titleSteps: (p: DomainStatusEmailProps) => `Add these records for ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} is live`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} needs attention`,
    bodySteps:
      "Add these two records at your domain provider. DNS changes usually show within an hour and can take up to 48 hours. We check every few minutes and email you when the domain is live.",
    bodyLive: (what: string) =>
      `Visitors reach ${what} on this domain now. The certificate renews by itself.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `The record for ${p.hostname} now points to ${p.found} instead of Academorix.`
        : `We can no longer find the records for ${p.hostname}.`,
    bodyAttentionCertificate: "The certificate for this domain could not be renewed.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `The domain still opens until ${p.opensUntil}.${p.freeAddress ? ` After that visitors see ${p.freeAddress}.` : ""}`
        : "",
    fix: "Change the record back, then press Check now in Settings, Domains.",
    cta: "Open domain settings",
    typeLabel: (t: string) => t,
    reason: "Notices about your academy's own domain are always sent to the people who manage it.",
  },
  ar: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `خطوات DNS لـ ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} يعمل الآن`
          : `${p.hostname} يحتاج إلى انتباهك`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "السجلان اللذان تضيفهما لدى مزوّد نطاقك."
        : p.kind === "live"
          ? "يصل الزوار إليه الآن عبر نطاقك الخاص."
          : "تغيّر أحد السجلات أو هناك مشكلة في الشهادة.",
    eyebrow: "نطاقك",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "صفحة المركز"
        : p.purpose === "website"
          ? "موقع الأكاديمية"
          : "لوحة التحكم",
    titleSteps: (p: DomainStatusEmailProps) => `أضف هذه السجلات لـ ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} يعمل الآن`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} يحتاج إلى انتباهك`,
    bodySteps:
      "أضف هذين السجلين لدى مزوّد نطاقك. تظهر تغييرات DNS عادةً خلال ساعة وقد تستغرق حتى 48 ساعة. نفحص كل بضع دقائق ونراسلك عندما يعمل النطاق.",
    bodyLive: (what: string) => `يصل الزوار إلى ${what} عبر هذا النطاق الآن. تتجدد الشهادة تلقائيًا.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `أصبح سجل ${p.hostname} يشير الآن إلى ${p.found} بدل Academorix.`
        : `لم نعد نجد سجلات ${p.hostname}.`,
    bodyAttentionCertificate: "تعذّر تجديد شهادة هذا النطاق.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `يبقى النطاق يعمل حتى ${p.opensUntil}.${p.freeAddress ? ` بعد ذلك يرى الزوار ${p.freeAddress}.` : ""}`
        : "",
    fix: "أعد السجل كما كان، ثم اضغط «افحص الآن» في الإعدادات، النطاقات.",
    cta: "فتح إعدادات النطاق",
    typeLabel: (t: string) => t,
    reason: "تُرسَل إشعارات نطاق أكاديميتك الخاص دائمًا إلى من يديرونه.",
  },
  ru: {
    subject: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? `Шаги DNS для ${p.hostname}`
        : p.kind === "live"
          ? `${p.hostname} работает`
          : `${p.hostname} требует внимания`,
    preview: (p: DomainStatusEmailProps) =>
      p.kind === "steps"
        ? "Две записи, которые нужно добавить у регистратора."
        : p.kind === "live"
          ? "Посетители теперь заходят на ваш собственный домен."
          : "Запись изменилась или есть проблема с сертификатом.",
    eyebrow: "Ваш домен",
    what: (p: DomainStatusEmailProps) =>
      p.purpose === "hub"
        ? "страница центра"
        : p.purpose === "website"
          ? "сайт академии"
          : "консоль",
    titleSteps: (p: DomainStatusEmailProps) => `Добавьте эти записи для ${p.hostname}`,
    titleLive: (p: DomainStatusEmailProps) => `${p.hostname} работает`,
    titleAttention: (p: DomainStatusEmailProps) => `${p.hostname} требует внимания`,
    bodySteps:
      "Добавьте эти две записи у вашего регистратора. Изменения DNS обычно появляются в течение часа, иногда до 48 часов. Мы проверяем каждые несколько минут и напишем вам, когда домен заработает.",
    bodyLive: (what: string) =>
      `Теперь посетители открывают это на вашем домене: ${what}. Сертификат продлевается сам.`,
    bodyAttentionDns: (p: DomainStatusEmailProps) =>
      p.found
        ? `Запись для ${p.hostname} теперь указывает на ${p.found}, а не на Academorix.`
        : `Мы больше не находим записи для ${p.hostname}.`,
    bodyAttentionCertificate: "Не удалось продлить сертификат этого домена.",
    bodyUntil: (p: DomainStatusEmailProps) =>
      p.opensUntil
        ? `Домен продолжит открываться до ${p.opensUntil}.${p.freeAddress ? ` После этого посетители увидят ${p.freeAddress}.` : ""}`
        : "",
    fix: "Верните запись, затем нажмите «Проверить сейчас» в разделе «Настройки», «Домены».",
    cta: "Открыть настройки домена",
    typeLabel: (t: string) => t,
    reason: "Уведомления о собственном домене академии всегда отправляются тем, кто им управляет.",
  },
};

/** Written in English, Arabic and Russian; the other languages read English. */
const copy = (locale: EmailLocale = "en") =>
  (TABLE as EmailCopy<(typeof TABLE)["en"]>)[locale] ?? TABLE.en;

export const subject = (p: DomainStatusEmailProps) => copy(p.locale).subject(p);

export default function DomainStatusEmail(p: DomainStatusEmailProps) {
  const t = copy(p.locale);
  const attention = p.kind === "attention";
  const title =
    p.kind === "steps" ? t.titleSteps(p) : p.kind === "live" ? t.titleLive(p) : t.titleAttention(p);
  const until = attention ? t.bodyUntil(p) : "";
  return (
    <Layout
      academy={null}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: attention ? "warning" : "neutral" }}
    >
      <Title>{title}</Title>
      {p.kind === "steps" ? <Paragraph>{t.bodySteps}</Paragraph> : null}
      {p.kind === "live" ? <Paragraph>{t.bodyLive(t.what(p))}</Paragraph> : null}
      {attention ? (
        <Paragraph>
          {p.certificateProblem ? t.bodyAttentionCertificate : t.bodyAttentionDns(p)}
        </Paragraph>
      ) : null}
      {until ? <Paragraph>{until}</Paragraph> : null}
      {p.kind !== "live" && p.records?.length ? (
        <Facts
          locale={p.locale}
          rows={p.records.map((r) => [t.typeLabel(r.type), `${r.name} → ${r.value}`] as const)}
        />
      ) : null}
      {attention && !p.certificateProblem ? <Note>{t.fix}</Note> : null}
      <Cta href={p.manageUrl}>{t.cta}</Cta>
    </Layout>
  );
}

DomainStatusEmail.PreviewProps = {
  kind: "steps",
  hostname: "www.horizonsports.example",
  purpose: "hub",
  records: [
    { type: "CNAME", name: "www", value: "horizon.domains.academorix.com" },
    { type: "TXT", name: "_academorix.www", value: "academorix-verify=2b6e41d9c07a" },
  ],
  manageUrl: "https://console.academorix.com/website",
} satisfies DomainStatusEmailProps;
