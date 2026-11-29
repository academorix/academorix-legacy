import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { emailMarkup } from "../components/markup";
import { bilingual, type EmailLocale } from "../core/i18n";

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
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Cancelled: ${p.sessionTitle}` : `Moved: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} is cancelled` : `${p.sessionTitle} has moved`,
    eyebrow: { cancelled: "Cancelled", moved: "Schedule change" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `There's no session for ${p.athleteName} at this time. Any make-up credit will appear in the app.`
        : `Please check the new details for ${p.athleteName}.`,
    athlete: "Athlete",
    newTime: "New time",
    was: "Was",
    venue: "Venue",
    reason: "Reason",
    cta: { cancelled: "View schedule", moved: "Confirm attendance" },
  },
  ar: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `أُلغيت: ${p.sessionTitle}` : `تغيّر الموعد: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `أُلغيت حصة ${p.sessionTitle}` : `تغيّر موعد ${p.sessionTitle}`,
    eyebrow: { cancelled: "ملغاة", moved: "تغيير في الجدول" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `لا توجد حصة لـ ${p.athleteName} في هذا الموعد. سيظهر أي رصيد تعويضي في التطبيق.`
        : `يُرجى مراجعة التفاصيل الجديدة الخاصة بـ ${p.athleteName}.`,
    athlete: "الرياضي",
    newTime: "الموعد الجديد",
    was: "الموعد السابق",
    venue: "المكان",
    reason: "السبب",
    cta: { cancelled: "عرض الجدول", moved: "تأكيد الحضور" },
  },
  ru: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Отменено: ${p.sessionTitle}` : `Перенесено: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} отменено` : `${p.sessionTitle} перенесено`,
    eyebrow: { cancelled: "Отменено", moved: "Изменение расписания" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `В это время нет занятия для ${p.athleteName}. Любой зачётный балл появится в приложении.`
        : `Пожалуйста, проверьте новые данные для ${p.athleteName}.`,
    athlete: "Спортсмен",
    newTime: "Новое время",
    was: "Было",
    venue: "Место",
    reason: "Причина",
    cta: { cancelled: "Открыть расписание", moved: "Подтвердить посещение" },
  },
  hi: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `रद्द: ${p.sessionTitle}` : `बदला गया: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} रद्द कर दिया गया है`
        : `${p.sessionTitle} का समय या स्थान बदल गया है`,
    eyebrow: { cancelled: "रद्द", moved: "शेड्यूल में बदलाव" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `इस समय ${p.athleteName} का कोई सत्र नहीं है। कोई भी मेक-अप क्रेडिट ऐप में दिखेगा।`
        : `कृपया ${p.athleteName} के लिए नया विवरण देखें।`,
    athlete: "खिलाड़ी",
    newTime: "नया समय",
    was: "पहले",
    venue: "स्थान",
    reason: "कारण",
    cta: { cancelled: "शेड्यूल देखें", moved: "उपस्थिति की पुष्टि करें" },
  },
  ur: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `منسوخ: ${p.sessionTitle}` : `تبدیل: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} منسوخ کر دیا گیا ہے`
        : `${p.sessionTitle} کا وقت یا جگہ بدل گئی ہے`,
    eyebrow: { cancelled: "منسوخ", moved: "شیڈول میں تبدیلی" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `اس وقت ${p.athleteName} کا کوئی سیشن نہیں ہے۔ کوئی بھی متبادل کریڈٹ ایپ میں نظر آئے گا۔`
        : `براہ کرم ${p.athleteName} کے لیے نئی تفصیلات دیکھیں۔`,
    athlete: "کھلاڑی",
    newTime: "نیا وقت",
    was: "پہلے",
    venue: "مقام",
    reason: "وجہ",
    cta: { cancelled: "شیڈول دیکھیں", moved: "حاضری کی تصدیق کریں" },
  },
  bn: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `বাতিল: ${p.sessionTitle}` : `পরিবর্তিত: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} বাতিল হয়েছে`
        : `${p.sessionTitle}-এর সময় বা স্থান বদলেছে`,
    eyebrow: { cancelled: "বাতিল", moved: "সময়সূচিতে পরিবর্তন" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `এই সময়ে ${p.athleteName}-এর কোনো সেশন নেই। কোনো মেক-আপ ক্রেডিট থাকলে তা অ্যাপে দেখা যাবে।`
        : `অনুগ্রহ করে ${p.athleteName}-এর জন্য নতুন বিবরণ দেখুন।`,
    athlete: "খেলোয়াড়",
    newTime: "নতুন সময়",
    was: "আগে ছিল",
    venue: "স্থান",
    reason: "কারণ",
    cta: { cancelled: "সময়সূচি দেখুন", moved: "উপস্থিতি নিশ্চিত করুন" },
  },
  ml: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `റദ്ദാക്കി: ${p.sessionTitle}` : `മാറ്റി: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} റദ്ദാക്കി` : `${p.sessionTitle} മാറ്റി`,
    eyebrow: { cancelled: "റദ്ദാക്കി", moved: "ഷെഡ്യൂൾ മാറ്റം" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `ഈ സമയത്ത് ${p.athleteName}-ന് സെഷൻ ഇല്ല. മേക്ക്-അപ്പ് ക്രെഡിറ്റ് ഉണ്ടെങ്കിൽ ആപ്പിൽ കാണാം.`
        : `${p.athleteName}-നുള്ള പുതിയ വിശദാംശങ്ങൾ ദയവായി പരിശോധിക്കുക.`,
    athlete: "കായികതാരം",
    newTime: "പുതിയ സമയം",
    was: "മുമ്പ്",
    venue: "സ്ഥലം",
    reason: "കാരണം",
    cta: { cancelled: "ഷെഡ്യൂൾ കാണുക", moved: "ഹാജർ സ്ഥിരീകരിക്കുക" },
  },
  fil: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Kinansela: ${p.sessionTitle}` : `Inilipat: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Kinansela ang ${p.sessionTitle}`
        : `Inilipat ang ${p.sessionTitle}`,
    eyebrow: { cancelled: "Kinansela", moved: "Pagbabago sa iskedyul" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Walang session si ${p.athleteName} sa oras na ito. Lalabas sa app ang anumang make-up credit.`
        : `Pakitingnan ang mga bagong detalye para kay ${p.athleteName}.`,
    athlete: "Atleta",
    newTime: "Bagong oras",
    was: "Dati",
    venue: "Lugar",
    reason: "Dahilan",
    cta: { cancelled: "Tingnan ang iskedyul", moved: "Kumpirmahin ang pagdalo" },
  },
  fa: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `لغو شد: ${p.sessionTitle}` : `جابه‌جا شد: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} لغو شد` : `${p.sessionTitle} جابه‌جا شد`,
    eyebrow: { cancelled: "لغو شد", moved: "تغییر برنامه" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `در این زمان جلسه‌ای برای ${p.athleteName} برگزار نمی‌شود. هر اعتبار جبرانی در اپ نمایش داده می‌شود.`
        : `لطفاً جزئیات تازه را برای ${p.athleteName} بررسی کنید.`,
    athlete: "ورزشکار",
    newTime: "زمان تازه",
    was: "قبلاً",
    venue: "محل",
    reason: "دلیل",
    cta: { cancelled: "مشاهده برنامه", moved: "تأیید حضور" },
  },
  "zh-Hans": {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `已取消：${p.sessionTitle}` : `已调整：${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} 已取消` : `${p.sessionTitle} 已调整`,
    eyebrow: { cancelled: "已取消", moved: "日程变更" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.athleteName} 在此时间没有课程。任何补课额度都会显示在应用中。`
        : `请查看 ${p.athleteName} 的新安排。`,
    athlete: "运动员",
    newTime: "新时间",
    was: "原时间",
    venue: "场地",
    reason: "原因",
    cta: { cancelled: "查看日程", moved: "确认出勤" },
  },
  fr: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Annulée : ${p.sessionTitle}` : `Déplacée : ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} est annulée`
        : `${p.sessionTitle} a été déplacée`,
    eyebrow: { cancelled: "Annulée", moved: "Changement de planning" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Pas de séance pour ${p.athleteName} à cet horaire. Tout crédit de rattrapage apparaîtra dans l’app.`
        : `Consultez les nouvelles informations pour ${p.athleteName}.`,
    athlete: "Athlète",
    newTime: "Nouvel horaire",
    was: "Avant",
    venue: "Lieu",
    reason: "Motif",
    cta: { cancelled: "Voir le planning", moved: "Confirmer la présence" },
  },
  es: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Cancelada: ${p.sessionTitle}` : `Cambiada: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} se ha cancelado`
        : `${p.sessionTitle} ha cambiado`,
    eyebrow: { cancelled: "Cancelada", moved: "Cambio de horario" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `No hay sesión para ${p.athleteName} en este horario. Cualquier crédito de recuperación aparecerá en la app.`
        : `Revisa los nuevos detalles para ${p.athleteName}.`,
    athlete: "Deportista",
    newTime: "Nuevo horario",
    was: "Antes",
    venue: "Lugar",
    reason: "Motivo",
    cta: { cancelled: "Ver horario", moved: "Confirmar asistencia" },
  },
  "pt-BR": {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Cancelada: ${p.sessionTitle}` : `Remarcada: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} foi cancelada`
        : `${p.sessionTitle} foi remarcada`,
    eyebrow: { cancelled: "Cancelada", moved: "Mudança de horário" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Não há sessão para ${p.athleteName} neste horário. Qualquer crédito de reposição vai aparecer no app.`
        : `Confira os novos detalhes para ${p.athleteName}.`,
    athlete: "Atleta",
    newTime: "Novo horário",
    was: "Antes",
    venue: "Local",
    reason: "Motivo",
    cta: { cancelled: "Ver horários", moved: "Confirmar presença" },
  },
  de: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `Abgesagt: ${p.sessionTitle}` : `Verlegt: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `${p.sessionTitle} ist abgesagt`
        : `${p.sessionTitle} wurde verlegt`,
    eyebrow: { cancelled: "Abgesagt", moved: "Terminänderung" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Zu dieser Zeit findet für ${p.athleteName} keine Einheit statt. Ein mögliches Nachholguthaben erscheint in der App.`
        : `Bitte prüfen Sie die neuen Details für ${p.athleteName}.`,
    athlete: "Athlet",
    newTime: "Neue Zeit",
    was: "Vorher",
    venue: "Ort",
    reason: "Grund",
    cta: { cancelled: "Plan ansehen", moved: "Teilnahme bestätigen" },
  },
  tr: {
    subject: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `İptal edildi: ${p.sessionTitle}` : `Taşındı: ${p.sessionTitle}`,
    heading: (p: SessionChangeEmailProps) =>
      p.change === "cancelled" ? `${p.sessionTitle} iptal edildi` : `${p.sessionTitle} taşındı`,
    eyebrow: { cancelled: "İptal edildi", moved: "Program değişikliği" },
    body: (p: SessionChangeEmailProps) =>
      p.change === "cancelled"
        ? `Bu saatte ${p.athleteName} için seans yok. Telafi hakkı varsa uygulamada görünür.`
        : `Lütfen ${p.athleteName} için yeni ayrıntıları kontrol edin.`,
    athlete: "Sporcu",
    newTime: "Yeni saat",
    was: "Önceki",
    venue: "Yer",
    reason: "Neden",
    cta: { cancelled: "Programı gör", moved: "Katılımı onayla" },
  },
});

export const subject = (p: SessionChangeEmailProps) => copy(p.locale).subject(p);

export default function SessionChangeEmail(p: SessionChangeEmailProps) {
  const t = copy(p.locale);
  const cancelled = p.change === "cancelled";
  const heading = t.heading(p);
  const rows: (readonly [string, string])[] = [
    [t.athlete, p.athleteName],
    [cancelled ? t.was : t.newTime, p.when],
    ...(p.previousWhen && !cancelled ? [[t.was, p.previousWhen] as const] : []),
    [t.venue, p.venue],
    ...(p.reason ? [[t.reason, p.reason] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={heading}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow[p.change], tone: cancelled ? "danger" : "warning" }}
      markup={emailMarkup(heading, { type: "ViewAction", name: t.cta[p.change], url: p.url })}
    >
      <Title>{heading}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta[p.change]}</Cta>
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
