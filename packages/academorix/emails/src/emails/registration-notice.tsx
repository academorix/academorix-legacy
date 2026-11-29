import { Layout, type Academy } from "../components/layout";
import { Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Academy → a guardian about a registration request they made: it arrived, or it was declined.
 * Also the one email a guardian from the public link (no account yet) gets, so it carries no link
 * into the app. Deliberately names no child and gives no decline reason: the address may have been
 * typed by anyone, and detail belongs in the app or on a call with the academy.
 */
export interface RegistrationNoticeEmailProps {
  academy: Academy;
  kind: "received" | "declined";
  /** Omit (or null) for a generic greeting; never pass text typed by an unverified address. */
  recipientFirstName?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} received your registration request`
        : `An update on your registration with ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "We'll review it and get back to you."
        : "Please contact the academy for details.",
    eyebrow: { received: "Registration", declined: "Registration update" },
    title: {
      received: "We've received your request",
      declined: "An update on your registration",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Hi ${p.recipientFirstName}` : "Hi"}, thank you. ${p.academy.name} has your registration request and will review it. We'll email you as soon as there's a decision.`
        : `${p.recipientFirstName ? `Hi ${p.recipientFirstName}` : "Hi"}, ${p.academy.name} can't offer a place for this registration request. Please contact the academy if you'd like to talk it through.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `You're getting this because this address was used for a registration request with ${p.academy.name}.`,
  },
  ar: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `استلمت ${p.academy.name} طلب التسجيل الخاص بك`
        : `تحديث بشأن تسجيلك في ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received" ? "سنراجعه ونعود إليك." : "يُرجى التواصل مع الأكاديمية لمعرفة التفاصيل.",
    eyebrow: { received: "التسجيل", declined: "تحديث التسجيل" },
    title: {
      received: "استلمنا طلبك",
      declined: "تحديث بشأن تسجيلك",
    },
    body: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `مرحباً ${p.recipientFirstName}` : "مرحباً"}، شكراً لك. وصل طلب التسجيل إلى ${p.academy.name} وستراجعه. سنراسلك فور اتخاذ القرار.`
        : `${p.recipientFirstName ? `مرحباً ${p.recipientFirstName}` : "مرحباً"}، تعذّر على ${p.academy.name} تقديم مكان لطلب التسجيل هذا. يُرجى التواصل مع الأكاديمية إن رغبت في مناقشة الأمر.`,
    reason: (p: RegistrationNoticeEmailProps) =>
      `تصلك هذه الرسالة لأن هذا العنوان استُخدم في طلب تسجيل لدى ${p.academy.name}.`,
  },
  ru: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} получила вашу заявку на регистрацию`
        : `Новости о вашей регистрации в ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Мы рассмотрим её и свяжемся с вами."
        : "Подробности уточните в академии.",
    eyebrow: { received: "Регистрация", declined: "Новости о регистрации" },
    title: {
      received: "Мы получили вашу заявку",
      declined: "Новости о вашей регистрации",
    },
    body: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Привет, ${p.recipientFirstName}` : "Здравствуйте"}! Спасибо. ${p.academy.name} получила вашу заявку на регистрацию и рассмотрит её. Мы напишем вам, как только будет решение.`
        : `${p.recipientFirstName ? `Привет, ${p.recipientFirstName}` : "Здравствуйте"}! ${p.academy.name} не может предложить место по этой заявке. Свяжитесь с академией, если хотите обсудить это.`,
    reason: (p: RegistrationNoticeEmailProps) =>
      `Вы получили это письмо, потому что этот адрес был указан в заявке на регистрацию в ${p.academy.name}.`,
  },
  hi: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} को आपका पंजीकरण अनुरोध मिल गया है`
        : `${p.academy.name} में आपके पंजीकरण पर अपडेट`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "हम इसकी समीक्षा करके आपसे संपर्क करेंगे।"
        : "विवरण के लिए कृपया अकादमी से संपर्क करें।",
    eyebrow: { received: "पंजीकरण", declined: "पंजीकरण अपडेट" },
    title: { received: "हमें आपका अनुरोध मिल गया है", declined: "आपके पंजीकरण पर अपडेट" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `नमस्ते ${p.recipientFirstName}` : "नमस्ते"}, धन्यवाद। ${p.academy.name} को आपका पंजीकरण अनुरोध मिल गया है और वह उसकी समीक्षा करेगी। निर्णय होते ही हम आपको ईमेल करेंगे।`
        : `${p.recipientFirstName ? `नमस्ते ${p.recipientFirstName}` : "नमस्ते"}, ${p.academy.name} इस पंजीकरण अनुरोध के लिए जगह नहीं दे सकती। अगर आप इस पर बात करना चाहें, तो कृपया अकादमी से संपर्क करें।`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `आपको यह इसलिए मिला है क्योंकि इस पते का उपयोग ${p.academy.name} में पंजीकरण अनुरोध के लिए किया गया था।`,
  },
  ur: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} کو آپ کی رجسٹریشن کی درخواست مل گئی ہے`
        : `${p.academy.name} کے ساتھ آپ کی رجسٹریشن کے بارے میں اپ ڈیٹ`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "ہم اس کا جائزہ لے کر آپ سے رابطہ کریں گے۔"
        : "تفصیلات کے لیے براہ کرم اکیڈمی سے رابطہ کریں۔",
    eyebrow: { received: "رجسٹریشن", declined: "رجسٹریشن اپ ڈیٹ" },
    title: {
      received: "ہمیں آپ کی درخواست مل گئی ہے",
      declined: "آپ کی رجسٹریشن کے بارے میں اپ ڈیٹ",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `السلام علیکم ${p.recipientFirstName}` : "السلام علیکم"}، شکریہ۔ ${p.academy.name} کو آپ کی رجسٹریشن کی درخواست مل گئی ہے اور وہ اس کا جائزہ لے گی۔ فیصلہ ہوتے ہی ہم آپ کو ای میل کریں گے۔`
        : `${p.recipientFirstName ? `السلام علیکم ${p.recipientFirstName}` : "السلام علیکم"}، ${p.academy.name} اس رجسٹریشن کی درخواست کے لیے جگہ پیش نہیں کر سکتی۔ اگر آپ اس پر بات کرنا چاہیں تو براہ کرم اکیڈمی سے رابطہ کریں۔`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `آپ کو یہ اس لیے ملا ہے کہ یہ پتہ ${p.academy.name} میں رجسٹریشن کی درخواست کے لیے استعمال ہوا تھا۔`,
  },
  bn: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} আপনার নিবন্ধনের অনুরোধ পেয়েছে`
        : `${p.academy.name}-এ আপনার নিবন্ধন সম্পর্কে আপডেট`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "আমরা এটি পর্যালোচনা করে আপনাকে জানাব।"
        : "বিস্তারিত জানতে অনুগ্রহ করে একাডেমির সঙ্গে যোগাযোগ করুন।",
    eyebrow: { received: "নিবন্ধন", declined: "নিবন্ধন আপডেট" },
    title: { received: "আমরা আপনার অনুরোধ পেয়েছি", declined: "আপনার নিবন্ধন সম্পর্কে আপডেট" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `নমস্কার ${p.recipientFirstName}` : "নমস্কার"}, ধন্যবাদ। ${p.academy.name} আপনার নিবন্ধনের অনুরোধ পেয়েছে এবং পর্যালোচনা করবে। সিদ্ধান্ত হলেই আমরা আপনাকে ইমেল করব।`
        : `${p.recipientFirstName ? `নমস্কার ${p.recipientFirstName}` : "নমস্কার"}, ${p.academy.name} এই নিবন্ধনের অনুরোধের জন্য জায়গা দিতে পারছে না। এ বিষয়ে কথা বলতে চাইলে অনুগ্রহ করে একাডেমির সঙ্গে যোগাযোগ করুন।`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `${p.academy.name}-এ নিবন্ধনের অনুরোধে এই ঠিকানা ব্যবহার করা হয়েছিল বলে আপনি এটি পাচ্ছেন।`,
  },
  ml: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name}-ന് നിങ്ങളുടെ രജിസ്ട്രേഷൻ അഭ്യർത്ഥന ലഭിച്ചു`
        : `${p.academy.name}-ലെ നിങ്ങളുടെ രജിസ്ട്രേഷനെക്കുറിച്ചുള്ള അപ്ഡേറ്റ്`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "ഞങ്ങൾ ഇത് പരിശോധിച്ച് നിങ്ങളെ അറിയിക്കും."
        : "വിശദാംശങ്ങൾക്കായി ദയവായി അക്കാദമിയെ ബന്ധപ്പെടുക.",
    eyebrow: { received: "രജിസ്ട്രേഷൻ", declined: "രജിസ്ട്രേഷൻ അപ്ഡേറ്റ്" },
    title: { received: "നിങ്ങളുടെ അഭ്യർത്ഥന ലഭിച്ചു", declined: "നിങ്ങളുടെ രജിസ്ട്രേഷനെക്കുറിച്ചുള്ള അപ്ഡേറ്റ്" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `നമസ്കാരം ${p.recipientFirstName}` : "നമസ്കാരം"}, നന്ദി. ${p.academy.name}-ന് നിങ്ങളുടെ രജിസ്ട്രേഷൻ അഭ്യർത്ഥന ലഭിച്ചു, അവർ അത് പരിശോധിക്കും. തീരുമാനമായാലുടൻ ഞങ്ങൾ ഇമെയിൽ ചെയ്യും.`
        : `${p.recipientFirstName ? `നമസ്കാരം ${p.recipientFirstName}` : "നമസ്കാരം"}, ഈ രജിസ്ട്രേഷൻ അഭ്യർത്ഥനയ്ക്ക് ${p.academy.name}-ന് ഒരു സ്ഥാനം നൽകാനാവില്ല. ഇതേക്കുറിച്ച് സംസാരിക്കണമെങ്കിൽ ദയവായി അക്കാദമിയെ ബന്ധപ്പെടുക.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `${p.academy.name}-ലെ ഒരു രജിസ്ട്രേഷൻ അഭ്യർത്ഥനയ്ക്കായി ഈ വിലാസം ഉപയോഗിച്ചതിനാലാണ് ഇത് ലഭിക്കുന്നത്.`,
  },
  fil: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `Natanggap ng ${p.academy.name} ang iyong registration request`
        : `Update sa iyong registration sa ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Susuriin namin ito at babalikan ka namin."
        : "Pakikontak ang academy para sa mga detalye.",
    eyebrow: { received: "Registration", declined: "Update sa registration" },
    title: {
      received: "Natanggap namin ang iyong request",
      declined: "Update sa iyong registration",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Kumusta, ${p.recipientFirstName}` : "Kumusta"}! Salamat. Natanggap ng ${p.academy.name} ang iyong registration request at susuriin nila ito. Mag-e-email kami kapag may desisyon na.`
        : `${p.recipientFirstName ? `Kumusta, ${p.recipientFirstName}` : "Kumusta"}! Hindi makapag-alok ang ${p.academy.name} ng puwesto para sa registration request na ito. Pakikontak ang academy kung gusto mo itong pag-usapan.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Natanggap mo ito dahil ginamit ang address na ito sa isang registration request sa ${p.academy.name}.`,
  },
  fa: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} درخواست ثبت‌نام شما را دریافت کرد`
        : `خبر تازه درباره ثبت‌نام شما در ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "آن را بررسی می‌کنیم و به شما خبر می‌دهیم."
        : "برای جزئیات لطفاً با آکادمی تماس بگیرید.",
    eyebrow: { received: "ثبت‌نام", declined: "به‌روزرسانی ثبت‌نام" },
    title: { received: "درخواست شما را دریافت کردیم", declined: "خبر تازه درباره ثبت‌نام شما" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `سلام ${p.recipientFirstName}` : "سلام"}، سپاس. ${p.academy.name} درخواست ثبت‌نام شما را دریافت کرده و آن را بررسی می‌کند. به محض تصمیم‌گیری به شما ایمیل می‌زنیم.`
        : `${p.recipientFirstName ? `سلام ${p.recipientFirstName}` : "سلام"}، ${p.academy.name} نمی‌تواند برای این درخواست ثبت‌نام جایی ارائه دهد. اگر می‌خواهید درباره‌اش صحبت کنید، لطفاً با آکادمی تماس بگیرید.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `این را دریافت کرده‌اید چون این نشانی برای درخواست ثبت‌نام در ${p.academy.name} به کار رفته است.`,
  },
  "zh-Hans": {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} 已收到你的报名申请`
        : `关于你在 ${p.academy.name} 报名的最新情况`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received" ? "我们会审核后尽快回复你。" : "详情请联系学院。",
    eyebrow: { received: "报名", declined: "报名更新" },
    title: { received: "我们已收到你的申请", declined: "关于你报名的最新情况" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `${p.recipientFirstName}，你好` : "你好"}：感谢你。${p.academy.name} 已收到你的报名申请并将进行审核。一有结果，我们会立即发邮件通知你。`
        : `${p.recipientFirstName ? `${p.recipientFirstName}，你好` : "你好"}：${p.academy.name} 无法为此报名申请提供名额。如需进一步沟通，请联系学院。`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `你收到这封邮件，是因为此地址曾用于向 ${p.academy.name} 提交报名申请。`,
  },
  fr: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} a bien reçu votre demande d’inscription`
        : `Point sur votre inscription chez ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Nous l’examinons et revenons vers vous."
        : "Contactez l’académie pour en savoir plus.",
    eyebrow: { received: "Inscription", declined: "Point sur l’inscription" },
    title: {
      received: "Nous avons bien reçu votre demande",
      declined: "Point sur votre inscription",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Bonjour ${p.recipientFirstName}` : "Bonjour"}, merci. ${p.academy.name} a bien reçu votre demande d’inscription et va l’examiner. Nous vous écrirons dès qu’une décision sera prise.`
        : `${p.recipientFirstName ? `Bonjour ${p.recipientFirstName}` : "Bonjour"}, ${p.academy.name} ne peut pas proposer de place pour cette demande d’inscription. Contactez l’académie si vous souhaitez en parler.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Vous recevez ceci parce que cette adresse a été utilisée pour une demande d’inscription chez ${p.academy.name}.`,
  },
  es: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} recibió tu solicitud de inscripción`
        : `Novedades sobre tu inscripción en ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "La revisaremos y te responderemos."
        : "Contacta con la academia para más detalles.",
    eyebrow: { received: "Inscripción", declined: "Novedades de la inscripción" },
    title: { received: "Hemos recibido tu solicitud", declined: "Novedades sobre tu inscripción" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Hola, ${p.recipientFirstName}` : "Hola"}: gracias. ${p.academy.name} tiene tu solicitud de inscripción y la revisará. Te escribiremos en cuanto haya una decisión.`
        : `${p.recipientFirstName ? `Hola, ${p.recipientFirstName}` : "Hola"}: ${p.academy.name} no puede ofrecer una plaza para esta solicitud de inscripción. Contacta con la academia si quieres hablarlo.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Recibes esto porque esta dirección se usó en una solicitud de inscripción en ${p.academy.name}.`,
  },
  "pt-BR": {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} recebeu seu pedido de matrícula`
        : `Atualização sobre sua matrícula em ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Vamos analisar e retornar para você."
        : "Entre em contato com a academia para mais detalhes.",
    eyebrow: { received: "Matrícula", declined: "Atualização da matrícula" },
    title: { received: "Recebemos seu pedido", declined: "Atualização sobre sua matrícula" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Olá, ${p.recipientFirstName}` : "Olá"}! Obrigado. ${p.academy.name} recebeu seu pedido de matrícula e vai analisá-lo. Enviaremos um e-mail assim que houver uma decisão.`
        : `${p.recipientFirstName ? `Olá, ${p.recipientFirstName}` : "Olá"}! ${p.academy.name} não pode oferecer uma vaga para este pedido de matrícula. Entre em contato com a academia se quiser conversar sobre isso.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Você está recebendo isto porque este endereço foi usado em um pedido de matrícula em ${p.academy.name}.`,
  },
  de: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} hat Ihre Anmeldung erhalten`
        : `Neuigkeiten zu Ihrer Anmeldung bei ${p.academy.name}`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "Wir prüfen sie und melden uns bei Ihnen."
        : "Bitte wenden Sie sich für Details an die Akademie.",
    eyebrow: { received: "Anmeldung", declined: "Neuigkeiten zur Anmeldung" },
    title: {
      received: "Wir haben Ihre Anfrage erhalten",
      declined: "Neuigkeiten zu Ihrer Anmeldung",
    },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Hallo ${p.recipientFirstName}` : "Hallo"}, vielen Dank. ${p.academy.name} hat Ihre Anmeldung erhalten und wird sie prüfen. Wir schreiben Ihnen, sobald eine Entscheidung gefallen ist.`
        : `${p.recipientFirstName ? `Hallo ${p.recipientFirstName}` : "Hallo"}, ${p.academy.name} kann für diese Anmeldung leider keinen Platz anbieten. Bitte wenden Sie sich an die Akademie, wenn Sie darüber sprechen möchten.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Sie erhalten dies, weil diese Adresse für eine Anmeldung bei ${p.academy.name} verwendet wurde.`,
  },
  tr: {
    subject: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? `${p.academy.name} kayıt talebinizi aldı`
        : `${p.academy.name} kaydınızla ilgili güncelleme`,
    preview: (p: RegistrationNoticeEmailProps) =>
      p.kind === "received"
        ? "İnceleyip size dönüş yapacağız."
        : "Ayrıntılar için lütfen akademiyle iletişime geçin.",
    eyebrow: { received: "Kayıt", declined: "Kayıt güncellemesi" },
    title: { received: "Talebinizi aldık", declined: "Kaydınızla ilgili güncelleme" },
    body: (p: RegistrationNoticeEmailProps): string =>
      p.kind === "received"
        ? `${p.recipientFirstName ? `Merhaba ${p.recipientFirstName}` : "Merhaba"}, teşekkürler. ${p.academy.name} kayıt talebinizi aldı ve inceleyecek. Karar verilir verilmez size e-posta göndereceğiz.`
        : `${p.recipientFirstName ? `Merhaba ${p.recipientFirstName}` : "Merhaba"}, ${p.academy.name} bu kayıt talebi için yer sunamıyor. Konuşmak isterseniz lütfen akademiyle iletişime geçin.`,
    reason: (p: RegistrationNoticeEmailProps): string =>
      `Bunu, bu adres ${p.academy.name} için bir kayıt talebinde kullanıldığı için alıyorsunuz.`,
  },
});

export const subject = (p: RegistrationNoticeEmailProps) => copy(p.locale).subject(p);

export default function RegistrationNoticeEmail(p: RegistrationNoticeEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      mandatoryReason={t.reason(p)}
      eyebrow={{
        label: t.eyebrow[p.kind],
        tone: p.kind === "received" ? "success" : "neutral",
      }}
    >
      <Title>{t.title[p.kind]}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
    </Layout>
  );
}

RegistrationNoticeEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  kind: "received",
  recipientFirstName: "Sara",
} satisfies RegistrationNoticeEmailProps;
