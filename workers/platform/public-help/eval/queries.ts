/**
 * The retrieval eval's fixed query set (ADR 0083, S4 addendum A2): ten questions a signed-out
 * visitor asks, each written in all fifteen interface languages, with the corpus object keys that
 * answer it. 10 × 15 = 150 queries.
 *
 * The same ten questions run in every language, so the scores compare languages on equal terms.
 * Each question has one answer; its `expected` keys are that answer's pages in the corpus: the
 * Help Centre article in each language it is written in (en, ar) and the landing page that covers
 * the same thing. A query counts as found when any expected key is in the top five (recall@5 with
 * one relevant answer per query). Most languages have no page of their own yet (the landing is
 * English, the Help Centre en + ar), so for them the eval measures cross-lingual retrieval, which
 * is what the visitor gets on day one.
 *
 * Built from the public corpus (scripts/corpus-pages.ts): `eval:retrieval -- --check` refuses the
 * set when an expected key is not in the corpus. No query carries personal data or a
 * special-category word (__tests__/eval.test.ts), as the Worker would refuse or scrub it.
 *
 * The non-English wording is a DRAFT for a native read; changing a query changes the scores, so a
 * change is a new run, logged on ACA-2942.
 */

import type { PublicLocale } from "../src/locales.ts";

/** One question, in every language, with the keys that answer it. */
export interface EvalIntent {
  /** A short stable id (`refunds`), used in the results. */
  id: string;
  /** The corpus object keys that answer it (any one in the top five counts). */
  expected: readonly string[];
  /** The question in each of the fifteen languages. */
  queries: Readonly<Record<PublicLocale, string>>;
}

/** One query of the set, flattened. */
export interface EvalQuery {
  /** `<intent>.<locale>`, such as `refunds.ar`. */
  id: string;
  intent: string;
  locale: PublicLocale;
  text: string;
  expected: readonly string[];
}

const HELP = "help.academorix.com";
const helpKeys = (path: string): string[] => [
  `en/${HELP}/en/${path}.md`,
  `ar/${HELP}/ar/${path}.md`,
];
const landing = (path: string): string => `en/academorix.com/${path}.md`;

/** The ten questions. */
export const EVAL_INTENTS: readonly EvalIntent[] = [
  {
    id: "pricing",
    expected: [landing("pricing")],
    queries: {
      en: "How much does Academorix cost, and which plans are there?",
      ar: "كم تكلفة أكاديموريكس، وما الباقات المتاحة؟",
      hi: "Academorix की कीमत कितनी है और कौन-कौन से प्लान हैं?",
      ur: "Academorix کی قیمت کتنی ہے اور کون سے پلان دستیاب ہیں؟",
      bn: "Academorix-এর খরচ কত, আর কোন কোন প্ল্যান আছে?",
      ml: "Academorix-ന് എത്ര ചെലവാകും, ഏതൊക്കെ പ്ലാനുകൾ ഉണ്ട്?",
      fil: "Magkano ang Academorix, at anong mga plano ang mayroon?",
      fa: "هزینهٔ Academorix چقدر است و چه طرح‌هایی دارد؟",
      ru: "Сколько стоит Academorix и какие есть тарифы?",
      "zh-Hans": "Academorix 收费多少？有哪些套餐？",
      fr: "Combien coûte Academorix et quelles sont les formules ?",
      es: "¿Cuánto cuesta Academorix y qué planes hay?",
      "pt-BR": "Quanto custa o Academorix e quais planos existem?",
      de: "Was kostet Academorix und welche Tarife gibt es?",
      tr: "Academorix'in ücreti ne kadar ve hangi planlar var?",
    },
  },
  {
    id: "refunds",
    expected: helpKeys("payments-and-invoices/refunds"),
    queries: {
      en: "How do I refund a parent or give them wallet credit?",
      ar: "كيف أردّ المبلغ لولي أمر أو أمنحه رصيدًا في المحفظة؟",
      hi: "मैं किसी अभिभावक को रिफ़ंड कैसे दूँ या उन्हें वॉलेट क्रेडिट कैसे दूँ?",
      ur: "میں کسی سرپرست کو رقم کیسے واپس کروں یا انہیں والیٹ کریڈٹ کیسے دوں؟",
      bn: "আমি কীভাবে কোনো অভিভাবককে টাকা ফেরত দেব বা ওয়ালেট ক্রেডিট দেব?",
      ml: "ഒരു രക്ഷിതാവിന് പണം തിരികെ നൽകുന്നതോ വാലറ്റ് ക്രെഡിറ്റ് നൽകുന്നതോ എങ്ങനെ?",
      fil: "Paano ako magre-refund sa isang magulang o magbibigay sa kanila ng wallet credit?",
      fa: "چطور مبلغ را به یکی از والدین بازگردانم یا به او اعتبار کیف پول بدهم؟",
      ru: "Как вернуть деньги родителю или начислить ему кредит на кошелёк?",
      "zh-Hans": "如何给家长退款或发放钱包余额？",
      fr: "Comment rembourser un parent ou lui accorder un crédit sur son portefeuille ?",
      es: "¿Cómo le devuelvo el dinero a un padre o le doy crédito en el monedero?",
      "pt-BR": "Como faço para reembolsar um responsável ou dar crédito na carteira?",
      de: "Wie erstatte ich einem Elternteil Geld oder gebe ihm ein Guthaben im Wallet?",
      tr: "Bir veliye nasıl para iadesi yaparım ya da cüzdan kredisi veririm?",
    },
  },
  {
    id: "attendance",
    expected: helpKeys("schedule-and-attendance/registers"),
    queries: {
      en: "How do coaches take attendance at a training session?",
      ar: "كيف يسجّل المدربون الحضور في الحصة التدريبية؟",
      hi: "कोच ट्रेनिंग सेशन में हाज़िरी कैसे लगाते हैं?",
      ur: "کوچ ٹریننگ سیشن میں حاضری کیسے لگاتے ہیں؟",
      bn: "কোচরা ট্রেনিং সেশনে কীভাবে হাজিরা নেন?",
      ml: "പരിശീലന സെഷനിൽ കോച്ചുകൾ ഹാജർ രേഖപ്പെടുത്തുന്നത് എങ്ങനെ?",
      fil: "Paano kumukuha ng attendance ang mga coach sa isang training session?",
      fa: "مربیان چطور در جلسهٔ تمرین حضور و غیاب می‌کنند؟",
      ru: "Как тренеры отмечают посещаемость на тренировке?",
      "zh-Hans": "教练如何在训练课上记录考勤？",
      fr: "Comment les entraîneurs font-ils l'appel lors d'une séance d'entraînement ?",
      es: "¿Cómo pasan lista los entrenadores en una sesión de entrenamiento?",
      "pt-BR": "Como os treinadores registram a presença em um treino?",
      de: "Wie erfassen Trainer die Anwesenheit bei einer Trainingseinheit?",
      tr: "Antrenörler bir antrenman seansında yoklamayı nasıl alır?",
    },
  },
  {
    id: "get-the-app",
    expected: [...helpKeys("mobile-app/getting-the-app"), landing("download")],
    queries: {
      en: "Where do I download the Academorix app for my phone?",
      ar: "من أين أحمّل تطبيق أكاديموريكس على هاتفي؟",
      hi: "मैं अपने फ़ोन के लिए Academorix ऐप कहाँ से डाउनलोड करूँ?",
      ur: "میں اپنے فون کے لیے Academorix ایپ کہاں سے ڈاؤن لوڈ کروں؟",
      bn: "আমার ফোনের জন্য Academorix অ্যাপ কোথা থেকে ডাউনলোড করব?",
      ml: "എന്റെ ഫോണിലേക്ക് Academorix ആപ്പ് എവിടെ നിന്ന് ഡൗൺലോഡ് ചെയ്യാം?",
      fil: "Saan ko mada-download ang Academorix app para sa phone ko?",
      fa: "اپ Academorix را برای گوشی‌ام از کجا دانلود کنم؟",
      ru: "Где скачать приложение Academorix на телефон?",
      "zh-Hans": "在哪里下载手机版 Academorix 应用？",
      fr: "Où télécharger l'application Academorix sur mon téléphone ?",
      es: "¿Dónde descargo la app de Academorix para mi teléfono?",
      "pt-BR": "Onde baixo o aplicativo do Academorix para o meu celular?",
      de: "Wo lade ich die Academorix-App für mein Handy herunter?",
      tr: "Telefonum için Academorix uygulamasını nereden indirebilirim?",
    },
  },
  {
    id: "sign-in",
    expected: [
      ...helpKeys("troubleshooting/signing-in"),
      ...helpKeys("getting-started/sign-in-and-security"),
    ],
    queries: {
      en: "I can't sign in because the code never arrives. What should I do?",
      ar: "لا أستطيع تسجيل الدخول لأن الرمز لا يصلني. ماذا أفعل؟",
      hi: "मैं साइन इन नहीं कर पा रहा हूँ क्योंकि कोड आता ही नहीं। मुझे क्या करना चाहिए?",
      ur: "میں سائن اِن نہیں کر پا رہا کیونکہ کوڈ موصول ہی نہیں ہوتا۔ مجھے کیا کرنا چاہیے؟",
      bn: "কোড আসছে না বলে আমি সাইন ইন করতে পারছি না। আমার কী করা উচিত?",
      ml: "കോഡ് വരാത്തതിനാൽ എനിക്ക് സൈൻ ഇൻ ചെയ്യാൻ കഴിയുന്നില്ല. ഞാൻ എന്ത് ചെയ്യണം?",
      fil: "Hindi ako makapag-sign in dahil hindi dumarating ang code. Ano ang dapat kong gawin?",
      fa: "نمی‌توانم وارد شوم چون کد هیچ‌وقت نمی‌رسد. چه کار کنم؟",
      ru: "Не могу войти: код так и не приходит. Что делать?",
      "zh-Hans": "我收不到验证码，无法登录，该怎么办？",
      fr: "Je n'arrive pas à me connecter, le code n'arrive jamais. Que faire ?",
      es: "No puedo iniciar sesión porque nunca me llega el código. ¿Qué hago?",
      "pt-BR": "Não consigo entrar porque o código nunca chega. O que eu faço?",
      de: "Ich kann mich nicht anmelden, weil der Code nie ankommt. Was soll ich tun?",
      tr: "Kod hiç gelmediği için giriş yapamıyorum. Ne yapmalıyım?",
    },
  },
  {
    id: "own-domain",
    expected: [landing("pricing/add-ons/own-domain"), landing("product/websites")],
    queries: {
      en: "Can our academy website use our own domain name?",
      ar: "هل يمكن أن يستخدم موقع أكاديميتنا اسم نطاق خاصًا بنا؟",
      hi: "क्या हमारी अकादमी की वेबसाइट हमारे अपने डोमेन नाम का इस्तेमाल कर सकती है?",
      ur: "کیا ہماری اکیڈمی کی ویب سائٹ ہمارا اپنا ڈومین نام استعمال کر سکتی ہے؟",
      bn: "আমাদের একাডেমির ওয়েবসাইট কি আমাদের নিজস্ব ডোমেইন নাম ব্যবহার করতে পারে?",
      ml: "ഞങ്ങളുടെ അക്കാദമി വെബ്സൈറ്റിന് ഞങ്ങളുടെ സ്വന്തം ഡൊമെയ്ൻ നാമം ഉപയോഗിക്കാമോ?",
      fil: "Puwede bang gamitin ng website ng aming academy ang sarili naming domain name?",
      fa: "آیا وب‌سایت آکادمی ما می‌تواند از نام دامنهٔ خودمان استفاده کند؟",
      ru: "Может ли сайт нашей академии работать на нашем собственном домене?",
      "zh-Hans": "我们学院的网站可以使用自己的域名吗？",
      fr: "Le site de notre académie peut-il utiliser notre propre nom de domaine ?",
      es: "¿Puede la web de nuestra academia usar nuestro propio dominio?",
      "pt-BR": "O site da nossa academia pode usar o nosso próprio domínio?",
      de: "Kann die Website unserer Akademie unsere eigene Domain verwenden?",
      tr: "Akademimizin web sitesi kendi alan adımızı kullanabilir mi?",
    },
  },
  {
    id: "accounting",
    expected: [landing("integrations/quickbooks"), landing("integrations/xero")],
    queries: {
      en: "Does Academorix connect to QuickBooks or Xero?",
      ar: "هل يتكامل أكاديموريكس مع QuickBooks أو Xero؟",
      hi: "क्या Academorix, QuickBooks या Xero से जुड़ता है?",
      ur: "کیا Academorix، QuickBooks یا Xero سے منسلک ہوتا ہے؟",
      bn: "Academorix কি QuickBooks বা Xero-এর সঙ্গে যুক্ত হয়?",
      ml: "Academorix-നെ QuickBooks അല്ലെങ്കിൽ Xero-യുമായി ബന്ധിപ്പിക്കാൻ കഴിയുമോ?",
      fil: "Kumokonekta ba ang Academorix sa QuickBooks o Xero?",
      fa: "آیا Academorix به QuickBooks یا Xero وصل می‌شود؟",
      ru: "Подключается ли Academorix к QuickBooks или Xero?",
      "zh-Hans": "Academorix 能与 QuickBooks 或 Xero 对接吗？",
      fr: "Academorix se connecte-t-il à QuickBooks ou Xero ?",
      es: "¿Academorix se conecta con QuickBooks o Xero?",
      "pt-BR": "O Academorix se integra ao QuickBooks ou ao Xero?",
      de: "Lässt sich Academorix mit QuickBooks oder Xero verbinden?",
      tr: "Academorix, QuickBooks veya Xero ile bağlantı kurabiliyor mu?",
    },
  },
  {
    id: "branches",
    expected: [...helpKeys("academy-setup/structure"), landing("product/branches")],
    queries: {
      en: "How do I set up several branches for my academy?",
      ar: "كيف أُنشئ عدة فروع لأكاديميتي؟",
      hi: "मैं अपनी अकादमी के लिए कई ब्रांच कैसे सेट अप करूँ?",
      ur: "میں اپنی اکیڈمی کی کئی برانچیں کیسے سیٹ اپ کروں؟",
      bn: "আমার একাডেমির জন্য কীভাবে একাধিক শাখা সেট আপ করব?",
      ml: "എന്റെ അക്കാദമിക്കായി ഒന്നിലധികം ബ്രാഞ്ചുകൾ എങ്ങനെ സജ്ജീകരിക്കാം?",
      fil: "Paano ako magse-set up ng ilang branch para sa academy ko?",
      fa: "چطور چند شعبه برای آکادمی‌ام راه‌اندازی کنم؟",
      ru: "Как настроить несколько филиалов для моей академии?",
      "zh-Hans": "如何为我的学院设置多个分校？",
      fr: "Comment configurer plusieurs sites pour mon académie ?",
      es: "¿Cómo configuro varias sedes para mi academia?",
      "pt-BR": "Como configuro várias unidades para a minha academia?",
      de: "Wie richte ich mehrere Standorte für meine Akademie ein?",
      tr: "Akademim için birden fazla şubeyi nasıl kurarım?",
    },
  },
  {
    id: "invite-coach",
    expected: helpKeys("people-and-families/staff-and-credentials"),
    queries: {
      en: "How do I invite a new coach to join my academy?",
      ar: "كيف أدعو مدربًا جديدًا للانضمام إلى أكاديميتي؟",
      hi: "मैं किसी नए कोच को अपनी अकादमी में शामिल होने के लिए कैसे आमंत्रित करूँ?",
      ur: "میں کسی نئے کوچ کو اپنی اکیڈمی میں شامل ہونے کی دعوت کیسے دوں؟",
      bn: "নতুন একজন কোচকে আমার একাডেমিতে যোগ দেওয়ার আমন্ত্রণ কীভাবে পাঠাব?",
      ml: "ഒരു പുതിയ കോച്ചിനെ എന്റെ അക്കാദമിയിൽ ചേരാൻ എങ്ങനെ ക്ഷണിക്കാം?",
      fil: "Paano ko iimbitahan ang isang bagong coach na sumali sa academy ko?",
      fa: "چطور یک مربی جدید را برای پیوستن به آکادمی‌ام دعوت کنم؟",
      ru: "Как пригласить нового тренера в мою академию?",
      "zh-Hans": "如何邀请新教练加入我的学院？",
      fr: "Comment inviter un nouvel entraîneur à rejoindre mon académie ?",
      es: "¿Cómo invito a un nuevo entrenador a unirse a mi academia?",
      "pt-BR": "Como convido um novo treinador para entrar na minha academia?",
      de: "Wie lade ich einen neuen Trainer in meine Akademie ein?",
      tr: "Yeni bir antrenörü akademime katılması için nasıl davet ederim?",
    },
  },
  {
    // The answer is a link-only page (A1): the eval checks a title-and-link object is still found.
    id: "data-location",
    expected: [
      ...helpKeys("privacy-and-data/where-data-is-stored"),
      landing("trust/data-residency"),
    ],
    queries: {
      en: "Where is my academy's data stored?",
      ar: "أين تُخزَّن بيانات أكاديميتي؟",
      hi: "मेरी अकादमी का डेटा कहाँ स्टोर होता है?",
      ur: "میری اکیڈمی کا ڈیٹا کہاں محفوظ کیا جاتا ہے؟",
      bn: "আমার একাডেমির ডেটা কোথায় সংরক্ষিত থাকে?",
      ml: "എന്റെ അക്കാദമിയുടെ ഡാറ്റ എവിടെയാണ് സൂക്ഷിക്കുന്നത്?",
      fil: "Saan naka-store ang data ng academy ko?",
      fa: "داده‌های آکادمی من کجا ذخیره می‌شود؟",
      ru: "Где хранятся данные моей академии?",
      "zh-Hans": "我的学院数据存储在哪里？",
      fr: "Où sont stockées les données de mon académie ?",
      es: "¿Dónde se guardan los datos de mi academia?",
      "pt-BR": "Onde ficam armazenados os dados da minha academia?",
      de: "Wo werden die Daten meiner Akademie gespeichert?",
      tr: "Akademimin verileri nerede saklanıyor?",
    },
  },
];

/**
 * The query set flattened, intent by intent, locale by locale in `locales` order.
 *
 * @param locales - the locales to keep, in order (all fifteen by default from the caller).
 * @returns one query per intent and locale.
 */
export function evalQueries(locales: readonly PublicLocale[]): EvalQuery[] {
  const out: EvalQuery[] = [];
  for (const intent of EVAL_INTENTS) {
    for (const locale of locales) {
      out.push({
        id: `${intent.id}.${locale}`,
        intent: intent.id,
        locale,
        text: intent.queries[locale],
        expected: intent.expected,
      });
    }
  }
  return out;
}

/**
 * The expected keys the corpus does not hold; empty when the set matches the corpus.
 *
 * @param corpusKeys - every object key of the built corpus.
 * @returns the missing keys, each once.
 */
export function missingExpectedKeys(corpusKeys: ReadonlySet<string>): string[] {
  const missing = new Set<string>();
  for (const intent of EVAL_INTENTS)
    for (const key of intent.expected) if (!corpusKeys.has(key)) missing.add(key);
  return [...missing];
}
