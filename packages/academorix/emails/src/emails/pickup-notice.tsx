import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Safeguarding: a child was collected. Sent to the child's guardians only (AGENTS.md PII) — the
 * collector's name is as recorded on the authorised pickup list; never a photo.
 */
export interface PickupNoticeEmailProps {
  academy: Academy;
  athleteName: string;
  /** Name as recorded on the authorised pickup list. */
  collectedBy: string;
  /** Pre-formatted local time. */
  at: string;
  location?: string | null;
  /** Recorded by (staff display name). */
  recordedBy?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} was collected at ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} was collected by ${p.collectedBy} at ${p.at}`,
    mandatory: "Safeguarding notices keep children safe and can't be turned off.",
    eyebrow: "Safeguarding",
    title: (n: string) => `${n} was collected`,
    collectedBy: "Collected by",
    time: "Time",
    where: "Where",
    recordedBy: "Recorded by",
    unexpected: "If you didn't expect this, call the academy straight away.",
    cta: "View in the app",
  },
  ar: {
    subject: (p: PickupNoticeEmailProps) => `تم استلام ${p.athleteName} الساعة ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `استلم ${p.collectedBy} ${p.athleteName} الساعة ${p.at}`,
    mandatory: "إشعارات الحماية تحافظ على سلامة الأطفال ولا يمكن إيقافها.",
    eyebrow: "الحماية",
    title: (n: string) => `تم استلام ${n}`,
    collectedBy: "استلمه",
    time: "الوقت",
    where: "المكان",
    recordedBy: "سجّله",
    unexpected: "إن لم تكن تتوقع ذلك، اتصل بالأكاديمية فوراً.",
    cta: "عرض في التطبيق",
  },
  ru: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} забрали в ${p.at}`,
    preview: (p: PickupNoticeEmailProps) => `${p.athleteName} забрал ${p.collectedBy} в ${p.at}`,
    mandatory: "Уведомления о безопасности защищают детей и не могут быть отключены.",
    eyebrow: "Безопасность",
    title: (n: string) => `${n} забрали`,
    collectedBy: "Забрал(а)",
    time: "Время",
    where: "Место",
    recordedBy: "Записал(а)",
    unexpected: "Если вы этого не ожидали, позвоните в академию немедленно.",
    cta: "Открыть в приложении",
  },
  hi: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} को ${p.at} पर ले जाया गया`,
    preview: (p: PickupNoticeEmailProps) => `${p.athleteName} को ${p.at} पर ${p.collectedBy} ले गए`,
    mandatory: "बाल सुरक्षा सूचनाएँ बच्चों को सुरक्षित रखती हैं और इन्हें बंद नहीं किया जा सकता।",
    eyebrow: "बाल सुरक्षा",
    title: (n: string) => `${n} को ले जाया गया`,
    collectedBy: "ले जाने वाले",
    time: "समय",
    where: "स्थान",
    recordedBy: "दर्ज करने वाले",
    unexpected: "अगर आपको इसकी उम्मीद नहीं थी, तो तुरंत अकादमी को कॉल करें।",
    cta: "ऐप में देखें",
  },
  ur: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} کو ${p.at} پر لے جایا گیا`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} کو ${p.at} پر ${p.collectedBy} لے گئے`,
    mandatory: "تحفظ اطفال کی اطلاعات بچوں کو محفوظ رکھتی ہیں اور انہیں بند نہیں کیا جا سکتا۔",
    eyebrow: "تحفظ اطفال",
    title: (n: string) => `${n} کو لے جایا گیا`,
    collectedBy: "لے جانے والے",
    time: "وقت",
    where: "جگہ",
    recordedBy: "درج کرنے والے",
    unexpected: "اگر آپ کو اس کی توقع نہیں تھی تو فوراً اکیڈمی کو کال کریں۔",
    cta: "ایپ میں دیکھیں",
  },
  bn: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName}-কে ${p.at}-এ নিয়ে যাওয়া হয়েছে`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName}-কে ${p.at}-এ ${p.collectedBy} নিয়ে গেছেন`,
    mandatory: "শিশু সুরক্ষা নোটিশ শিশুদের নিরাপদ রাখে এবং বন্ধ করা যায় না।",
    eyebrow: "শিশু সুরক্ষা",
    title: (n: string) => `${n}-কে নিয়ে যাওয়া হয়েছে`,
    collectedBy: "যিনি নিয়ে গেছেন",
    time: "সময়",
    where: "স্থান",
    recordedBy: "যিনি নথিভুক্ত করেছেন",
    unexpected: "আপনি এটি আশা না করে থাকলে এখনই একাডেমিকে ফোন করুন।",
    cta: "অ্যাপে দেখুন",
  },
  ml: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName}-നെ ${p.at}-ന് കൂട്ടിക്കൊണ്ടുപോയി`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.at}-ന് ${p.collectedBy} ${p.athleteName}-നെ കൂട്ടിക്കൊണ്ടുപോയി`,
    mandatory: "കുട്ടികളുടെ സുരക്ഷാ അറിയിപ്പുകൾ കുട്ടികളെ സുരക്ഷിതരാക്കുന്നു, അവ ഓഫാക്കാനാവില്ല.",
    eyebrow: "കുട്ടികളുടെ സുരക്ഷ",
    title: (n: string) => `${n}-നെ കൂട്ടിക്കൊണ്ടുപോയി`,
    collectedBy: "കൂട്ടിക്കൊണ്ടുപോയത്",
    time: "സമയം",
    where: "സ്ഥലം",
    recordedBy: "രേഖപ്പെടുത്തിയത്",
    unexpected: "നിങ്ങൾ ഇത് പ്രതീക്ഷിച്ചിരുന്നില്ലെങ്കിൽ, ഉടൻ അക്കാദമിയെ വിളിക്കുക.",
    cta: "ആപ്പിൽ കാണുക",
  },
  fil: {
    subject: (p: PickupNoticeEmailProps) => `Sinundo si ${p.athleteName} nang ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `Sinundo ni ${p.collectedBy} si ${p.athleteName} nang ${p.at}`,
    mandatory:
      "Pinananatiling ligtas ng mga abiso sa pangangalaga ang mga bata at hindi ito maaaring i-off.",
    eyebrow: "Pangangalaga sa bata",
    title: (n: string) => `Sinundo si ${n}`,
    collectedBy: "Sinundo ni",
    time: "Oras",
    where: "Saan",
    recordedBy: "Itinala ni",
    unexpected: "Kung hindi mo ito inaasahan, tawagan agad ang academy.",
    cta: "Tingnan sa app",
  },
  fa: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} در ${p.at} تحویل گرفته شد`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} در ${p.at} توسط ${p.collectedBy} تحویل گرفته شد`,
    mandatory: "اعلان‌های حفاظت از کودکان برای ایمنی کودکان است و خاموش نمی‌شود.",
    eyebrow: "حفاظت از کودکان",
    title: (n: string) => `${n} تحویل گرفته شد`,
    collectedBy: "تحویل‌گیرنده",
    time: "زمان",
    where: "مکان",
    recordedBy: "ثبت‌کننده",
    unexpected: "اگر انتظارش را نداشتید، فوراً با آکادمی تماس بگیرید.",
    cta: "مشاهده در اپ",
  },
  "zh-Hans": {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} 已于 ${p.at} 被接走`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} 已于 ${p.at} 由 ${p.collectedBy} 接走`,
    mandatory: "儿童保护通知用于保障儿童安全，无法关闭。",
    eyebrow: "儿童保护",
    title: (n: string) => `${n} 已被接走`,
    collectedBy: "接走人",
    time: "时间",
    where: "地点",
    recordedBy: "记录人",
    unexpected: "如果这不在你的预期之内，请立即致电学院。",
    cta: "在应用中查看",
  },
  fr: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} a été récupéré·e à ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} a été récupéré·e par ${p.collectedBy} à ${p.at}`,
    mandatory:
      "Les avis de protection de l’enfance assurent la sécurité des enfants et ne peuvent pas être désactivés.",
    eyebrow: "Protection de l’enfance",
    title: (n: string) => `${n} a été récupéré·e`,
    collectedBy: "Récupéré·e par",
    time: "Heure",
    where: "Lieu",
    recordedBy: "Enregistré par",
    unexpected: "Si vous ne vous y attendiez pas, appelez l’académie sans attendre.",
    cta: "Voir dans l’app",
  },
  es: {
    subject: (p: PickupNoticeEmailProps) => `Recogieron a ${p.athleteName} a las ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.collectedBy} recogió a ${p.athleteName} a las ${p.at}`,
    mandatory:
      "Los avisos de protección infantil mantienen a los niños seguros y no se pueden desactivar.",
    eyebrow: "Protección infantil",
    title: (n: string) => `Recogieron a ${n}`,
    collectedBy: "Recogido por",
    time: "Hora",
    where: "Lugar",
    recordedBy: "Registrado por",
    unexpected: "Si no lo esperabas, llama a la academia de inmediato.",
    cta: "Ver en la app",
  },
  "pt-BR": {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} foi buscado(a) às ${p.at}`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} foi buscado(a) por ${p.collectedBy} às ${p.at}`,
    mandatory:
      "Avisos de proteção infantil mantêm as crianças seguras e não podem ser desativados.",
    eyebrow: "Proteção infantil",
    title: (n: string) => `${n} foi buscado(a)`,
    collectedBy: "Buscado(a) por",
    time: "Horário",
    where: "Local",
    recordedBy: "Registrado por",
    unexpected: "Se você não esperava por isso, ligue para a academia imediatamente.",
    cta: "Ver no app",
  },
  de: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} wurde um ${p.at} abgeholt`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName} wurde um ${p.at} von ${p.collectedBy} abgeholt`,
    mandatory: "Kinderschutzhinweise schützen Kinder und können nicht abgeschaltet werden.",
    eyebrow: "Kinderschutz",
    title: (n: string) => `${n} wurde abgeholt`,
    collectedBy: "Abgeholt von",
    time: "Uhrzeit",
    where: "Ort",
    recordedBy: "Erfasst von",
    unexpected: "Wenn Sie das nicht erwartet haben, rufen Sie sofort die Akademie an.",
    cta: "In der App ansehen",
  },
  tr: {
    subject: (p: PickupNoticeEmailProps) => `${p.athleteName} ${p.at} saatinde teslim alındı`,
    preview: (p: PickupNoticeEmailProps) =>
      `${p.athleteName}, ${p.at} saatinde ${p.collectedBy} tarafından teslim alındı`,
    mandatory: "Çocuk koruma bildirimleri çocukları güvende tutar ve kapatılamaz.",
    eyebrow: "Çocuk koruma",
    title: (n: string) => `${n} teslim alındı`,
    collectedBy: "Teslim alan",
    time: "Saat",
    where: "Yer",
    recordedBy: "Kaydeden",
    unexpected: "Bunu beklemiyorduysanız hemen akademiyi arayın.",
    cta: "Uygulamada gör",
  },
});

export const subject = (p: PickupNoticeEmailProps) => copy(p.locale).subject(p);

export default function PickupNoticeEmail(p: PickupNoticeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{t.title(p.athleteName)}</Title>
      <Facts
        locale={p.locale}
        rows={[
          [t.collectedBy, p.collectedBy],
          [t.time, p.at],
          ...(p.location ? [[t.where, p.location] as const] : []),
          ...(p.recordedBy ? [[t.recordedBy, p.recordedBy] as const] : []),
        ]}
      />
      <Paragraph muted>{t.unexpected}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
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
