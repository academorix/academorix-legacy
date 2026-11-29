import { Layout } from "../components/layout";
import { Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Account: a one-time code. Mail clients (Gmail, Apple Mail) offer "copy code" when the code is in
 * the subject and the first line of the body, and the plain-text part carries it too.
 */
export interface OneTimeCodeEmailProps {
  /** The code — a credential: never logged. */
  code: string;
  expiresInMinutes?: number;
  /**
   * Spec 057 V.7: the academy that asked to use this address as the Reply-To on its emails.
   * Set, the mail says what the code is for (the reader may not be a member of the academy).
   */
  replyToFor?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (code: string) => `${code} is your Academorix code`,
    codeLine: (code: string) => `${code} is your Academorix code.`,
    body: (m: number) => `Enter it to continue. It works once, for ${m} minutes.`,
    replyTo: (academy: string) =>
      `${academy} wants replies to its emails to come to this address. Give this code to the person at ${academy} who asked for it; they enter it in Settings, Branding.`,
    replyToReason: "You're getting this because an academy asked to use this address for replies.",
    note: "Didn't ask for this? Ignore this email. Never share the code with anyone.",
    reason: "You're getting this because a code was requested for this address.",
  },
  ar: {
    subject: (code: string) => `${code} هو رمزك في Academorix`,
    codeLine: (code: string) => `${code} هو رمزك في Academorix.`,
    body: (m: number) => `أدخله للمتابعة. يعمل مرة واحدة خلال ${m} دقيقة.`,
    replyTo: (academy: string) =>
      `تريد ${academy} أن تصل الردود على رسائلها إلى هذا العنوان. أعطِ هذا الرمز للشخص الذي طلبه في ${academy} ليدخله في الإعدادات، الهوية.`,
    replyToReason: "تصلك هذه الرسالة لأن أكاديمية طلبت استخدام هذا العنوان لاستقبال الردود.",
    note: "لم تطلب هذا؟ تجاهل هذه الرسالة. لا تشارك الرمز مع أي شخص.",
    reason: "تصلك هذه الرسالة لأن رمزًا طُلب لهذا العنوان.",
  },
  ru: {
    subject: (code: string) => `${code} — ваш код Academorix`,
    codeLine: (code: string) => `${code} — ваш код Academorix.`,
    body: (m: number) => `Введите его, чтобы продолжить. Он действует один раз, ${m} мин.`,
    replyTo: (academy: string) =>
      `${academy} хочет получать ответы на свои письма на этот адрес. Передайте код сотруднику ${academy}, который его запросил: он введёт его в разделе «Настройки», «Брендинг».`,
    replyToReason:
      "Вы получили это письмо, потому что академия запросила этот адрес для получения ответов.",
    note: "Не запрашивали? Проигнорируйте это письмо. Никому не сообщайте код.",
    reason: "Вы получили это письмо, потому что для этого адреса запросили код.",
  },
  hi: {
    subject: (code: string) => `${code} आपका Academorix कोड है`,
    codeLine: (code: string) => `${code} आपका Academorix कोड है।`,
    body: (m: number) => `जारी रखने के लिए इसे दर्ज करें। यह एक बार, ${m} मिनट तक काम करता है।`,
    replyTo: (academy: string) =>
      `${academy} चाहता है कि उसके ईमेल के जवाब इस पते पर आएँ। यह कोड ${academy} के उस व्यक्ति को दें जिसने इसे माँगा है; वे इसे सेटिंग्स, ब्रांडिंग में दर्ज करेंगे।`,
    replyToReason: "आपको यह इसलिए मिला है क्योंकि एक अकादमी ने जवाबों के लिए इस पते का उपयोग करना चाहा है।",
    note: "यह नहीं माँगा था? इस ईमेल को अनदेखा करें। कोड कभी किसी के साथ साझा न करें।",
    reason: "आपको यह इसलिए मिला है क्योंकि इस पते के लिए एक कोड माँगा गया था।",
  },
  ur: {
    subject: (code: string) => `${code} آپ کا Academorix کوڈ ہے`,
    codeLine: (code: string) => `${code} آپ کا Academorix کوڈ ہے۔`,
    body: (m: number) => `جاری رکھنے کے لیے اسے درج کریں۔ یہ ایک بار، ${m} منٹ تک کام کرتا ہے۔`,
    replyTo: (academy: string) =>
      `${academy} چاہتی ہے کہ اس کی ای میلز کے جوابات اس پتے پر آئیں۔ یہ کوڈ ${academy} کے اس شخص کو دیں جس نے اسے مانگا ہے؛ وہ اسے ترتیبات، برانڈنگ میں درج کریں گے۔`,
    replyToReason:
      "آپ کو یہ اس لیے ملا ہے کہ ایک اکیڈمی نے جوابات کے لیے یہ پتہ استعمال کرنے کی درخواست کی ہے۔",
    note: "یہ نہیں مانگا تھا؟ اس ای میل کو نظر انداز کریں۔ کوڈ کبھی کسی کو نہ بتائیں۔",
    reason: "آپ کو یہ اس لیے ملا ہے کہ اس پتے کے لیے ایک کوڈ مانگا گیا تھا۔",
  },
  bn: {
    subject: (code: string) => `${code} আপনার Academorix কোড`,
    codeLine: (code: string) => `${code} আপনার Academorix কোড।`,
    body: (m: number) => `চালিয়ে যেতে এটি লিখুন। এটি একবার, ${m} মিনিটের জন্য কাজ করে।`,
    replyTo: (academy: string) =>
      `${academy} চায় তাদের ইমেলের উত্তর এই ঠিকানায় আসুক। ${academy}-এর যিনি এটি চেয়েছেন তাঁকে এই কোডটি দিন; তিনি এটি সেটিংস, ব্র্যান্ডিং-এ লিখবেন।`,
    replyToReason: "একটি একাডেমি উত্তরের জন্য এই ঠিকানা ব্যবহার করতে চেয়েছে বলে আপনি এটি পাচ্ছেন।",
    note: "এটি চাননি? এই ইমেলটি উপেক্ষা করুন। কোডটি কখনো কাউকে দেবেন না।",
    reason: "এই ঠিকানার জন্য একটি কোড চাওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন।",
  },
  ml: {
    subject: (code: string) => `${code} ആണ് നിങ്ങളുടെ Academorix കോഡ്`,
    codeLine: (code: string) => `${code} ആണ് നിങ്ങളുടെ Academorix കോഡ്.`,
    body: (m: number) => `തുടരാൻ ഇത് നൽകുക. ഇത് ഒരു തവണ, ${m} മിനിറ്റ് പ്രവർത്തിക്കും.`,
    replyTo: (academy: string) =>
      `${academy} അവരുടെ ഇമെയിലുകൾക്കുള്ള മറുപടികൾ ഈ വിലാസത്തിലേക്ക് വരണമെന്ന് ആഗ്രഹിക്കുന്നു. ഇത് ആവശ്യപ്പെട്ട ${academy}-ലെ വ്യക്തിക്ക് ഈ കോഡ് നൽകുക; അവർ ഇത് ക്രമീകരണങ്ങൾ, ബ്രാൻഡിംഗ് എന്നതിൽ നൽകും.`,
    replyToReason: "മറുപടികൾക്കായി ഈ വിലാസം ഉപയോഗിക്കാൻ ഒരു അക്കാദമി ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
    note: "ഇത് ആവശ്യപ്പെട്ടില്ലേ? ഈ ഇമെയിൽ അവഗണിക്കുക. കോഡ് ആരുമായും പങ്കിടരുത്.",
    reason: "ഈ വിലാസത്തിനായി ഒരു കോഡ് ആവശ്യപ്പെട്ടതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (code: string) => `${code} ang iyong Academorix code`,
    codeLine: (code: string) => `${code} ang iyong Academorix code.`,
    body: (m: number) =>
      `Ilagay ito para magpatuloy. Isang beses lang ito gumagana, sa loob ng ${m} minuto.`,
    replyTo: (academy: string) =>
      `Gusto ng ${academy} na dumating sa address na ito ang mga sagot sa mga email nito. Ibigay ang code na ito sa taga-${academy} na humingi nito; ilalagay nila ito sa Settings, Branding.`,
    replyToReason:
      "Natanggap mo ito dahil humiling ang isang academy na gamitin ang address na ito para sa mga sagot.",
    note: "Hindi mo ito hiniling? Balewalain ang email na ito. Huwag kailanman ibahagi ang code kaninuman.",
    reason: "Natanggap mo ito dahil may humiling ng code para sa address na ito.",
  },
  fa: {
    subject: (code: string) => `${code} کد Academorix شماست`,
    codeLine: (code: string) => `${code} کد Academorix شماست.`,
    body: (m: number) => `برای ادامه آن را وارد کنید. فقط یک بار و به مدت ${m} دقیقه کار می‌کند.`,
    replyTo: (academy: string) =>
      `${academy} می‌خواهد پاسخ‌های ایمیل‌هایش به این نشانی بیاید. این کد را به فردی در ${academy} که آن را خواسته است بدهید؛ او آن را در تنظیمات، برندینگ وارد می‌کند.`,
    replyToReason:
      "این را دریافت کرده‌اید چون یک آکادمی خواسته از این نشانی برای پاسخ‌ها استفاده کند.",
    note: "این را درخواست نکرده‌اید؟ این ایمیل را نادیده بگیرید. هرگز کد را با کسی در میان نگذارید.",
    reason: "این را دریافت کرده‌اید چون برای این نشانی کدی درخواست شده است.",
  },
  "zh-Hans": {
    subject: (code: string) => `${code} 是你的 Academorix 验证码`,
    codeLine: (code: string) => `${code} 是你的 Academorix 验证码。`,
    body: (m: number) => `输入验证码以继续。仅可使用一次，${m} 分钟内有效。`,
    replyTo: (academy: string) =>
      `${academy} 希望将其邮件的回复发送到此地址。请将此验证码告诉 ${academy} 中提出请求的人，对方会在“设置 > 品牌”中输入。`,
    replyToReason: "你收到这封邮件，是因为有学院申请使用此地址接收回复。",
    note: "没有申请？请忽略此邮件。切勿与任何人分享验证码。",
    reason: "你收到这封邮件，是因为有人为此地址申请了验证码。",
  },
  fr: {
    subject: (code: string) => `${code} est votre code Academorix`,
    codeLine: (code: string) => `${code} est votre code Academorix.`,
    body: (m: number) =>
      `Saisissez-le pour continuer. Il fonctionne une seule fois, pendant ${m} minutes.`,
    replyTo: (academy: string) =>
      `${academy} souhaite que les réponses à ses e-mails arrivent à cette adresse. Donnez ce code à la personne de ${academy} qui l’a demandé ; elle le saisira dans Paramètres, Image de marque.`,
    replyToReason:
      "Vous recevez ceci parce qu’une académie a demandé à utiliser cette adresse pour les réponses.",
    note: "Vous n’avez rien demandé ? Ignorez cet e-mail. Ne communiquez jamais ce code.",
    reason: "Vous recevez ceci parce qu’un code a été demandé pour cette adresse.",
  },
  es: {
    subject: (code: string) => `${code} es tu código de Academorix`,
    codeLine: (code: string) => `${code} es tu código de Academorix.`,
    body: (m: number) => `Introdúcelo para continuar. Funciona una vez, durante ${m} minutos.`,
    replyTo: (academy: string) =>
      `${academy} quiere que las respuestas a sus correos lleguen a esta dirección. Da este código a la persona de ${academy} que lo pidió; lo introducirá en Configuración, Marca.`,
    replyToReason:
      "Recibes esto porque una academia pidió usar esta dirección para las respuestas.",
    note: "¿No lo pediste? Ignora este correo. No compartas nunca el código con nadie.",
    reason: "Recibes esto porque se pidió un código para esta dirección.",
  },
  "pt-BR": {
    subject: (code: string) => `${code} é seu código do Academorix`,
    codeLine: (code: string) => `${code} é seu código do Academorix.`,
    body: (m: number) => `Digite-o para continuar. Ele funciona uma vez, por ${m} minutos.`,
    replyTo: (academy: string) =>
      `${academy} quer que as respostas aos e-mails dela cheguem a este endereço. Passe este código para a pessoa de ${academy} que pediu; ela vai digitá-lo em Configurações, Marca.`,
    replyToReason:
      "Você está recebendo isto porque uma academia pediu para usar este endereço para respostas.",
    note: "Não pediu isto? Ignore este e-mail. Nunca compartilhe o código com ninguém.",
    reason: "Você está recebendo isto porque um código foi solicitado para este endereço.",
  },
  de: {
    subject: (code: string) => `${code} ist Ihr Academorix-Code`,
    codeLine: (code: string) => `${code} ist Ihr Academorix-Code.`,
    body: (m: number) =>
      `Geben Sie ihn ein, um fortzufahren. Er funktioniert einmal, ${m} Minuten lang.`,
    replyTo: (academy: string) =>
      `${academy} möchte, dass Antworten auf ihre E-Mails an diese Adresse gehen. Geben Sie diesen Code der Person bei ${academy}, die ihn angefordert hat; sie trägt ihn unter Einstellungen, Branding ein.`,
    replyToReason:
      "Sie erhalten dies, weil eine Akademie diese Adresse für Antworten verwenden möchte.",
    note: "Nicht angefordert? Ignorieren Sie diese E-Mail. Geben Sie den Code niemals weiter.",
    reason: "Sie erhalten dies, weil für diese Adresse ein Code angefordert wurde.",
  },
  tr: {
    subject: (code: string) => `${code} Academorix kodunuzdur`,
    codeLine: (code: string) => `${code} Academorix kodunuzdur.`,
    body: (m: number) => `Devam etmek için girin. Yalnızca bir kez, ${m} dakika boyunca çalışır.`,
    replyTo: (academy: string) =>
      `${academy}, e-postalarına gelen yanıtların bu adrese gelmesini istiyor. Bu kodu ${academy} ekibinde kodu isteyen kişiye verin; kişi kodu Ayarlar, Marka bölümüne girecek.`,
    replyToReason: "Bunu, bir akademi yanıtlar için bu adresi kullanmak istediği için alıyorsunuz.",
    note: "Bunu istemediniz mi? Bu e-postayı yok sayın. Kodu asla kimseyle paylaşmayın.",
    reason: "Bunu, bu adres için bir kod istendiği için alıyorsunuz.",
  },
});

export const subject = (p: OneTimeCodeEmailProps) => copy(p.locale).subject(p.code);

export default function OneTimeCodeEmail(p: OneTimeCodeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={null}
      preview={t.codeLine(p.code)}
      locale={p.locale}
      mandatoryReason={p.replyToFor ? t.replyToReason : t.reason}
    >
      <Title>{t.codeLine(p.code)}</Title>
      {p.replyToFor ? <Paragraph>{t.replyTo(p.replyToFor)}</Paragraph> : null}
      <Paragraph>{t.body(p.expiresInMinutes ?? 10)}</Paragraph>
      <Note>{t.note}</Note>
    </Layout>
  );
}

OneTimeCodeEmail.PreviewProps = { code: "123456" } satisfies OneTimeCodeEmailProps;
