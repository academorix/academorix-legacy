import { SITE_LOCALES, isSiteLocale, type SiteLocale } from "@academorix/domain";

import type { SeedSiteContent } from "./site-content-elite";

/*
 * The demo academies' pages in the new languages (owner, 16 Nov 2026, fifteen languages): Elite
 * Sports Academy offers Hindi and Urdu on its home page, Ace Tennis Club French and German on its
 * home page, to exercise the whole path (a language chosen in the editor, a page written in it, the
 * site served in it, a page with no text in it falling back to the default language). The words are
 * written here by hand with the translation wave's glossary and voice (NOTES/lang15/glossary.json):
 * आप and آپ, vous, Sie; names and products stay as written. They are drafts for a native read, like
 * every language beyond English, Arabic and Russian, and the academy confirmed their Beta once
 * (`betaConfirmed`, as the editor records it).
 *
 * Only the pages listed in `pages` gain the new texts, plus what every page shows (the announcement
 * bar, the header, the footer and the search and sharing text); any other page has no text in the new
 * language and the site shows its default language there.
 */

/** English text → its words in each new language. */
export type SeedTranslations = Partial<Record<SiteLocale, Record<string, string>>>;

const isText = (v: unknown): v is Partial<Record<string, string>> =>
  !!v &&
  typeof v === "object" &&
  !Array.isArray(v) &&
  typeof (v as { en?: unknown }).en === "string" &&
  Object.keys(v).every(
    (k) => isSiteLocale(k) && typeof (v as Record<string, unknown>)[k] === "string",
  );

/** Values that are only digits and signs read the same in every language ("1:10", "12", "10%"). */
const SAME = /^[\d\s:.,%+\-–·/]+$/;

/**
 * The content with the new languages' texts added wherever the English text has a translation
 * (pure). A text of a page named in `pages`, or of the frame, with no translation is a mistake in
 * this file and throws; a text of any other page is left as it is. The languages join `locales`
 * and are confirmed as Beta.
 */
export function withLanguages(
  content: SeedSiteContent,
  translations: SeedTranslations,
  pages: readonly string[],
): SeedSiteContent {
  const langs = SITE_LOCALES.filter((l) => translations[l]);
  const done = new Set<string>();
  const add = (v: unknown, where: string): unknown => {
    if (Array.isArray(v)) return v.map((x, i) => add(x, `${where}.${i}`));
    if (isText(v)) {
      const en = v.en!;
      const out: Record<string, string | undefined> = { ...v };
      for (const l of langs) {
        const t = translations[l]![en] ?? (SAME.test(en) ? en : undefined);
        if (t === undefined) throw new Error(`no ${l} text for "${en}" at ${where}`);
        out[l] = t;
        done.add(`${l}|${en}`);
      }
      return out;
    }
    if (v && typeof v === "object")
      return Object.fromEntries(
        Object.entries(v).map(([k, x]) => [k, add(x, where ? `${where}.${k}` : k)]),
      );
    return v;
  };
  const out = structuredClone(content) as SeedSiteContent;
  out.announcement = add(out.announcement, "announcement") as SeedSiteContent["announcement"];
  out.header = add(out.header, "header") as SeedSiteContent["header"];
  out.footer = add(out.footer, "footer") as SeedSiteContent["footer"];
  out.seo = add(out.seo, "seo") as SeedSiteContent["seo"];
  out.pages = out.pages.map((p) => (pages.includes(p.path) ? (add(p, p.path) as typeof p) : p));
  // A translation nothing used is a stale line of this file.
  for (const l of langs)
    for (const en of Object.keys(translations[l]!))
      if (!done.has(`${l}|${en}`)) throw new Error(`${l} has a text nothing uses: "${en}"`);
  out.locales = [...new Set([...out.locales, ...langs])];
  out.betaConfirmed = [...new Set([...(out.betaConfirmed ?? []), ...langs])];
  return out;
}

// --- Elite Sports Academy: Hindi and Urdu, the home page ------------------------------------------------

export const ELITE_TRANSLATIONS: SeedTranslations = {
  hi: {
    "Winter camp, 21 to 24 December at Downtown Sports Park.":
      "विंटर कैंप, 21 से 24 दिसंबर, डाउनटाउन स्पोर्ट्स पार्क में।",
    "See the camp": "कैंप देखें",
    Programmes: "प्रोग्राम",
    Timetable: "शेड्यूल",
    Branches: "शाखाएँ",
    Fees: "शुल्क",
    Contact: "संपर्क करें",
    "Book a free trial": "निःशुल्क ट्रायल बुक करें",
    "Camps and events": "कैंप और इवेंट",
    Coaches: "कोच",
    "About us": "हमारे बारे में",
    News: "समाचार",
    "Fixtures and results": "मैच और नतीजे",
    Privacy: "गोपनीयता",
    Terms: "नियम और शर्तें",
    "Football, swimming, tennis and karate for ages 4 to 16 in Dubai and Riyadh.":
      "दुबई और रियाद में 4 से 16 वर्ष के बच्चों के लिए फ़ुटबॉल, तैराकी, टेनिस और कराटे।",
    Home: "मुखपृष्ठ",
    "Dubai · ages 4 to 16": "दुबई · 4 से 16 वर्ष",
    "Play more. Grow faster.": "ज़्यादा खेलें। तेज़ी से आगे बढ़ें।",
    "Coached sessions in football, swimming, tennis and karate, four evenings a week and Saturday mornings.":
      "फ़ुटबॉल, तैराकी, टेनिस और कराटे के कोच-निर्देशित सेशन, हफ़्ते में चार शामें और शनिवार की सुबह।",
    "A boy dribbles a football between cones on a sunlit pitch":
      "धूप वाले मैदान में एक लड़का कोन के बीच फ़ुटबॉल ड्रिबल कर रहा है",
    "See programmes": "प्रोग्राम देखें",
    "Coach to player ratio": "कोच और खिलाड़ियों का अनुपात",
    "Branches in Dubai and Riyadh": "दुबई और रियाद में शाखाएँ",
    Sports: "खेल",
    "Years coaching": "वर्षों का कोचिंग अनुभव",
    "Find the right group": "सही समूह चुनें",
    "Groups by age and level. Every new player starts with a free trial.":
      "उम्र और स्तर के अनुसार समूह। हर नया खिलाड़ी निःशुल्क ट्रायल से शुरुआत करता है।",
    Register: "पंजीकरण करें",
    "Why families choose us": "परिवार हमें क्यों चुनते हैं",
    "Qualified coaches": "योग्य कोच",
    "Every coach holds a current licence, first aid and a background check.":
      "हर कोच के पास वैध लाइसेंस, प्राथमिक चिकित्सा प्रशिक्षण और बैकग्राउंड जाँच है।",
    "Small groups": "छोटे समूह",
    "Ten players per coach at most, so every child gets attention.":
      "हर कोच के साथ अधिकतम दस खिलाड़ी, ताकि हर बच्चे पर ध्यान दिया जा सके।",
    "Progress you can see": "प्रगति जो आप देख सकते हैं",
    "Families follow attendance and progress in the Academorix app.":
      "परिवार Academorix ऐप में उपस्थिति और प्रगति देखते हैं।",
    "This week": "इस हफ़्ते",
    "Upcoming trial sessions": "आने वाले ट्रायल सेशन",
    "Book a place": "जगह बुक करें",
    "Where we train": "हम कहाँ प्रशिक्षण देते हैं",
    "Questions families ask": "परिवारों के सवाल",
    "What should my child bring?": "मेरे बच्चे को क्या लाना चाहिए?",
    "Sports clothes, trainers, a water bottle and a cap for outdoor sessions.":
      "खेल के कपड़े, स्पोर्ट्स शूज़, पानी की बोतल और बाहर के सेशन के लिए टोपी।",
    "Can I watch the session?": "क्या मैं सेशन देख सकता/सकती हूँ?",
    "Yes. Every branch has a seating area for families.": "हाँ। हर शाखा में परिवारों के बैठने की जगह है।",
    "How do I pay?": "भुगतान कैसे करें?",
    "By card in the Academorix app, monthly or by term.":
      "Academorix ऐप में कार्ड से, मासिक या टर्म के अनुसार।",
    "What happens if my child misses a session?": "अगर मेरा बच्चा कोई सेशन छोड़ दे तो क्या होगा?",
    "Tell the coach in the app before the session. You can make up a missed session in another group of the same level within four weeks, when it has a free place.":
      "सेशन से पहले ऐप में कोच को बता दें। छूटे हुए सेशन की भरपाई आप चार हफ़्तों के भीतर उसी स्तर के दूसरे समूह में कर सकते हैं, यदि वहाँ जगह खाली हो।",
    "Do you train outdoors in the summer?": "क्या आप गर्मियों में बाहर प्रशिक्षण देते हैं?",
    "From June to September outdoor sessions move indoors or start after sunset. Coaches call a water break every fifteen minutes all year.":
      "जून से सितंबर तक बाहर के सेशन अंदर होते हैं या सूर्यास्त के बाद शुरू होते हैं। कोच साल भर हर पंद्रह मिनट पर पानी पीने का ब्रेक देते हैं।",
    "Can my child move to another group?": "क्या मेरा बच्चा दूसरे समूह में जा सकता है?",
    "Yes. Coaches review every player at the end of each term and suggest a move when a child is ready for the next level.":
      "हाँ। कोच हर टर्म के अंत में हर खिलाड़ी का आकलन करते हैं और जब बच्चा अगले स्तर के लिए तैयार होता है तो समूह बदलने का सुझाव देते हैं।",
    "Is there a discount for brothers and sisters?": "क्या भाई-बहनों के लिए छूट है?",
    "The second and every further child from one family pays 10% less on monthly and term fees.":
      "एक परिवार के दूसरे और उसके बाद के हर बच्चे को मासिक और टर्म शुल्क पर 10% कम देना होता है।",
    "A week at the academy": "अकादमी में एक हफ़्ता",
    "Pictures from our sessions, shared with the families' permission.":
      "हमारे सेशन की तस्वीरें, परिवारों की अनुमति से साझा की गई हैं।",
    "A girl runs after the ball during a football drill":
      "फ़ुटबॉल ड्रिल के दौरान एक लड़की गेंद के पीछे दौड़ रही है",
    "A tennis player stretches for a forehand on the hard court":
      "हार्ड कोर्ट पर फ़ोरहैंड शॉट खेलता एक टेनिस खिलाड़ी",
    "A karate student holds a front stance in the dojo": "डोजो में फ्रंट स्टांस में खड़ा कराटे का एक छात्र",
    "What families say": "परिवार क्या कहते हैं",
    "My son talks about training all week. The coaches know every child by name, and he asks to go even on rainy days.":
      "मेरा बेटा पूरे हफ़्ते प्रशिक्षण की बातें करता है। कोच हर बच्चे को नाम से जानते हैं, और वह बारिश के दिनों में भी जाने को कहता है।",
    "Fatima, parent of an U10 player": "Fatima, U10 खिलाड़ी की अभिभावक",
    "She was afraid of deep water in September. By December she swam her first length on her own.":
      "सितंबर में वह गहरे पानी से डरती थी। दिसंबर तक उसने अकेले अपनी पहली लंबाई तैर ली।",
    "Parent of a beginner swimmer": "नए तैराक के अभिभावक",
    "Booking, payments and the weekly timetable are all in one app, so we never miss a session.":
      "बुकिंग, भुगतान और साप्ताहिक शेड्यूल सब एक ही ऐप में हैं, इसलिए हमारा कोई सेशन नहीं छूटता।",
    "Parent of two tennis players": "दो टेनिस खिलाड़ियों के अभिभावक",
    "Get the Elite app": "Elite ऐप पाएँ",
    "Your family's week at Elite Sports Academy, on your phone. Free for families.":
      "Elite Sports Academy में आपके परिवार का हफ़्ता, आपके फ़ोन पर। परिवारों के लिए निःशुल्क।",
    "Latest news": "ताज़ा समाचार",
    "Try a session on us": "हमारी तरफ़ से एक सेशन आज़माएँ",
    "Pick a day, meet the coach and see if it fits.":
      "कोई दिन चुनें, कोच से मिलें और देखें कि यह आपके अनुकूल है या नहीं।",
    "Call us": "हमें कॉल करें",
    "Elite Sports Academy, Dubai": "Elite Sports Academy, दुबई",
    "Football, swimming, tennis and karate for ages 4 to 16.":
      "4 से 16 वर्ष के बच्चों के लिए फ़ुटबॉल, तैराकी, टेनिस और कराटे।",
    "Elite Sports Academy": "Elite Sports Academy",
    "Youth sports academy in Dubai.": "दुबई में युवा खेल अकादमी।",
  },
  ur: {
    "Winter camp, 21 to 24 December at Downtown Sports Park.":
      "ونٹر کیمپ، 21 سے 24 دسمبر، ڈاؤن ٹاؤن اسپورٹس پارک میں۔",
    "See the camp": "کیمپ دیکھیں",
    Programmes: "پروگرام",
    Timetable: "شیڈول",
    Branches: "برانچیں",
    Fees: "فیس",
    Contact: "رابطہ کریں",
    "Book a free trial": "مفت ٹرائل بُک کریں",
    "Camps and events": "کیمپ اور ایونٹس",
    Coaches: "کوچ",
    "About us": "ہمارے بارے میں",
    News: "خبریں",
    "Fixtures and results": "میچ اور نتائج",
    Privacy: "رازداری",
    Terms: "شرائط و ضوابط",
    "Football, swimming, tennis and karate for ages 4 to 16 in Dubai and Riyadh.":
      "دبئی اور ریاض میں 4 سے 16 سال کے بچوں کے لیے فٹ بال، تیراکی، ٹینس اور کراٹے۔",
    Home: "ہوم",
    "Dubai · ages 4 to 16": "دبئی · 4 سے 16 سال",
    "Play more. Grow faster.": "زیادہ کھیلیں۔ تیزی سے آگے بڑھیں۔",
    "Coached sessions in football, swimming, tennis and karate, four evenings a week and Saturday mornings.":
      "فٹ بال، تیراکی، ٹینس اور کراٹے کے کوچ کی نگرانی میں سیشن، ہفتے میں چار شامیں اور سنیچر کی صبح۔",
    "A boy dribbles a football between cones on a sunlit pitch":
      "دھوپ والے میدان میں ایک لڑکا کونز کے بیچ فٹ بال ڈریبل کر رہا ہے",
    "See programmes": "پروگرام دیکھیں",
    "Coach to player ratio": "کوچ اور کھلاڑیوں کا تناسب",
    "Branches in Dubai and Riyadh": "دبئی اور ریاض میں برانچیں",
    Sports: "کھیل",
    "Years coaching": "سال کوچنگ کا تجربہ",
    "Find the right group": "اپنے لیے صحیح گروپ منتخب کریں",
    "Groups by age and level. Every new player starts with a free trial.":
      "عمر اور سطح کے مطابق گروپ۔ ہر نیا کھلاڑی مفت ٹرائل سے آغاز کرتا ہے۔",
    Register: "رجسٹر کریں",
    "Why families choose us": "خاندان ہمیں کیوں چنتے ہیں",
    "Qualified coaches": "اہل کوچ",
    "Every coach holds a current licence, first aid and a background check.":
      "ہر کوچ کے پاس درست لائسنس، ابتدائی طبی امداد کی تربیت اور بیک گراؤنڈ چیک موجود ہے۔",
    "Small groups": "چھوٹے گروپ",
    "Ten players per coach at most, so every child gets attention.":
      "ہر کوچ کے ساتھ زیادہ سے زیادہ دس کھلاڑی، تاکہ ہر بچے پر توجہ دی جا سکے۔",
    "Progress you can see": "ایسی پیش رفت جو آپ دیکھ سکتے ہیں",
    "Families follow attendance and progress in the Academorix app.":
      "خاندان Academorix ایپ میں حاضری اور پیش رفت دیکھتے ہیں۔",
    "This week": "اس ہفتے",
    "Upcoming trial sessions": "آنے والے ٹرائل سیشن",
    "Book a place": "جگہ بُک کریں",
    "Where we train": "ہم کہاں تربیت دیتے ہیں",
    "Questions families ask": "خاندانوں کے سوالات",
    "What should my child bring?": "میرا بچہ کیا ساتھ لائے؟",
    "Sports clothes, trainers, a water bottle and a cap for outdoor sessions.":
      "کھیل کے کپڑے، اسپورٹس شوز، پانی کی بوتل اور باہر کے سیشن کے لیے ٹوپی۔",
    "Can I watch the session?": "کیا میں سیشن دیکھ سکتا/سکتی ہوں؟",
    "Yes. Every branch has a seating area for families.":
      "جی ہاں۔ ہر برانچ میں خاندانوں کے بیٹھنے کی جگہ ہے۔",
    "How do I pay?": "ادائیگی کیسے کریں؟",
    "By card in the Academorix app, monthly or by term.":
      "Academorix ایپ میں کارڈ کے ذریعے، ماہانہ یا ٹرم کے حساب سے۔",
    "What happens if my child misses a session?": "اگر میرا بچہ کوئی سیشن چھوڑ دے تو کیا ہوگا؟",
    "Tell the coach in the app before the session. You can make up a missed session in another group of the same level within four weeks, when it has a free place.":
      "سیشن سے پہلے ایپ میں کوچ کو بتا دیں۔ چھوٹے ہوئے سیشن کی تلافی آپ چار ہفتوں کے اندر اسی سطح کے دوسرے گروپ میں کر سکتے ہیں، بشرطیکہ وہاں جگہ خالی ہو۔",
    "Do you train outdoors in the summer?": "کیا آپ گرمیوں میں باہر تربیت دیتے ہیں؟",
    "From June to September outdoor sessions move indoors or start after sunset. Coaches call a water break every fifteen minutes all year.":
      "جون سے ستمبر تک باہر کے سیشن اندر منتقل ہو جاتے ہیں یا غروبِ آفتاب کے بعد شروع ہوتے ہیں۔ کوچ سال بھر ہر پندرہ منٹ بعد پانی پینے کا وقفہ دیتے ہیں۔",
    "Can my child move to another group?": "کیا میرا بچہ دوسرے گروپ میں جا سکتا ہے؟",
    "Yes. Coaches review every player at the end of each term and suggest a move when a child is ready for the next level.":
      "جی ہاں۔ کوچ ہر ٹرم کے آخر میں ہر کھلاڑی کا جائزہ لیتے ہیں اور جب بچہ اگلی سطح کے لیے تیار ہو تو گروپ بدلنے کی تجویز دیتے ہیں۔",
    "Is there a discount for brothers and sisters?": "کیا بہن بھائیوں کے لیے رعایت ہے؟",
    "The second and every further child from one family pays 10% less on monthly and term fees.":
      "ایک خاندان کے دوسرے اور اس کے بعد ہر بچے کو ماہانہ اور ٹرم فیس پر 10% کم ادا کرنا ہوتا ہے۔",
    "A week at the academy": "اکیڈمی میں ایک ہفتہ",
    "Pictures from our sessions, shared with the families' permission.":
      "ہمارے سیشنز کی تصاویر، خاندانوں کی اجازت سے شیئر کی گئی ہیں۔",
    "A girl runs after the ball during a football drill":
      "فٹ بال ڈرل کے دوران ایک لڑکی گیند کے پیچھے دوڑ رہی ہے",
    "A tennis player stretches for a forehand on the hard court":
      "ہارڈ کورٹ پر فور ہینڈ شاٹ کھیلتا ہوا ایک ٹینس کھلاڑی",
    "A karate student holds a front stance in the dojo":
      "ڈوجو میں فرنٹ اسٹانس میں کھڑا کراٹے کا ایک طالب علم",
    "What families say": "خاندان کیا کہتے ہیں",
    "My son talks about training all week. The coaches know every child by name, and he asks to go even on rainy days.":
      "میرا بیٹا پورا ہفتہ تربیت کی باتیں کرتا ہے۔ کوچ ہر بچے کو نام سے جانتے ہیں، اور وہ بارش کے دنوں میں بھی جانے کو کہتا ہے۔",
    "Fatima, parent of an U10 player": "Fatima، U10 کھلاڑی کی سرپرست",
    "She was afraid of deep water in September. By December she swam her first length on her own.":
      "ستمبر میں وہ گہرے پانی سے ڈرتی تھی۔ دسمبر تک اس نے اکیلے اپنی پہلی لمبائی تیر لی۔",
    "Parent of a beginner swimmer": "نئے تیراک کے سرپرست",
    "Booking, payments and the weekly timetable are all in one app, so we never miss a session.":
      "بکنگ، ادائیگیاں اور ہفتہ وار شیڈول سب ایک ہی ایپ میں ہیں، اس لیے ہمارا کوئی سیشن نہیں چھوٹتا۔",
    "Parent of two tennis players": "دو ٹینس کھلاڑیوں کے سرپرست",
    "Get the Elite app": "Elite ایپ حاصل کریں",
    "Your family's week at Elite Sports Academy, on your phone. Free for families.":
      "Elite Sports Academy میں آپ کے خاندان کا ہفتہ، آپ کے فون پر۔ خاندانوں کے لیے مفت۔",
    "Latest news": "تازہ ترین خبریں",
    "Try a session on us": "ہماری طرف سے ایک سیشن آزمائیں",
    "Pick a day, meet the coach and see if it fits.":
      "کوئی دن چنیں، کوچ سے ملیں اور دیکھیں کہ یہ آپ کے لیے مناسب ہے یا نہیں۔",
    "Call us": "ہمیں کال کریں",
    "Elite Sports Academy, Dubai": "Elite Sports Academy، دبئی",
    "Football, swimming, tennis and karate for ages 4 to 16.":
      "4 سے 16 سال کے بچوں کے لیے فٹ بال، تیراکی، ٹینس اور کراٹے۔",
    "Elite Sports Academy": "Elite Sports Academy",
    "Youth sports academy in Dubai.": "دبئی میں نوجوانوں کی کھیلوں کی اکیڈمی۔",
  },
};

// --- Ace Tennis Club: French and German, the home page ----------------------------------------------------

const NB = " ";

export const ACE_TRANSLATIONS: SeedTranslations = {
  fr: {
    "Squad assessments for the spring term are open.":
      "Les évaluations du groupe performance pour le trimestre de printemps sont ouvertes.",
    "Book an assessment": "Réserver une évaluation",
    Programmes: "Programmes",
    Coaches: "Entraîneurs",
    Contact: "Contact",
    "Book a taster": "Réserver une séance découverte",
    Privacy: "Confidentialité",
    Terms: "Conditions",
    "Tennis for children and adults in Dubai.":
      "Du tennis pour les enfants et les adultes à Dubaï.",
    Home: "Accueil",
    Dubai: "Dubaï",
    "Play your best tennis": "Jouez votre meilleur tennis",
    "From the first rally to tournament play, coached on four courts.":
      "Du premier échange à la compétition, encadré par des entraîneurs sur quatre courts.",
    "See the programmes": "Voir les programmes",
    Register: "S’inscrire",
    "This week": "Cette semaine",
    "Tasters and assessments": "Séances découverte et évaluations",
    "Book a place": "Réserver une place",
    "Coached by players": "Des entraîneurs qui ont joué",
    "Faisal played on the tour for eight years before he started coaching. He runs the performance squad and the adult evenings.":
      "Faisal a joué sur le circuit pendant huit ans avant de devenir entraîneur. Il dirige le groupe performance et les soirées pour adultes.",
    "Faisal, the head coach, on court in a club polo":
      "Faisal, l’entraîneur principal, sur le court en polo du club",
    Questions: "Questions",
    "Do I need my own racket?": `Dois-je avoir ma propre raquette${NB}?`,
    "No. We lend rackets for tasters and the first month.":
      "Non. Nous prêtons des raquettes pour les séances découverte et le premier mois.",
    "How do I join the squad?": `Comment rejoindre le groupe performance${NB}?`,
    "Book an assessment. The coach will suggest the right group.":
      "Réservez une évaluation. L’entraîneur vous proposera le bon groupe.",
    "Try a session": "Essayez une séance",
    "Pick a squad and book a trial session.":
      "Choisissez un groupe et réservez une séance d’essai.",
    "Ace Tennis Club": "Ace Tennis Club",
    "Mini tennis, a performance squad and adult cardio tennis in Dubai.":
      "Mini-tennis, groupe performance et cardio tennis pour adultes à Dubaï.",
  },
  de: {
    "Squad assessments for the spring term are open.":
      "Die Einstufungen für die Leistungsgruppe im Frühjahr sind geöffnet.",
    "Book an assessment": "Einstufung buchen",
    Programmes: "Programme",
    Coaches: "Trainer:innen",
    Contact: "Kontakt",
    "Book a taster": "Schnuppertraining buchen",
    Privacy: "Datenschutz",
    Terms: "Bedingungen",
    "Tennis for children and adults in Dubai.": "Tennis für Kinder und Erwachsene in Dubai.",
    Home: "Startseite",
    Dubai: "Dubai",
    "Play your best tennis": "Spielen Sie Ihr bestes Tennis",
    "From the first rally to tournament play, coached on four courts.":
      "Vom ersten Ballwechsel bis zum Turnier, betreut auf vier Plätzen.",
    "See the programmes": "Programme ansehen",
    Register: "Anmelden",
    "This week": "Diese Woche",
    "Tasters and assessments": "Schnuppertraining und Einstufungen",
    "Book a place": "Platz buchen",
    "Coached by players": "Trainer:innen mit Spielerfahrung",
    "Faisal played on the tour for eight years before he started coaching. He runs the performance squad and the adult evenings.":
      "Faisal spielte acht Jahre auf der Tour, bevor er Trainer wurde. Er leitet die Leistungsgruppe und die Abende für Erwachsene.",
    "Faisal, the head coach, on court in a club polo":
      "Faisal, der Cheftrainer, im Vereins-Poloshirt auf dem Platz",
    Questions: "Fragen",
    "Do I need my own racket?": "Brauche ich einen eigenen Schläger?",
    "No. We lend rackets for tasters and the first month.":
      "Nein. Für das Schnuppertraining und den ersten Monat leihen wir Schläger aus.",
    "How do I join the squad?": "Wie komme ich in die Leistungsgruppe?",
    "Book an assessment. The coach will suggest the right group.":
      "Buchen Sie eine Einstufung. Die Trainerin oder der Trainer empfiehlt die passende Gruppe.",
    "Try a session": "Eine Einheit ausprobieren",
    "Pick a squad and book a trial session.":
      "Wählen Sie eine Gruppe und buchen Sie ein Probetraining.",
    "Ace Tennis Club": "Ace Tennis Club",
    "Mini tennis, a performance squad and adult cardio tennis in Dubai.":
      "Minitennis, Leistungsgruppe und Cardio-Tennis für Erwachsene in Dubai.",
  },
};

/** The pages of each academy that gain the new texts (the frame always does). */
export const ELITE_TRANSLATED_PAGES = ["/"] as const;
export const ACE_TRANSLATED_PAGES = ["/"] as const;
