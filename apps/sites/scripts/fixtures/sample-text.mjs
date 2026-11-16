/*
 * Sample text in the twelve languages the platform's word catalogue has no phrases for yet (wave 9
 * delivers them), for the dev stand-in only (`DEV_SAMPLE_TEXT=on node scripts/dev-api.mjs`): enough
 * real text in each script to look at fonts, line height, wrapping, direction and missing glyphs on a
 * real page. It is never shipped and says nothing true about the academy: each phrase is a plain
 * sentence about a children's sports academy, chosen by the length of the English it stands in for
 * (short, medium, long) and a stable pick between two. `{placeholders}` of the English stay where
 * they were, so `fill()` and the plural forms keep working.
 */

/** [short, short, medium, medium, long, long] per language. */
const SAMPLES = {
  hi: [
    "प्रशिक्षण",
    "कार्यक्रम",
    "बच्चों के लिए सप्ताह में तीन दिन प्रशिक्षण",
    "अपनी पहली कक्षा के लिए निःशुल्क स्थान बुक करें",
    "हमारे प्रशिक्षक हर बच्चे की क्षमता के अनुसार अभ्यास तैयार करते हैं, ताकि हर सत्र सुरक्षित, मज़ेदार और प्रगति से भरा हो।",
    "तीनों शाखाओं में सप्ताह भर कक्षाएँ चलती हैं। अपनी सुविधा के अनुसार दिन और समय चुनें और पहली कक्षा निःशुल्क आज़माएँ।",
  ],
  ur: [
    "تربیت",
    "پروگرام",
    "بچوں کے لیے ہفتے میں تین دن تربیت",
    "اپنی پہلی کلاس کے لیے مفت جگہ بُک کریں",
    "ہمارے کوچ ہر بچے کی صلاحیت کے مطابق مشقیں تیار کرتے ہیں تاکہ ہر سیشن محفوظ، پُرلطف اور ترقی سے بھرپور ہو۔",
    "تینوں شاخوں میں پورے ہفتے کلاسیں ہوتی ہیں۔ اپنی سہولت کے مطابق دن اور وقت چنیں اور پہلی کلاس مفت آزمائیں۔",
  ],
  bn: [
    "প্রশিক্ষণ",
    "কর্মসূচি",
    "শিশুদের জন্য সপ্তাহে তিন দিন প্রশিক্ষণ",
    "আপনার প্রথম ক্লাসের জন্য বিনামূল্যে আসন বুক করুন",
    "আমাদের কোচরা প্রতিটি শিশুর সক্ষমতা অনুযায়ী অনুশীলন সাজান, যাতে প্রতিটি সেশন নিরাপদ, আনন্দময় এবং অগ্রগতিতে ভরা হয়।",
    "তিনটি শাখাতেই সারা সপ্তাহ ক্লাস চলে। আপনার সুবিধামতো দিন ও সময় বেছে নিন এবং প্রথম ক্লাস বিনামূল্যে চেষ্টা করুন।",
  ],
  ml: [
    "പരിശീലനം",
    "പരിപാടികൾ",
    "കുട്ടികൾക്കായി ആഴ്ചയിൽ മൂന്ന് ദിവസം പരിശീലനം",
    "ആദ്യ ക്ലാസിനായി സൗജന്യ സീറ്റ് ബുക്ക് ചെയ്യുക",
    "ഓരോ കുട്ടിയുടെയും കഴിവിനനുസരിച്ച് ഞങ്ങളുടെ പരിശീലകർ പരിശീലനം ഒരുക്കുന്നു, അതിനാൽ ഓരോ സെഷനും സുരക്ഷിതവും രസകരവും പുരോഗതി നിറഞ്ഞതുമാകുന്നു.",
    "മൂന്ന് ശാഖകളിലും ആഴ്ച മുഴുവൻ ക്ലാസുകൾ നടക്കുന്നു. നിങ്ങളുടെ സൗകര്യത്തിനനുസരിച്ച് ദിവസവും സമയവും തിരഞ്ഞെടുത്ത് ആദ്യ ക്ലാസ് സൗജന്യമായി പരീക്ഷിക്കൂ.",
  ],
  fil: [
    "Pagsasanay",
    "Mga programa",
    "Pagsasanay para sa mga bata, tatlong araw sa isang linggo",
    "Magpareserba ng libreng upuan para sa unang klase",
    "Inihahanda ng aming mga coach ang bawat sesyon ayon sa kakayahan ng bawat bata, upang ligtas, masaya at puno ng pag-unlad ang bawat pagsasanay.",
    "May mga klase sa lahat ng tatlong sangay buong linggo. Pumili ng araw at oras na akma sa inyo at subukan ang unang klase nang libre.",
  ],
  fa: [
    "تمرین",
    "برنامه‌ها",
    "تمرین سه روز در هفته برای کودکان",
    "برای اولین کلاس خود جای رایگان رزرو کنید",
    "مربیان ما تمرین‌ها را متناسب با توانایی هر کودک آماده می‌کنند تا هر جلسه امن، شاد و پر از پیشرفت باشد.",
    "در هر سه شعبه در تمام روزهای هفته کلاس برگزار می‌شود. روز و ساعت مناسب خود را انتخاب کنید و اولین کلاس را رایگان امتحان کنید.",
  ],
  "zh-Hans": [
    "训练课程",
    "了解更多",
    "面向儿童的每周三天训练课程",
    "为孩子预约第一节免费体验课",
    "我们的教练会根据每个孩子的能力设计训练内容，让每一节课都安全、有趣，并看得到进步。",
    "三个校区全周都有课程。请选择适合您的日期和时间，免费体验第一节课。",
  ],
  fr: [
    "Entraînement",
    "Programmes",
    "Entraînements trois fois par semaine pour les enfants",
    "Réservez une place gratuite pour le premier cours",
    "Nos entraîneurs adaptent chaque séance aux capacités de chaque enfant, pour que l'entraînement soit sûr, amusant et source de progrès.",
    "Des cours ont lieu toute la semaine dans nos trois sites. Choisissez le jour et l'heure qui vous conviennent et essayez le premier cours gratuitement.",
  ],
  es: [
    "Entrenamiento",
    "Programas",
    "Entrenamientos tres días a la semana para niños",
    "Reserva una plaza gratuita para tu primera clase",
    "Nuestros entrenadores adaptan cada sesión a las capacidades de cada niño, para que entrenar sea seguro, divertido y lleno de progreso.",
    "Hay clases toda la semana en las tres sedes. Elige el día y la hora que mejor te convengan y prueba la primera clase gratis.",
  ],
  "pt-BR": [
    "Treinamento",
    "Programação",
    "Treinos três vezes por semana para crianças",
    "Reserve uma vaga gratuita para a primeira aula",
    "Nossos treinadores adaptam cada sessão às habilidades de cada criança, para que o treino seja seguro, divertido e cheio de progresso.",
    "Há aulas a semana toda nas três unidades. Escolha o dia e o horário que preferir e experimente a primeira aula de graça.",
  ],
  de: [
    "Mannschaftstraining",
    "Anmeldung",
    "Training an drei Tagen pro Woche für Kinder",
    "Buchen Sie einen kostenlosen Platz für die erste Stunde",
    "Unsere Trainerinnen und Trainer gestalten jede Einheit passend zu den Fähigkeiten jedes Kindes, damit das Training sicher ist, Freude macht und Fortschritte bringt.",
    "In allen drei Standorten finden die ganze Woche Kurse statt. Wählen Sie Tag und Uhrzeit, die Ihnen passen, und probieren Sie die erste Stunde kostenlos aus.",
  ],
  tr: [
    "Şubelerimiz",
    "Eğitmenler",
    "Çocuklar için haftada üç gün antrenman",
    "İlk dersiniz için ücretsiz yer ayırtın",
    "Antrenörlerimiz her seansı çocuğun yeteneklerine göre hazırlar; böylece antrenman güvenli, eğlenceli ve gelişim dolu geçer.",
    "Üç şubemizde hafta boyunca dersler yapılır. Size uygun günü ve saati seçin, ilk dersi ücretsiz deneyin.",
  ],
};

/** One word for the shortest English texts (a button or a menu label of up to eight letters). */
const TINY = {
  hi: "देखें",
  ur: "دیکھیں",
  bn: "দেখুন",
  ml: "കാണുക",
  fil: "Tingnan",
  fa: "ببینید",
  "zh-Hans": "查看",
  fr: "Voir",
  es: "Ver",
  "pt-BR": "Ver",
  de: "Mehr",
  tr: "Gör",
};

/** The twelve languages sample text exists for. */
export const SAMPLE_LOCALES = Object.keys(SAMPLES);

const hash = (s) => {
  let h = 0;
  for (const c of s) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return h;
};

/** Sample text in `locale` for the English `en`, placeholders (`{name}`) kept where they were. */
export function sampleText(locale, en) {
  const list = SAMPLES[locale];
  if (!list || typeof en !== "string" || !en.trim()) return en;
  return en
    .split(/(\{\w+\})/)
    .map((part, i) => {
      // a figure or a mark with no letters ("12", "1,200+", "·") is the same in every language
      if (i % 2 === 1 || !/\p{L}/u.test(part)) return part;
      const len = part.trim().length;
      const keep = `${/^\s/.test(part) ? " " : ""}%${/\s$/.test(part) ? " " : ""}`;
      if (len <= 8) return keep.replace("%", TINY[locale]);
      const bucket = len <= 18 ? 0 : len <= 64 ? 1 : 2;
      const text = list[bucket * 2 + (hash(part) % 2)];
      // keep the English segment's own blank at either end ("Book {name} now": "Book " and " now")
      return `${/^\s/.test(part) ? " " : ""}${text}${/\s$/.test(part) ? " " : ""}`;
    })
    .join("");
}

/** True for a SiteText: an object whose keys are languages and whose values are text, with English. */
const isSiteText = (v, codes) =>
  v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  typeof v.en === "string" &&
  Object.keys(v).every((k) => codes.includes(k) && typeof v[k] === "string");

/**
 * A copy of `value` in which every site text has the languages of `locales` that sample text exists
 * for (a language the text already has keeps its own). `codes` are the fifteen language codes.
 */
export function withSampleText(value, locales, codes) {
  const want = locales.filter((l) => SAMPLES[l]);
  if (!want.length) return value;
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (!v || typeof v !== "object") return v;
    if (isSiteText(v, codes)) {
      const out = { ...v };
      for (const l of want) if (!out[l]) out[l] = sampleText(l, v.en);
      return out;
    }
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
  };
  return walk(value);
}
