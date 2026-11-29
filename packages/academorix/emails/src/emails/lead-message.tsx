import { Layout, type Academy } from "../components/layout";
import { InlineLink, Paragraph, Paragraphs, Small } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";
import { personName } from "../core/names";

/**
 * CRM → a lead (a prospective family): a message written by academy staff. The lead has no
 * account, so there is no preferences link; marketing mail carries a signed one-click unsubscribe
 * link (or, without one, says to ask the academy). The body is the
 * staff member's plain text (escaped; blank lines become paragraphs).
 */
export interface LeadMessageEmailProps {
  academy: Academy;
  recipientName: string;
  purpose: "service" | "marketing";
  body: string;
  /** Staff member's display name for the sign-off; the academy name when unknown. */
  senderName?: string | null;
  /** Marketing only: the signed one-click opt-out (people `leadUnsubscribeUrl`). */
  unsubscribeUrl?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (academy: string) => `A message from ${academy}`,
    greeting: (n: string) => `Hi ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `You're getting this because you were in touch with ${academy}.`,
    marketing: (academy: string) =>
      `You're getting this because you agreed to hear from ${academy}. To stop these emails, ask ${academy} to take you off its list.`,
    agreed: (academy: string) => `You're getting this because you agreed to hear from ${academy}.`,
    unsubscribe: "Unsubscribe",
    tail: "from these emails at any time.",
  },
  ar: {
    subject: (academy: string) => `رسالة من ${academy}`,
    greeting: (n: string) => `مرحباً ${n}،`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}، ${academy}`,
    service: (academy: string) => `تصلك هذه الرسالة لأنك تواصلت مع ${academy}.`,
    marketing: (academy: string) =>
      `تصلك هذه الرسالة لأنك وافقت على تلقي رسائل من ${academy}. لإيقافها، اطلب من ${academy} حذفك من قائمتها.`,
    agreed: (academy: string) => `تصلك هذه الرسالة لأنك وافقت على تلقي رسائل من ${academy}.`,
    unsubscribe: "إلغاء الاشتراك",
    tail: "من هذه الرسائل في أي وقت.",
  },
  ru: {
    subject: (academy: string) => `Сообщение от ${academy}`,
    greeting: (n: string) => `Привет, ${n}!`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Вы получили это письмо, так как обращались в ${academy}.`,
    marketing: (academy: string) =>
      `Вы получили это письмо, так как согласились получать маркетинговые сообщения от ${academy}. Чтобы прекратить эти письма, попросите ${academy} удалить вас из их списка рассылки.`,
    agreed: (academy: string) =>
      `Вы получили это письмо, так как согласились получать маркетинговые сообщения от ${academy}.`,
    unsubscribe: "Отписаться",
    tail: "от этих писем в любое время.",
  },
  hi: {
    subject: (academy: string) => `${academy} की ओर से एक संदेश`,
    greeting: (n: string) => `नमस्ते ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `आपको यह इसलिए मिला है क्योंकि आप ${academy} के संपर्क में थे।`,
    marketing: (academy: string) =>
      `आपको यह इसलिए मिला है क्योंकि आपने ${academy} से संदेश पाने के लिए सहमति दी थी। ये ईमेल बंद करने के लिए ${academy} से आपको अपनी सूची से हटाने को कहें।`,
    agreed: (academy: string) =>
      `आपको यह इसलिए मिला है क्योंकि आपने ${academy} से संदेश पाने के लिए सहमति दी थी।`,
    unsubscribe: "सदस्यता छोड़ें",
    tail: "— आप कभी भी इन ईमेल से हट सकते हैं।",
  },
  ur: {
    subject: (academy: string) => `${academy} کی جانب سے ایک پیغام`,
    greeting: (n: string) => `السلام علیکم ${n}،`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `آپ کو یہ اس لیے ملا ہے کہ آپ ${academy} سے رابطے میں تھے۔`,
    marketing: (academy: string) =>
      `آپ کو یہ اس لیے ملا ہے کہ آپ نے ${academy} سے پیغامات وصول کرنے پر رضامندی دی تھی۔ یہ ای میلز بند کرنے کے لیے ${academy} سے کہیں کہ آپ کو اپنی فہرست سے نکال دے۔`,
    agreed: (academy: string) =>
      `آپ کو یہ اس لیے ملا ہے کہ آپ نے ${academy} سے پیغامات وصول کرنے پر رضامندی دی تھی۔`,
    unsubscribe: "ان سبسکرائب کریں",
    tail: "— آپ کسی بھی وقت ان ای میلز سے الگ ہو سکتے ہیں۔",
  },
  bn: {
    subject: (academy: string) => `${academy}-এর কাছ থেকে একটি বার্তা`,
    greeting: (n: string) => `নমস্কার ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `আপনি ${academy}-এর সঙ্গে যোগাযোগে ছিলেন বলে এটি পাচ্ছেন।`,
    marketing: (academy: string) =>
      `আপনি ${academy}-এর কাছ থেকে বার্তা পেতে সম্মত হয়েছিলেন বলে এটি পাচ্ছেন। এই ইমেল বন্ধ করতে ${academy}-কে তাদের তালিকা থেকে আপনাকে সরাতে বলুন।`,
    agreed: (academy: string) => `আপনি ${academy}-এর কাছ থেকে বার্তা পেতে সম্মত হয়েছিলেন বলে এটি পাচ্ছেন।`,
    unsubscribe: "আনসাবস্ক্রাইব করুন",
    tail: "— যেকোনো সময় এই ইমেলগুলো বন্ধ করতে পারেন।",
  },
  ml: {
    subject: (academy: string) => `${academy}-ൽ നിന്നുള്ള ഒരു സന്ദേശം`,
    greeting: (n: string) => `നമസ്കാരം ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `നിങ്ങൾ ${academy}-യുമായി ബന്ധപ്പെട്ടിരുന്നതിനാലാണ് ഇത് ലഭിക്കുന്നത്.`,
    marketing: (academy: string) =>
      `${academy}-ൽ നിന്ന് സന്ദേശങ്ങൾ ലഭിക്കാൻ നിങ്ങൾ സമ്മതിച്ചതിനാലാണ് ഇത് ലഭിക്കുന്നത്. ഈ ഇമെയിലുകൾ നിർത്താൻ, നിങ്ങളെ അവരുടെ പട്ടികയിൽ നിന്ന് നീക്കാൻ ${academy}-യോട് ആവശ്യപ്പെടുക.`,
    agreed: (academy: string) =>
      `${academy}-ൽ നിന്ന് സന്ദേശങ്ങൾ ലഭിക്കാൻ നിങ്ങൾ സമ്മതിച്ചതിനാലാണ് ഇത് ലഭിക്കുന്നത്.`,
    unsubscribe: "അൺസബ്സ്ക്രൈബ് ചെയ്യുക",
    tail: "— എപ്പോൾ വേണമെങ്കിലും ഈ ഇമെയിലുകൾ നിർത്താം.",
  },
  fil: {
    subject: (academy: string) => `Isang mensahe mula sa ${academy}`,
    greeting: (n: string) => `Kumusta, ${n}!`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Natanggap mo ito dahil nakipag-ugnayan ka sa ${academy}.`,
    marketing: (academy: string) =>
      `Natanggap mo ito dahil pumayag kang makatanggap ng balita mula sa ${academy}. Para itigil ang mga email na ito, hilingin sa ${academy} na alisin ka sa listahan nito.`,
    agreed: (academy: string) =>
      `Natanggap mo ito dahil pumayag kang makatanggap ng balita mula sa ${academy}.`,
    unsubscribe: "Mag-unsubscribe",
    tail: "sa mga email na ito anumang oras.",
  },
  fa: {
    subject: (academy: string) => `پیامی از ${academy}`,
    greeting: (n: string) => `سلام ${n}،`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `این را دریافت کرده‌اید چون با ${academy} در ارتباط بوده‌اید.`,
    marketing: (academy: string) =>
      `این را دریافت کرده‌اید چون پذیرفته‌اید از ${academy} پیام بگیرید. برای توقف این ایمیل‌ها، از ${academy} بخواهید شما را از فهرستش حذف کند.`,
    agreed: (academy: string) => `این را دریافت کرده‌اید چون پذیرفته‌اید از ${academy} پیام بگیرید.`,
    unsubscribe: "لغو اشتراک",
    tail: "— هر زمان که بخواهید، از این ایمیل‌ها.",
  },
  "zh-Hans": {
    subject: (academy: string) => `来自 ${academy} 的消息`,
    greeting: (n: string) => `${n}，你好：`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `你收到这封邮件，是因为你曾与 ${academy} 联系。`,
    marketing: (academy: string) =>
      `你收到这封邮件，是因为你同意接收 ${academy} 的消息。如需停止接收，请让 ${academy} 将你从其名单中移除。`,
    agreed: (academy: string) => `你收到这封邮件，是因为你同意接收 ${academy} 的消息。`,
    unsubscribe: "退订",
    tail: "——你可以随时退订这些邮件。",
  },
  fr: {
    subject: (academy: string) => `Un message de ${academy}`,
    greeting: (n: string) => `Bonjour ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) =>
      `Vous recevez ceci parce que vous avez été en contact avec ${academy}.`,
    marketing: (academy: string) =>
      `Vous recevez ceci parce que vous avez accepté d’avoir des nouvelles de ${academy}. Pour ne plus recevoir ces e-mails, demandez à ${academy} de vous retirer de sa liste.`,
    agreed: (academy: string) =>
      `Vous recevez ceci parce que vous avez accepté d’avoir des nouvelles de ${academy}.`,
    unsubscribe: "Désabonnez-vous",
    tail: "de ces e-mails à tout moment.",
  },
  es: {
    subject: (academy: string) => `Un mensaje de ${academy}`,
    greeting: (n: string) => `Hola, ${n}:`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Recibes esto porque estuviste en contacto con ${academy}.`,
    marketing: (academy: string) =>
      `Recibes esto porque aceptaste recibir noticias de ${academy}. Para dejar de recibir estos correos, pide a ${academy} que te quite de su lista.`,
    agreed: (academy: string) => `Recibes esto porque aceptaste recibir noticias de ${academy}.`,
    unsubscribe: "Date de baja",
    tail: "de estos correos en cualquier momento.",
  },
  "pt-BR": {
    subject: (academy: string) => `Uma mensagem de ${academy}`,
    greeting: (n: string) => `Olá, ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) =>
      `Você está recebendo isto porque entrou em contato com ${academy}.`,
    marketing: (academy: string) =>
      `Você está recebendo isto porque aceitou receber notícias de ${academy}. Para parar de receber estes e-mails, peça a ${academy} que tire você da lista.`,
    agreed: (academy: string) =>
      `Você está recebendo isto porque aceitou receber notícias de ${academy}.`,
    unsubscribe: "Cancele a inscrição",
    tail: "destes e-mails a qualquer momento.",
  },
  de: {
    subject: (academy: string) => `Eine Nachricht von ${academy}`,
    greeting: (n: string) => `Hallo ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Sie erhalten dies, weil Sie mit ${academy} in Kontakt waren.`,
    marketing: (academy: string) =>
      `Sie erhalten dies, weil Sie zugestimmt haben, von ${academy} zu hören. Um diese E-Mails nicht mehr zu erhalten, bitten Sie ${academy}, Sie von der Liste zu nehmen.`,
    agreed: (academy: string) =>
      `Sie erhalten dies, weil Sie zugestimmt haben, von ${academy} zu hören.`,
    unsubscribe: "Abmelden",
    tail: "– jederzeit von diesen E-Mails.",
  },
  tr: {
    subject: (academy: string) => `${academy} ekibinden bir mesaj`,
    greeting: (n: string) => `Merhaba ${n},`,
    signOff: (sender: string, academy: string) =>
      sender === academy ? `— ${academy}` : `— ${sender}, ${academy}`,
    service: (academy: string) => `Bunu, ${academy} ile iletişimde olduğunuz için alıyorsunuz.`,
    marketing: (academy: string) =>
      `Bunu, ${academy} tarafından bilgilendirilmeyi kabul ettiğiniz için alıyorsunuz. Bu e-postaları durdurmak için ${academy} ekibinden sizi listesinden çıkarmasını isteyin.`,
    agreed: (academy: string) =>
      `Bunu, ${academy} tarafından bilgilendirilmeyi kabul ettiğiniz için alıyorsunuz.`,
    unsubscribe: "Abonelikten çık",
    tail: "— bu e-postalardan istediğiniz zaman.",
  },
});

export const subject = (p: LeadMessageEmailProps) => copy(p.locale).subject(p.academy.name);

export default function LeadMessageEmail(p: LeadMessageEmailProps) {
  const t = copy(p.locale);
  const first = p.recipientName.trim().split(/\s+/)[0] || p.recipientName;
  const unsubscribeUrl = p.purpose === "marketing" ? p.unsubscribeUrl : null;
  return (
    <Layout
      academy={p.academy}
      preview={p.body.split("\n")[0]?.slice(0, 120) ?? subject(p)}
      locale={p.locale}
      mandatoryReason={unsubscribeUrl ? t.agreed(p.academy.name) : t[p.purpose](p.academy.name)}
    >
      <Paragraph>{t.greeting(first)}</Paragraph>
      <Paragraphs text={p.body} />
      <Paragraph muted>
        {t.signOff(personName(p.senderName) ?? p.academy.name, p.academy.name)}
      </Paragraph>
      {unsubscribeUrl ? (
        <Small>
          <InlineLink href={unsubscribeUrl}>{t.unsubscribe}</InlineLink> {t.tail}
        </Small>
      ) : null}
    </Layout>
  );
}

LeadMessageEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  recipientName: "Huda Saleh",
  purpose: "service",
  body: "Thanks for your interest in our U8 football programme.\n\nWe have a free trial session this Saturday at 9:00 — call reception and we'll save Yusuf a place.",
  senderName: "Reem Aziz",
} satisfies LeadMessageEmailProps;
