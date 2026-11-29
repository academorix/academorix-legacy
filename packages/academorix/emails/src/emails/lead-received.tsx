import { Layout } from "../components/layout";
import { Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Website → the Academorix team inbox: a visitor sent a landing form (demo, DPA, beta). Academorix's
 * own mail (no academy frame). Field names and values are the visitor's input, escaped; the
 * caller drops the honeypot and the consent flag (every accepted form has consent).
 */
export interface LeadReceivedEmailProps {
  /** The form's name in the caller's words ("Demo request"). */
  form: string;
  /** Short submission reference, also in the subject so replies thread per lead. */
  reference: string;
  fields: readonly { name: string; value: string }[];
  /** The visitor's email — the message's Reply-To. */
  replyTo: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (form: string, ref: string) => `Website lead: ${form} · ${ref}`,
    eyebrow: "Website lead",
    intro: (form: string) => `A visitor sent the “${form}” form on academorix.com.`,
    reply: (email: string) => `Reply to this email to answer ${email} directly.`,
    reference: "Reference",
    consent: "Consent to contact",
    yes: "Yes",
    reason: "You're getting this because your address receives the website's form submissions.",
  },
  ar: {
    subject: (form: string, ref: string) => `طلب جديد من الموقع: ${form} · ${ref}`,
    eyebrow: "طلب من الموقع",
    intro: (form: string) => `أرسل زائر نموذج «${form}» على academorix.com.`,
    reply: (email: string) => `ردّ على هذه الرسالة للتواصل مع ${email} مباشرةً.`,
    reference: "المرجع",
    consent: "الموافقة على التواصل",
    yes: "نعم",
    reason: "تصلك هذه الرسالة لأن عنوانك يستقبل نماذج الموقع.",
  },
  ru: {
    subject: (form: string, ref: string) => `Заявка с сайта: ${form} · ${ref}`,
    eyebrow: "Заявка с сайта",
    intro: (form: string) => `Посетитель отправил форму «${form}» на academorix.com.`,
    reply: (email: string) => `Ответьте на это письмо, чтобы написать ${email} напрямую.`,
    reference: "Номер",
    consent: "Согласие на связь",
    yes: "Да",
    reason: "Вы получили это письмо, так как ваш адрес принимает заявки с сайта.",
  },
  hi: {
    subject: (form: string, ref: string) => `वेबसाइट लीड: ${form} · ${ref}`,
    eyebrow: "वेबसाइट लीड",
    intro: (form: string) => `एक विज़िटर ने academorix.com पर “${form}” फ़ॉर्म भेजा।`,
    reply: (email: string) => `${email} को सीधे जवाब देने के लिए इस ईमेल का जवाब दें।`,
    reference: "संदर्भ",
    consent: "संपर्क की सहमति",
    yes: "हाँ",
    reason: "आपको यह इसलिए मिला है क्योंकि आपके पते पर वेबसाइट के फ़ॉर्म आते हैं।",
  },
  ur: {
    subject: (form: string, ref: string) => `ویب سائٹ لیڈ: ${form} · ${ref}`,
    eyebrow: "ویب سائٹ لیڈ",
    intro: (form: string) => `ایک وزیٹر نے academorix.com پر “${form}” فارم بھیجا۔`,
    reply: (email: string) => `${email} کو براہ راست جواب دینے کے لیے اس ای میل کا جواب دیں۔`,
    reference: "حوالہ",
    consent: "رابطے کی رضامندی",
    yes: "ہاں",
    reason: "آپ کو یہ اس لیے ملا ہے کہ آپ کے پتے پر ویب سائٹ کے فارم موصول ہوتے ہیں۔",
  },
  bn: {
    subject: (form: string, ref: string) => `ওয়েবসাইট লিড: ${form} · ${ref}`,
    eyebrow: "ওয়েবসাইট লিড",
    intro: (form: string) => `একজন ভিজিটর academorix.com-এ “${form}” ফর্মটি পাঠিয়েছেন।`,
    reply: (email: string) => `সরাসরি ${email}-কে উত্তর দিতে এই ইমেলের উত্তর দিন।`,
    reference: "রেফারেন্স",
    consent: "যোগাযোগের সম্মতি",
    yes: "হ্যাঁ",
    reason: "আপনার ঠিকানায় ওয়েবসাইটের ফর্ম জমা আসে বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (form: string, ref: string) => `വെബ്സൈറ്റ് ലീഡ്: ${form} · ${ref}`,
    eyebrow: "വെബ്സൈറ്റ് ലീഡ്",
    intro: (form: string) => `ഒരു സന്ദർശകൻ academorix.com-ൽ “${form}” ഫോം അയച്ചു.`,
    reply: (email: string) => `${email}-ന് നേരിട്ട് മറുപടി നൽകാൻ ഈ ഇമെയിലിന് മറുപടി നൽകുക.`,
    reference: "റഫറൻസ്",
    consent: "ബന്ധപ്പെടാനുള്ള സമ്മതം",
    yes: "അതെ",
    reason: "വെബ്സൈറ്റിലെ ഫോം സമർപ്പണങ്ങൾ നിങ്ങളുടെ വിലാസത്തിലേക്ക് വരുന്നതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (form: string, ref: string) => `Lead mula sa website: ${form} · ${ref}`,
    eyebrow: "Lead mula sa website",
    intro: (form: string) => `Nagpadala ang isang bisita ng form na “${form}” sa academorix.com.`,
    reply: (email: string) => `Sumagot sa email na ito para direktang masagot si ${email}.`,
    reference: "Reference",
    consent: "Pahintulot na makontak",
    yes: "Oo",
    reason: "Natanggap mo ito dahil tumatanggap ang iyong address ng mga form mula sa website.",
  },
  fa: {
    subject: (form: string, ref: string) => `سرنخ وب‌سایت: ${form} · ${ref}`,
    eyebrow: "سرنخ وب‌سایت",
    intro: (form: string) => `یک بازدیدکننده فرم «${form}» را در academorix.com فرستاد.`,
    reply: (email: string) => `برای پاسخ مستقیم به ${email}، به همین ایمیل پاسخ دهید.`,
    reference: "شماره پیگیری",
    consent: "رضایت برای تماس",
    yes: "بله",
    reason: "این را دریافت کرده‌اید چون فرم‌های ارسالی وب‌سایت به نشانی شما می‌رسد.",
  },
  "zh-Hans": {
    subject: (form: string, ref: string) => `网站线索：${form} · ${ref}`,
    eyebrow: "网站线索",
    intro: (form: string) => `一位访客在 academorix.com 上提交了“${form}”表单。`,
    reply: (email: string) => `回复此邮件即可直接答复 ${email}。`,
    reference: "参考编号",
    consent: "同意联系",
    yes: "是",
    reason: "你收到这封邮件，是因为你的地址会接收网站表单提交。",
  },
  fr: {
    subject: (form: string, ref: string) => `Contact du site : ${form} · ${ref}`,
    eyebrow: "Contact du site",
    intro: (form: string) => `Un visiteur a envoyé le formulaire « ${form} » sur academorix.com.`,
    reply: (email: string) => `Répondez à cet e-mail pour écrire directement à ${email}.`,
    reference: "Référence",
    consent: "Accord pour être contacté",
    yes: "Oui",
    reason:
      "Vous recevez ceci parce que votre adresse reçoit les formulaires envoyés depuis le site.",
  },
  es: {
    subject: (form: string, ref: string) => `Contacto web: ${form} · ${ref}`,
    eyebrow: "Contacto web",
    intro: (form: string) => `Un visitante envió el formulario «${form}» en academorix.com.`,
    reply: (email: string) => `Responde a este correo para contestar directamente a ${email}.`,
    reference: "Referencia",
    consent: "Consentimiento de contacto",
    yes: "Sí",
    reason: "Recibes esto porque tu dirección recibe los formularios del sitio web.",
  },
  "pt-BR": {
    subject: (form: string, ref: string) => `Lead do site: ${form} · ${ref}`,
    eyebrow: "Lead do site",
    intro: (form: string) => `Um visitante enviou o formulário “${form}” em academorix.com.`,
    reply: (email: string) => `Responda a este e-mail para falar diretamente com ${email}.`,
    reference: "Referência",
    consent: "Consentimento para contato",
    yes: "Sim",
    reason:
      "Você está recebendo isto porque seu endereço recebe os formulários enviados pelo site.",
  },
  de: {
    subject: (form: string, ref: string) => `Website-Anfrage: ${form} · ${ref}`,
    eyebrow: "Website-Anfrage",
    intro: (form: string) => `Ein Besucher hat das Formular „${form}“ auf academorix.com gesendet.`,
    reply: (email: string) => `Antworten Sie auf diese E-Mail, um ${email} direkt zu antworten.`,
    reference: "Referenz",
    consent: "Einwilligung zur Kontaktaufnahme",
    yes: "Ja",
    reason: "Sie erhalten dies, weil Ihre Adresse die Formulareingänge der Website empfängt.",
  },
  tr: {
    subject: (form: string, ref: string) => `Web sitesi talebi: ${form} · ${ref}`,
    eyebrow: "Web sitesi talebi",
    intro: (form: string) => `Bir ziyaretçi academorix.com'da “${form}” formunu gönderdi.`,
    reply: (email: string) =>
      `${email} adresine doğrudan yanıt vermek için bu e-postayı yanıtlayın.`,
    reference: "Referans",
    consent: "İletişim izni",
    yes: "Evet",
    reason: "Bunu, adresiniz web sitesinin form gönderimlerini aldığı için alıyorsunuz.",
  },
});

export const subject = (p: LeadReceivedEmailProps) => copy(p.locale).subject(p.form, p.reference);

export default function LeadReceivedEmail(p: LeadReceivedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.intro(p.form)}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{p.form}</Title>
      <Paragraph>{t.intro(p.form)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.reference, p.reference],
          ...p.fields.map((f) => [f.name, f.value] as const),
          [t.consent, t.yes],
        ]}
      />
      <Paragraph muted>{t.reply(p.replyTo)}</Paragraph>
    </Layout>
  );
}

LeadReceivedEmail.PreviewProps = {
  form: "Demo request",
  reference: "a1b2c3d4",
  fields: [
    { name: "name", value: "Huda Saleh" },
    { name: "email", value: "huda@example.com" },
    { name: "academy", value: "Elite Sports Academy" },
    { name: "athletes", value: "120" },
  ],
  replyTo: "huda@example.com",
} satisfies LeadReceivedEmailProps;
