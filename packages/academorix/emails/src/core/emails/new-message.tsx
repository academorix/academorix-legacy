import { Layout, type Academy } from "../components/layout";
import { Cta, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academy → a member with no push device: there is a new message waiting. It says only that, with
 * a link. The props deliberately have no sender, subject, text or attachment name: a message can
 * be safeguarding evidence and may name a child, and an email is not access-checked (AGENTS.md,
 * `services/academorix/comms/messaging`). Reading happens in the app.
 */
export interface NewMessageEmailProps {
  academy: Academy;
  recipientFirstName: string;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: NewMessageEmailProps) => `You have a new message from ${p.academy.name}`,
    preview: "Open the app to read it and reply.",
    eyebrow: "Messages",
    title: "You have a new message",
    body: (p: NewMessageEmailProps) =>
      `Hi ${p.recipientFirstName}, there's a new message for you from ${p.academy.name}. For privacy, it isn't shown here — open it in the app to read and reply.`,
    cta: "Read the message",
  },
  ar: {
    subject: (p: NewMessageEmailProps) => `لديك رسالة جديدة من ${p.academy.name}`,
    preview: "افتح التطبيق لقراءتها والرد عليها.",
    eyebrow: "الرسائل",
    title: "لديك رسالة جديدة",
    body: (p: NewMessageEmailProps) =>
      `مرحباً ${p.recipientFirstName}، لديك رسالة جديدة من ${p.academy.name}. حفاظاً على الخصوصية لا تظهر هنا — افتحها في التطبيق لقراءتها والرد عليها.`,
    cta: "قراءة الرسالة",
  },
  ru: {
    subject: (p: NewMessageEmailProps) => `У вас новое сообщение от ${p.academy.name}`,
    preview: "Откройте приложение, чтобы прочитать и ответить.",
    eyebrow: "Сообщения",
    title: "У вас новое сообщение",
    body: (p: NewMessageEmailProps) =>
      `Привет, ${p.recipientFirstName}! Для вас есть новое сообщение от ${p.academy.name}. Для сохранения конфиденциальности здесь оно не показывается — откройте его в приложении, чтобы прочитать и ответить.`,
    cta: "Прочитать сообщение",
  },
  hi: {
    subject: (p: NewMessageEmailProps) => `${p.academy.name} की ओर से आपके लिए एक नया संदेश है`,
    preview: "इसे पढ़ने और जवाब देने के लिए ऐप खोलें।",
    eyebrow: "संदेश",
    title: "आपके लिए एक नया संदेश है",
    body: (p: NewMessageEmailProps) =>
      `नमस्ते ${p.recipientFirstName}, ${p.academy.name} की ओर से आपके लिए एक नया संदेश है। गोपनीयता के लिए वह यहाँ नहीं दिखाया गया है — पढ़ने और जवाब देने के लिए उसे ऐप में खोलें।`,
    cta: "संदेश पढ़ें",
  },
  ur: {
    subject: (p: NewMessageEmailProps) => `${p.academy.name} کی جانب سے آپ کے لیے ایک نیا پیغام ہے`,
    preview: "پڑھنے اور جواب دینے کے لیے ایپ کھولیں۔",
    eyebrow: "پیغامات",
    title: "آپ کے لیے ایک نیا پیغام ہے",
    body: (p: NewMessageEmailProps) =>
      `السلام علیکم ${p.recipientFirstName}، ${p.academy.name} کی جانب سے آپ کے لیے ایک نیا پیغام ہے۔ رازداری کے لیے یہ یہاں نہیں دکھایا گیا — پڑھنے اور جواب دینے کے لیے اسے ایپ میں کھولیں۔`,
    cta: "پیغام پڑھیں",
  },
  bn: {
    subject: (p: NewMessageEmailProps) => `${p.academy.name} থেকে আপনার জন্য একটি নতুন বার্তা`,
    preview: "পড়তে ও উত্তর দিতে অ্যাপটি খুলুন।",
    eyebrow: "বার্তা",
    title: "আপনার জন্য একটি নতুন বার্তা",
    body: (p: NewMessageEmailProps) =>
      `নমস্কার ${p.recipientFirstName}, ${p.academy.name} থেকে আপনার জন্য একটি নতুন বার্তা এসেছে। গোপনীয়তার জন্য এটি এখানে দেখানো হয়নি — পড়তে ও উত্তর দিতে অ্যাপে খুলুন।`,
    cta: "বার্তাটি পড়ুন",
  },
  ml: {
    subject: (p: NewMessageEmailProps) => `${p.academy.name}-ൽ നിന്ന് നിങ്ങൾക്ക് ഒരു പുതിയ സന്ദേശം`,
    preview: "വായിക്കാനും മറുപടി നൽകാനും ആപ്പ് തുറക്കുക.",
    eyebrow: "സന്ദേശങ്ങൾ",
    title: "നിങ്ങൾക്ക് ഒരു പുതിയ സന്ദേശം",
    body: (p: NewMessageEmailProps) =>
      `നമസ്കാരം ${p.recipientFirstName}, ${p.academy.name}-ൽ നിന്ന് നിങ്ങൾക്ക് ഒരു പുതിയ സന്ദേശമുണ്ട്. സ്വകാര്യതയ്ക്കായി അത് ഇവിടെ കാണിക്കുന്നില്ല — വായിക്കാനും മറുപടി നൽകാനും ആപ്പിൽ തുറക്കുക.`,
    cta: "സന്ദേശം വായിക്കുക",
  },
  fil: {
    subject: (p: NewMessageEmailProps) =>
      `May bagong mensahe para sa iyo mula sa ${p.academy.name}`,
    preview: "Buksan ang app para basahin at sagutin ito.",
    eyebrow: "Mga mensahe",
    title: "May bagong mensahe para sa iyo",
    body: (p: NewMessageEmailProps) =>
      `Kumusta, ${p.recipientFirstName}! May bagong mensahe para sa iyo mula sa ${p.academy.name}. Para sa privacy, hindi ito ipinapakita rito — buksan ito sa app para basahin at sagutin.`,
    cta: "Basahin ang mensahe",
  },
  fa: {
    subject: (p: NewMessageEmailProps) => `پیام تازه‌ای از ${p.academy.name} دارید`,
    preview: "برای خواندن و پاسخ دادن، اپ را باز کنید.",
    eyebrow: "پیام‌ها",
    title: "پیام تازه‌ای دارید",
    body: (p: NewMessageEmailProps) =>
      `سلام ${p.recipientFirstName}، پیام تازه‌ای از ${p.academy.name} برایتان رسیده است. برای حفظ حریم خصوصی اینجا نمایش داده نمی‌شود — برای خواندن و پاسخ دادن آن را در اپ باز کنید.`,
    cta: "خواندن پیام",
  },
  "zh-Hans": {
    subject: (p: NewMessageEmailProps) => `你有一条来自 ${p.academy.name} 的新消息`,
    preview: "打开应用阅读并回复。",
    eyebrow: "消息",
    title: "你有一条新消息",
    body: (p: NewMessageEmailProps) =>
      `${p.recipientFirstName}，你好：${p.academy.name} 给你发来一条新消息。出于隐私考虑，此处不显示内容——请在应用中打开阅读并回复。`,
    cta: "阅读消息",
  },
  fr: {
    subject: (p: NewMessageEmailProps) => `Vous avez un nouveau message de ${p.academy.name}`,
    preview: "Ouvrez l’app pour le lire et y répondre.",
    eyebrow: "Messages",
    title: "Vous avez un nouveau message",
    body: (p: NewMessageEmailProps) =>
      `Bonjour ${p.recipientFirstName}, vous avez un nouveau message de ${p.academy.name}. Pour des raisons de confidentialité, il n’est pas affiché ici : ouvrez-le dans l’app pour le lire et y répondre.`,
    cta: "Lire le message",
  },
  es: {
    subject: (p: NewMessageEmailProps) => `Tienes un mensaje nuevo de ${p.academy.name}`,
    preview: "Abre la app para leerlo y responder.",
    eyebrow: "Mensajes",
    title: "Tienes un mensaje nuevo",
    body: (p: NewMessageEmailProps) =>
      `Hola, ${p.recipientFirstName}: tienes un mensaje nuevo de ${p.academy.name}. Por privacidad, no se muestra aquí; ábrelo en la app para leerlo y responder.`,
    cta: "Leer el mensaje",
  },
  "pt-BR": {
    subject: (p: NewMessageEmailProps) => `Você tem uma nova mensagem de ${p.academy.name}`,
    preview: "Abra o app para ler e responder.",
    eyebrow: "Mensagens",
    title: "Você tem uma nova mensagem",
    body: (p: NewMessageEmailProps) =>
      `Olá, ${p.recipientFirstName}! Você tem uma nova mensagem de ${p.academy.name}. Por privacidade, ela não aparece aqui — abra no app para ler e responder.`,
    cta: "Ler a mensagem",
  },
  de: {
    subject: (p: NewMessageEmailProps) => `Sie haben eine neue Nachricht von ${p.academy.name}`,
    preview: "Öffnen Sie die App, um sie zu lesen und zu antworten.",
    eyebrow: "Nachrichten",
    title: "Sie haben eine neue Nachricht",
    body: (p: NewMessageEmailProps) =>
      `Hallo ${p.recipientFirstName}, Sie haben eine neue Nachricht von ${p.academy.name}. Aus Datenschutzgründen wird sie hier nicht angezeigt – öffnen Sie sie in der App, um sie zu lesen und zu antworten.`,
    cta: "Nachricht lesen",
  },
  tr: {
    subject: (p: NewMessageEmailProps) => `${p.academy.name} ekibinden yeni bir mesajınız var`,
    preview: "Okumak ve yanıtlamak için uygulamayı açın.",
    eyebrow: "Mesajlar",
    title: "Yeni bir mesajınız var",
    body: (p: NewMessageEmailProps) =>
      `Merhaba ${p.recipientFirstName}, ${p.academy.name} ekibinden size yeni bir mesaj var. Gizlilik nedeniyle burada gösterilmiyor — okumak ve yanıtlamak için uygulamada açın.`,
    cta: "Mesajı oku",
  },
});

export const subject = (p: NewMessageEmailProps) => copy(p.locale).subject(p);

export default function NewMessageEmail(p: NewMessageEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

NewMessageEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientFirstName: "Sara",
  url: "https://console.academorix.com/messages/thr_preview",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies NewMessageEmailProps;
