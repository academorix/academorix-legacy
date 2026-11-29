import { Layout } from "../components/layout";
import { Cta, InlineLink, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Academorix → the founder, once their academy is created: what to do next. Academorix's own
 * mail (no academy frame): the academy doesn't exist for its members yet. Links come from server
 * config (the console origin), never from the request.
 */
export interface AcademyWelcomeEmailProps {
  academyName: string;
  founderFirstName: string;
  /** The console home for this academy. */
  consoleUrl: string;
  /** Finish the setup checklist and go live. */
  setupUrl: string;
  /** Import athletes and families. */
  importUrl: string;
  /** Invite the coaches and front desk. */
  inviteStaffUrl: string;
  /**
   * ACA-2135: a founding academy's free months end on this day (pre-formatted). Set, the intro
   * says the academy is a founding academy free until then; absent, the standard 15-day trial.
   */
  foundingEndsOn?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} is ready on Academorix`,
    preview: "Three steps to get your academy running.",
    eyebrow: "Welcome",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} is ready`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    intro:
      "Your academy is created and your 15-day trial has started. Families see nothing until you mark it live, so take your time. Three steps to start:",
    introFounding: (date: string) =>
      `Your academy is created as a founding academy: free until ${date}, no card needed. Families see nothing until you mark it live, so take your time. Three steps to start:`,
    steps: {
      setup: "Finish setup and go live",
      import: "Import your athletes and families",
      invite: "Invite your coaches and front desk",
    },
    cta: "Open your console",
    reason: "You're getting this because you created an academy on Academorix.",
  },
  ar: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} جاهزة على Academorix`,
    preview: "ثلاث خطوات لتشغيل أكاديميتك.",
    eyebrow: "أهلاً بك",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} جاهزة`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    intro:
      "تم إنشاء أكاديميتك وبدأت فترتك التجريبية (١٥ يوماً). لن تظهر الأكاديمية للعائلات حتى تُفعّلها، فخذ وقتك. ثلاث خطوات للبدء:",
    introFounding: (date: string) =>
      `تم إنشاء أكاديميتك كأكاديمية مؤسِّسة: مجاناً حتى ${date}، دون حاجة إلى بطاقة. لن تظهر الأكاديمية للعائلات حتى تُفعّلها، فخذ وقتك. ثلاث خطوات للبدء:`,
    steps: {
      setup: "أكمل الإعداد وابدأ التشغيل",
      import: "استورد اللاعبين والعائلات",
      invite: "ادعُ المدرّبين وموظفي الاستقبال",
    },
    cta: "فتح لوحة التحكم",
    reason: "تصلك هذه الرسالة لأنك أنشأت أكاديمية على Academorix.",
  },
  ru: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} готова в Academorix`,
    preview: "Три шага, чтобы запустить вашу академию.",
    eyebrow: "Добро пожаловать",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} готова`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    intro:
      "Ваша академия создана, 15-дневный пробный период начался. Семьи ничего не увидят, пока вы не запустите академию, так что не торопитесь. Три шага для начала:",
    introFounding: (date: string) =>
      `Ваша академия создана как академия-основатель: бесплатно до ${date}, без карты. Семьи ничего не увидят, пока вы не запустите академию, так что не торопитесь. Три шага для начала:`,
    steps: {
      setup: "Завершите настройку и запустите академию",
      import: "Импортируйте спортсменов и семьи",
      invite: "Пригласите тренеров и администраторов",
    },
    cta: "Открыть консоль",
    reason: "Вы получили это письмо, потому что создали академию в Academorix.",
  },

  hi: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} Academorix पर तैयार है`,
    preview: "अपनी अकादमी शुरू करने के तीन चरण।",
    eyebrow: "स्वागत है",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} तैयार है`,
    greeting: (n: string) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    intro:
      "आपकी अकादमी बन गई है और आपका 15-दिन का ट्रायल शुरू हो गया है। जब तक आप इसे लाइव नहीं करते, परिवारों को कुछ नहीं दिखता, इसलिए आराम से करें। शुरू करने के तीन चरण:",
    introFounding: (date: string) =>
      `आपकी अकादमी एक संस्थापक अकादमी के रूप में बन गई है: ${date} तक मुफ़्त, कार्ड की ज़रूरत नहीं। जब तक आप इसे लाइव नहीं करते, परिवारों को कुछ नहीं दिखता, इसलिए आराम से करें। शुरू करने के तीन चरण:`,
    steps: {
      setup: "सेटअप पूरा करें और लाइव करें",
      import: "अपने खिलाड़ियों और परिवारों को इम्पोर्ट करें",
      invite: "अपने कोच और फ़्रंट डेस्क को आमंत्रित करें",
    },
    cta: "अपना कंसोल खोलें",
    reason: "आपको यह ईमेल इसलिए मिला है क्योंकि आपने Academorix पर एक अकादमी बनाई है।",
  },
  ur: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} Academorix پر تیار ہے`,
    preview: "اپنی اکیڈمی شروع کرنے کے تین مراحل۔",
    eyebrow: "خوش آمدید",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} تیار ہے`,
    greeting: (n: string) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    intro:
      "آپ کی اکیڈمی بن گئی ہے اور آپ کا 15 دن کا ٹرائل شروع ہو گیا ہے۔ جب تک آپ اسے لائیو نہیں کرتے، خاندانوں کو کچھ نظر نہیں آتا، اس لیے آرام سے کریں۔ شروع کرنے کے تین مراحل:",
    introFounding: (date: string) =>
      `آپ کی اکیڈمی بانی اکیڈمی کے طور پر بن گئی ہے: ${date} تک مفت، کارڈ کی ضرورت نہیں۔ جب تک آپ اسے لائیو نہیں کرتے، خاندانوں کو کچھ نظر نہیں آتا، اس لیے آرام سے کریں۔ شروع کرنے کے تین مراحل:`,
    steps: {
      setup: "سیٹ اپ مکمل کریں اور لائیو کریں",
      import: "اپنے کھلاڑی اور خاندان امپورٹ کریں",
      invite: "اپنے کوچز اور فرنٹ ڈیسک کو مدعو کریں",
    },
    cta: "اپنا کنسول کھولیں",
    reason: "آپ کو یہ ای میل اس لیے ملی ہے کہ آپ نے Academorix پر ایک اکیڈمی بنائی ہے۔",
  },
  bn: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} Academorix-এ প্রস্তুত`,
    preview: "আপনার একাডেমি চালু করার তিনটি ধাপ।",
    eyebrow: "স্বাগতম",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} প্রস্তুত`,
    greeting: (n: string) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    intro:
      "আপনার একাডেমি তৈরি হয়েছে এবং আপনার 15 দিনের ট্রায়াল শুরু হয়েছে। আপনি লাইভ না করা পর্যন্ত পরিবারগুলো কিছুই দেখতে পায় না, তাই সময় নিন। শুরু করার তিনটি ধাপ:",
    introFounding: (date: string) =>
      `আপনার একাডেমি একটি প্রতিষ্ঠাতা একাডেমি হিসেবে তৈরি হয়েছে: ${date} পর্যন্ত ফ্রি, কোনো কার্ড লাগবে না। আপনি লাইভ না করা পর্যন্ত পরিবারগুলো কিছুই দেখতে পায় না, তাই সময় নিন। শুরু করার তিনটি ধাপ:`,
    steps: {
      setup: "সেটআপ শেষ করে লাইভ করুন",
      import: "আপনার খেলোয়াড় ও পরিবারদের ইমপোর্ট করুন",
      invite: "আপনার কোচ ও ফ্রন্ট ডেস্ককে আমন্ত্রণ জানান",
    },
    cta: "আপনার কনসোল খুলুন",
    reason: "আপনি Academorix-এ একটি একাডেমি তৈরি করেছেন বলে এই ইমেলটি পাচ্ছেন।",
  },
  ml: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} Academorix-ൽ തയ്യാറാണ്`,
    preview: "നിങ്ങളുടെ അക്കാദമി ആരംഭിക്കാൻ മൂന്ന് ഘട്ടങ്ങൾ.",
    eyebrow: "സ്വാഗതം",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} തയ്യാറാണ്`,
    greeting: (n: string) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    intro:
      "നിങ്ങളുടെ അക്കാദമി സൃഷ്ടിച്ചു, 15 ദിവസത്തെ ട്രയൽ ആരംഭിച്ചു. നിങ്ങൾ ലൈവ് ആക്കുന്നതുവരെ കുടുംബങ്ങൾ ഒന്നും കാണില്ല, അതിനാൽ സമയമെടുക്കാം. ആരംഭിക്കാൻ മൂന്ന് ഘട്ടങ്ങൾ:",
    introFounding: (date: string) =>
      `നിങ്ങളുടെ അക്കാദമി ഒരു സ്ഥാപക അക്കാദമിയായി സൃഷ്ടിച്ചു: ${date} വരെ സൗജന്യം, കാർഡ് ആവശ്യമില്ല. നിങ്ങൾ ലൈവ് ആക്കുന്നതുവരെ കുടുംബങ്ങൾ ഒന്നും കാണില്ല, അതിനാൽ സമയമെടുക്കാം. ആരംഭിക്കാൻ മൂന്ന് ഘട്ടങ്ങൾ:`,
    steps: {
      setup: "സജ്ജീകരണം പൂർത്തിയാക്കി ലൈവ് ആക്കുക",
      import: "നിങ്ങളുടെ കായികതാരങ്ങളെയും കുടുംബങ്ങളെയും ഇമ്പോർട്ട് ചെയ്യുക",
      invite: "നിങ്ങളുടെ പരിശീലകരെയും ഫ്രണ്ട് ഡെസ്കിനെയും ക്ഷണിക്കുക",
    },
    cta: "നിങ്ങളുടെ കൺസോൾ തുറക്കുക",
    reason: "Academorix-ൽ നിങ്ങൾ ഒരു അക്കാദമി സൃഷ്ടിച്ചതിനാലാണ് ഇത് ലഭിക്കുന്നത്.",
  },
  fil: {
    subject: (p: AcademyWelcomeEmailProps) => `Handa na ang ${p.academyName} sa Academorix`,
    preview: "Tatlong hakbang para mapatakbo ang iyong academy.",
    eyebrow: "Maligayang pagdating",
    title: (p: AcademyWelcomeEmailProps) => `Handa na ang ${p.academyName}`,
    greeting: (n: string) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    intro:
      "Nagawa na ang iyong academy at nagsimula na ang iyong 15-araw na trial. Walang makikita ang mga pamilya hangga't hindi mo ito ginagawang live, kaya maglaan ng oras. Tatlong hakbang para magsimula:",
    introFounding: (date: string) =>
      `Nagawa na ang iyong academy bilang founding academy: libre hanggang ${date}, walang kailangang card. Walang makikita ang mga pamilya hangga't hindi mo ito ginagawang live, kaya maglaan ng oras. Tatlong hakbang para magsimula:`,
    steps: {
      setup: "Tapusin ang setup at mag-live",
      import: "I-import ang iyong mga atleta at pamilya",
      invite: "Imbitahan ang iyong mga coach at front desk",
    },
    cta: "Buksan ang iyong console",
    reason: "Natanggap mo ito dahil gumawa ka ng academy sa Academorix.",
  },
  fa: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} در Academorix آماده است`,
    preview: "سه گام برای راه‌اندازی آکادمی شما.",
    eyebrow: "خوش آمدید",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} آماده است`,
    greeting: (n: string) => (n ? `سلام ${n}،` : "سلام،"),
    intro:
      "آکادمی شما ساخته شد و دوره آزمایشی ۱۵ روزه شما آغاز شده است. تا وقتی آن را فعال نکنید، خانواده‌ها چیزی نمی‌بینند؛ پس با خیال راحت پیش بروید. سه گام برای شروع:",
    introFounding: (date: string) =>
      `آکادمی شما به‌عنوان آکادمی مؤسس ساخته شد: تا ${date} رایگان، بدون نیاز به کارت. تا وقتی آن را فعال نکنید، خانواده‌ها چیزی نمی‌بینند؛ پس با خیال راحت پیش بروید. سه گام برای شروع:`,
    steps: {
      setup: "راه‌اندازی را کامل و آکادمی را فعال کنید",
      import: "ورزشکاران و خانواده‌هایتان را وارد کنید",
      invite: "مربیان و کارکنان پذیرش را دعوت کنید",
    },
    cta: "باز کردن کنسول",
    reason: "این ایمیل را دریافت کرده‌اید چون در Academorix یک آکادمی ساخته‌اید.",
  },
  "zh-Hans": {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} 已在 Academorix 上准备就绪`,
    preview: "三步让你的学院运转起来。",
    eyebrow: "欢迎",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} 已准备就绪`,
    greeting: (n: string) => (n ? `${n}，你好：` : "你好："),
    intro:
      "你的学院已创建，15 天试用期已开始。在你将其设为上线之前，家庭看不到任何内容，所以不必着急。开始的三个步骤：",
    introFounding: (date: string) =>
      `你的学院已作为创始学院创建：${date} 前免费，无需银行卡。在你将其设为上线之前，家庭看不到任何内容，所以不必着急。开始的三个步骤：`,
    steps: {
      setup: "完成设置并上线",
      import: "导入你的运动员和家庭",
      invite: "邀请你的教练和前台",
    },
    cta: "打开你的控制台",
    reason: "你收到这封邮件，是因为你在 Academorix 上创建了一个学院。",
  },
  fr: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} est prête sur Academorix`,
    preview: "Trois étapes pour lancer votre académie.",
    eyebrow: "Bienvenue",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} est prête`,
    greeting: (n: string) => (n ? `Bonjour ${n},` : "Bonjour,"),
    intro:
      "Votre académie est créée et votre essai de 15 jours a commencé. Les familles ne voient rien tant que vous ne la mettez pas en ligne : prenez votre temps. Trois étapes pour commencer :",
    introFounding: (date: string) =>
      `Votre académie est créée en tant qu'académie fondatrice : gratuite jusqu'au ${date}, sans carte. Les familles ne voient rien tant que vous ne la mettez pas en ligne : prenez votre temps. Trois étapes pour commencer :`,
    steps: {
      setup: "Terminer la configuration et mettre en ligne",
      import: "Importer vos athlètes et vos familles",
      invite: "Inviter vos entraîneurs et l’accueil",
    },
    cta: "Ouvrir votre console",
    reason: "Vous recevez cet e-mail parce que vous avez créé une académie sur Academorix.",
  },
  es: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} está lista en Academorix`,
    preview: "Tres pasos para poner en marcha tu academia.",
    eyebrow: "Bienvenida",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} está lista`,
    greeting: (n: string) => (n ? `Hola, ${n}:` : "Hola:"),
    intro:
      "Tu academia está creada y tu prueba de 15 días ha comenzado. Las familias no ven nada hasta que la publiques, así que tómate tu tiempo. Tres pasos para empezar:",
    introFounding: (date: string) =>
      `Tu academia está creada como academia fundadora: gratis hasta el ${date}, sin tarjeta. Las familias no ven nada hasta que la publiques, así que tómate tu tiempo. Tres pasos para empezar:`,
    steps: {
      setup: "Termina la configuración y publícala",
      import: "Importa a tus deportistas y familias",
      invite: "Invita a tus entrenadores y a recepción",
    },
    cta: "Abrir tu consola",
    reason: "Recibes este correo porque creaste una academia en Academorix.",
  },
  "pt-BR": {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} está pronta no Academorix`,
    preview: "Três passos para colocar sua academia para funcionar.",
    eyebrow: "Boas-vindas",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} está pronta`,
    greeting: (n: string) => (n ? `Olá, ${n},` : "Olá,"),
    intro:
      "Sua academia foi criada e seu teste de 15 dias começou. As famílias não veem nada até você publicá-la, então vá com calma. Três passos para começar:",
    introFounding: (date: string) =>
      `Sua academia foi criada como academia fundadora: grátis até ${date}, sem cartão. As famílias não veem nada até você publicá-la, então vá com calma. Três passos para começar:`,
    steps: {
      setup: "Conclua a configuração e publique",
      import: "Importe seus atletas e famílias",
      invite: "Convide seus treinadores e a recepção",
    },
    cta: "Abrir seu console",
    reason: "Você está recebendo este e-mail porque criou uma academia no Academorix.",
  },
  de: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} ist auf Academorix bereit`,
    preview: "Drei Schritte, um Ihre Akademie zu starten.",
    eyebrow: "Willkommen",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} ist bereit`,
    greeting: (n: string) => (n ? `Hallo ${n},` : "Hallo,"),
    intro:
      "Ihre Akademie ist angelegt und Ihre 15-tägige Testphase hat begonnen. Familien sehen nichts, bis Sie sie live schalten – lassen Sie sich also Zeit. Drei Schritte zum Start:",
    introFounding: (date: string) =>
      `Ihre Akademie ist als Gründungsakademie angelegt: kostenlos bis ${date}, keine Karte nötig. Familien sehen nichts, bis Sie sie live schalten – lassen Sie sich also Zeit. Drei Schritte zum Start:`,
    steps: {
      setup: "Einrichtung abschließen und live schalten",
      import: "Athletinnen, Athleten und Familien importieren",
      invite: "Trainerteam und Empfang einladen",
    },
    cta: "Konsole öffnen",
    reason: "Sie erhalten diese E-Mail, weil Sie eine Akademie auf Academorix angelegt haben.",
  },
  tr: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} Academorix'te hazır`,
    preview: "Akademinizi çalıştırmak için üç adım.",
    eyebrow: "Hoş geldiniz",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} hazır`,
    greeting: (n: string) => (n ? `Merhaba ${n},` : "Merhaba,"),
    intro:
      "Akademiniz oluşturuldu ve 15 günlük deneme süreniz başladı. Siz yayına alana kadar aileler hiçbir şey görmez, acele etmeyin. Başlamak için üç adım:",
    introFounding: (date: string) =>
      `Akademiniz kurucu akademi olarak oluşturuldu: ${date} tarihine kadar ücretsiz, kart gerekmez. Siz yayına alana kadar aileler hiçbir şey görmez, acele etmeyin. Başlamak için üç adım:`,
    steps: {
      setup: "Kurulumu tamamlayın ve yayına alın",
      import: "Sporcularınızı ve ailelerinizi içe aktarın",
      invite: "Antrenörlerinizi ve resepsiyonu davet edin",
    },
    cta: "Konsolunuzu açın",
    reason: "Bu e-postayı Academorix'te bir akademi oluşturduğunuz için alıyorsunuz.",
  },
});

export const subject = (p: AcademyWelcomeEmailProps) => copy(p.locale).subject(p);

export default function AcademyWelcomeEmail(p: AcademyWelcomeEmailProps) {
  const t = copy(p.locale);
  const numerals = p.locale === "ar" ? ["١", "٢", "٣"] : ["1", "2", "3"];
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "success" }}
    >
      <Title>{t.title(p)}</Title>
      <Paragraph>{t.greeting(p.founderFirstName)}</Paragraph>
      <Paragraph>{p.foundingEndsOn ? t.introFounding(p.foundingEndsOn) : t.intro}</Paragraph>
      <Paragraph>
        {numerals[0]}. <InlineLink href={p.setupUrl}>{t.steps.setup}</InlineLink>
      </Paragraph>
      <Paragraph>
        {numerals[1]}. <InlineLink href={p.importUrl}>{t.steps.import}</InlineLink>
      </Paragraph>
      <Paragraph>
        {numerals[2]}. <InlineLink href={p.inviteStaffUrl}>{t.steps.invite}</InlineLink>
      </Paragraph>
      <Cta href={p.consoleUrl}>{t.cta}</Cta>
    </Layout>
  );
}

AcademyWelcomeEmail.PreviewProps = {
  academyName: "Elite Sports Academy",
  founderFirstName: "Reem",
  consoleUrl: "https://console.academorix.com",
  setupUrl: "https://console.academorix.com/setup/go-live",
  importUrl: "https://console.academorix.com/people/athletes/import",
  inviteStaffUrl: "https://console.academorix.com/people/staff/invite",
} satisfies AcademyWelcomeEmailProps;
