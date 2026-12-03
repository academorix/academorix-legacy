import { Layout } from "../components/layout";
import { Facts, Paragraph, Steps, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Website → the visitor (backlog NL2): one plain acknowledgement after a landing form (demo, DPA,
 * beta; the backend's fallback also knows the AI waitlist) was accepted. Academorix's own mail.
 *
 * It carries nothing the visitor typed — no name, academy, message or phone — only the form kind
 * (fixed copy) and our short reference, so a mistyped or someone else's address learns nothing
 * and nothing the visitor wrote is echoed back. No button, no link to track, no marketing.
 */
export type LeadAcknowledgedKind = "demo" | "dpa" | "beta" | "waitlist";

export interface LeadAcknowledgedEmailProps {
  kind: LeadAcknowledgedKind;
  /** Short submission reference (the same one the team inbox sees). */
  reference: string;
  locale?: EmailLocale;
}

interface KindCopy {
  subject: string;
  title: string;
  intro: string;
  next: readonly string[];
}

const copy = bilingual<{
  eyebrow: string;
  reference: string;
  reply: string;
  reason: string;
  kinds: Record<LeadAcknowledgedKind, KindCopy>;
}>({
  en: {
    eyebrow: "Request received",
    reference: "Reference",
    reply: "Questions in the meantime? Reply to this email and quote the reference.",
    reason:
      "You're getting this because this address was entered on a form at academorix.com. If that wasn't you, you can ignore this email.",
    kinds: {
      demo: {
        subject: "We've got your demo request",
        title: "Thanks for asking for a demo",
        intro: "Your request reached the Academorix team.",
        next: [
          "Someone from the team reads your request.",
          "We email you to find a time that suits you.",
          "On the call, we show Academorix with your own questions in mind.",
        ],
      },
      dpa: {
        subject: "We've got your DPA request",
        title: "Your DPA request is in",
        intro: "Your request for the data processing agreement reached the Academorix team.",
        next: [
          "We prepare the agreement for your organisation.",
          "We email it to this address.",
          "We follow up if anything needs your input.",
        ],
      },
      beta: {
        subject: "You're on the Academorix beta list",
        title: "You're on the beta list",
        intro: "Your sign-up for the Academorix mobile beta reached the team.",
        next: [
          "We email you an invitation to test the app.",
          "Open the invitation on your phone to install the app.",
        ],
      },
      waitlist: {
        subject: "You're on the Academorix waitlist",
        title: "You're on the waitlist",
        intro: "Your sign-up reached the Academorix team.",
        next: ["We email this address when your place opens."],
      },
    },
  },
  ar: {
    eyebrow: "تم استلام الطلب",
    reference: "المرجع",
    reply: "هل لديك أسئلة حتى ذلك الحين؟ ردّ على هذه الرسالة واذكر رقم المرجع.",
    reason:
      "تصلك هذه الرسالة لأن هذا العنوان أُدخل في نموذج على academorix.com. إن لم تكن أنت من أدخله، فتجاهل هذه الرسالة.",
    kinds: {
      demo: {
        subject: "تلقّينا طلبك لعرض توضيحي",
        title: "شكراً لطلبك عرضاً توضيحياً",
        intro: "وصل طلبك إلى فريق أكاديموريكس.",
        next: [
          "يقرأ أحد أعضاء الفريق طلبك.",
          "نراسلك عبر البريد الإلكتروني لتحديد موعد يناسبك.",
          "خلال المكالمة، نعرض لك أكاديموريكس مع مراعاة أسئلتك.",
        ],
      },
      dpa: {
        subject: "تلقّينا طلبك لاتفاقية معالجة البيانات",
        title: "وصلنا طلبك لاتفاقية معالجة البيانات",
        intro: "وصل طلبك للحصول على اتفاقية معالجة البيانات إلى فريق أكاديموريكس.",
        next: [
          "نُعِدّ الاتفاقية لمؤسستك.",
          "نرسلها إلى هذا العنوان.",
          "نتابع معك إن احتجنا إلى أي معلومات منك.",
        ],
      },
      beta: {
        subject: "أنت الآن على قائمة النسخة التجريبية من أكاديموريكس",
        title: "أنت الآن على قائمة النسخة التجريبية",
        intro: "وصل تسجيلك في النسخة التجريبية من تطبيق أكاديموريكس إلى الفريق.",
        next: ["نرسل إليك دعوة لتجربة التطبيق.", "افتح الدعوة على هاتفك لتثبيت التطبيق."],
      },
      waitlist: {
        subject: "أنت الآن على قائمة الانتظار في أكاديموريكس",
        title: "أنت الآن على قائمة الانتظار",
        intro: "وصل تسجيلك إلى فريق أكاديموريكس.",
        next: ["نراسلك على هذا العنوان عندما يحين دورك."],
      },
    },
  },
  ru: {
    eyebrow: "Заявка получена",
    reference: "Номер",
    reply: "Есть вопросы? Ответьте на это письмо и укажите номер заявки.",
    reason:
      "Вы получили это письмо, так как этот адрес указали в форме на academorix.com. Если это были не вы, просто проигнорируйте письмо.",
    kinds: {
      demo: {
        subject: "Мы получили вашу заявку на демонстрацию",
        title: "Спасибо за заявку на демонстрацию",
        intro: "Ваша заявка дошла до команды Academorix.",
        next: [
          "Кто-то из команды прочитает вашу заявку.",
          "Мы напишем вам, чтобы подобрать удобное время.",
          "На встрече покажем Academorix с учётом ваших вопросов.",
        ],
      },
      dpa: {
        subject: "Мы получили ваш запрос DPA",
        title: "Запрос DPA получен",
        intro: "Ваш запрос соглашения об обработке данных дошёл до команды Academorix.",
        next: [
          "Мы подготовим соглашение для вашей организации.",
          "Отправим его на этот адрес.",
          "Свяжемся с вами, если понадобятся уточнения.",
        ],
      },
      beta: {
        subject: "Вы в списке бета-тестирования Academorix",
        title: "Вы в списке бета-тестирования",
        intro: "Ваша заявка на бета-версию мобильного приложения Academorix дошла до команды.",
        next: [
          "Мы пришлём вам приглашение протестировать приложение.",
          "Откройте приглашение на телефоне, чтобы установить приложение.",
        ],
      },
      waitlist: {
        subject: "Вы в листе ожидания Academorix",
        title: "Вы в листе ожидания",
        intro: "Ваша заявка дошла до команды Academorix.",
        next: ["Мы напишем на этот адрес, когда подойдёт ваша очередь."],
      },
    },
  },
  hi: {
    eyebrow: "अनुरोध मिला",
    reference: "संदर्भ",
    reply: "इस बीच कोई सवाल? इस ईमेल का जवाब दें और संदर्भ बताएँ।",
    reason:
      "आपको यह ईमेल इसलिए मिला है क्योंकि academorix.com पर एक फ़ॉर्म में यह पता दर्ज किया गया था। अगर वह आप नहीं थे, तो इस ईमेल को अनदेखा कर सकते हैं।",
    kinds: {
      demo: {
        subject: "हमें आपका डेमो अनुरोध मिल गया है",
        title: "डेमो माँगने के लिए धन्यवाद",
        intro: "आपका अनुरोध Academorix टीम तक पहुँच गया है।",
        next: [
          "टीम का कोई सदस्य आपका अनुरोध पढ़ेगा।",
          "आपके लिए सुविधाजनक समय तय करने के लिए हम आपको ईमेल करेंगे।",
          "कॉल पर हम आपके सवालों को ध्यान में रखकर Academorix दिखाएँगे।",
        ],
      },
      dpa: {
        subject: "हमें आपका DPA अनुरोध मिल गया है",
        title: "आपका DPA अनुरोध दर्ज हो गया है",
        intro: "डेटा प्रोसेसिंग समझौते के लिए आपका अनुरोध Academorix टीम तक पहुँच गया है।",
        next: [
          "हम आपके संगठन के लिए समझौता तैयार करेंगे।",
          "हम उसे इसी पते पर ईमेल करेंगे।",
          "अगर किसी बात पर आपकी राय चाहिए होगी, तो हम आपसे संपर्क करेंगे।",
        ],
      },
      beta: {
        subject: "आप Academorix बीटा सूची में हैं",
        title: "आप बीटा सूची में हैं",
        intro: "Academorix मोबाइल बीटा के लिए आपका साइन-अप टीम तक पहुँच गया है।",
        next: ["हम आपको ऐप टेस्ट करने का आमंत्रण ईमेल करेंगे।", "ऐप इंस्टॉल करने के लिए आमंत्रण अपने फ़ोन पर खोलें।"],
      },
      waitlist: {
        subject: "आप Academorix प्रतीक्षा सूची में हैं",
        title: "आप प्रतीक्षा सूची में हैं",
        intro: "आपका साइन-अप Academorix टीम तक पहुँच गया है।",
        next: ["आपकी जगह खुलने पर हम इसी पते पर ईमेल करेंगे।"],
      },
    },
  },
  ur: {
    eyebrow: "درخواست موصول ہوئی",
    reference: "حوالہ",
    reply: "اس دوران کوئی سوال؟ اس ای میل کا جواب دیں اور حوالہ لکھیں۔",
    reason:
      "آپ کو یہ ای میل اس لیے ملی ہے کہ academorix.com پر ایک فارم میں یہ پتہ درج کیا گیا تھا۔ اگر وہ آپ نہیں تھے تو اس ای میل کو نظر انداز کر سکتے ہیں۔",
    kinds: {
      demo: {
        subject: "ہمیں آپ کی ڈیمو کی درخواست مل گئی ہے",
        title: "ڈیمو مانگنے کا شکریہ",
        intro: "آپ کی درخواست Academorix ٹیم تک پہنچ گئی ہے۔",
        next: [
          "ٹیم کا کوئی رکن آپ کی درخواست پڑھے گا۔",
          "آپ کی سہولت کا وقت طے کرنے کے لیے ہم آپ کو ای میل کریں گے۔",
          "کال پر ہم آپ کے سوالات کو مدنظر رکھ کر Academorix دکھائیں گے۔",
        ],
      },
      dpa: {
        subject: "ہمیں آپ کی DPA کی درخواست مل گئی ہے",
        title: "آپ کی DPA کی درخواست درج ہو گئی ہے",
        intro: "ڈیٹا پروسیسنگ معاہدے کے لیے آپ کی درخواست Academorix ٹیم تک پہنچ گئی ہے۔",
        next: [
          "ہم آپ کی تنظیم کے لیے معاہدہ تیار کریں گے۔",
          "ہم اسے اسی پتے پر ای میل کریں گے۔",
          "اگر کسی بات پر آپ کی رائے درکار ہو تو ہم رابطہ کریں گے۔",
        ],
      },
      beta: {
        subject: "آپ Academorix بیٹا فہرست میں شامل ہیں",
        title: "آپ بیٹا فہرست میں شامل ہیں",
        intro: "Academorix موبائل بیٹا کے لیے آپ کا سائن اپ ٹیم تک پہنچ گیا ہے۔",
        next: [
          "ہم آپ کو ایپ ٹیسٹ کرنے کی دعوت ای میل کریں گے۔",
          "ایپ انسٹال کرنے کے لیے دعوت اپنے فون پر کھولیں۔",
        ],
      },
      waitlist: {
        subject: "آپ Academorix کی انتظار فہرست میں ہیں",
        title: "آپ انتظار فہرست میں ہیں",
        intro: "آپ کا سائن اپ Academorix ٹیم تک پہنچ گیا ہے۔",
        next: ["آپ کی باری آنے پر ہم اسی پتے پر ای میل کریں گے۔"],
      },
    },
  },
  bn: {
    eyebrow: "অনুরোধ পাওয়া গেছে",
    reference: "রেফারেন্স",
    reply: "এর মধ্যে কোনো প্রশ্ন? এই ইমেলের উত্তর দিন এবং রেফারেন্সটি উল্লেখ করুন।",
    reason:
      "academorix.com-এর একটি ফর্মে এই ঠিকানা দেওয়া হয়েছিল বলে আপনি এটি পাচ্ছেন। সেটি আপনি না হলে এই ইমেলটি উপেক্ষা করতে পারেন।",
    kinds: {
      demo: {
        subject: "আমরা আপনার ডেমো অনুরোধ পেয়েছি",
        title: "ডেমো চাওয়ার জন্য ধন্যবাদ",
        intro: "আপনার অনুরোধ Academorix টিমের কাছে পৌঁছেছে।",
        next: [
          "টিমের কেউ আপনার অনুরোধটি পড়বেন।",
          "আপনার সুবিধামতো সময় ঠিক করতে আমরা আপনাকে ইমেল করব।",
          "কলে আমরা আপনার প্রশ্নগুলো মাথায় রেখে Academorix দেখাব।",
        ],
      },
      dpa: {
        subject: "আমরা আপনার DPA অনুরোধ পেয়েছি",
        title: "আপনার DPA অনুরোধ জমা হয়েছে",
        intro: "ডেটা প্রসেসিং চুক্তির জন্য আপনার অনুরোধ Academorix টিমের কাছে পৌঁছেছে।",
        next: [
          "আমরা আপনার প্রতিষ্ঠানের জন্য চুক্তিটি প্রস্তুত করব।",
          "আমরা এটি এই ঠিকানায় ইমেল করব।",
          "কোনো বিষয়ে আপনার মতামত দরকার হলে আমরা যোগাযোগ করব।",
        ],
      },
      beta: {
        subject: "আপনি Academorix বিটা তালিকায় আছেন",
        title: "আপনি বিটা তালিকায় আছেন",
        intro: "Academorix মোবাইল বিটার জন্য আপনার সাইন-আপ টিমের কাছে পৌঁছেছে।",
        next: [
          "অ্যাপটি পরীক্ষা করার আমন্ত্রণ আমরা আপনাকে ইমেল করব।",
          "অ্যাপটি ইনস্টল করতে আপনার ফোনে আমন্ত্রণটি খুলুন।",
        ],
      },
      waitlist: {
        subject: "আপনি Academorix অপেক্ষমাণ তালিকায় আছেন",
        title: "আপনি অপেক্ষমাণ তালিকায় আছেন",
        intro: "আপনার সাইন-আপ Academorix টিমের কাছে পৌঁছেছে।",
        next: ["আপনার জায়গা খুললে আমরা এই ঠিকানায় ইমেল করব।"],
      },
    },
  },
  ml: {
    eyebrow: "അഭ്യർത്ഥന ലഭിച്ചു",
    reference: "റഫറൻസ്",
    reply: "അതിനിടെ ചോദ്യങ്ങളുണ്ടോ? ഈ ഇമെയിലിന് മറുപടി നൽകി റഫറൻസ് പരാമർശിക്കുക.",
    reason:
      "academorix.com-ലെ ഒരു ഫോമിൽ ഈ വിലാസം നൽകിയതിനാലാണ് നിങ്ങൾക്ക് ഇത് ലഭിക്കുന്നത്. അത് നിങ്ങളല്ലെങ്കിൽ, ഈ ഇമെയിൽ അവഗണിക്കാം.",
    kinds: {
      demo: {
        subject: "നിങ്ങളുടെ ഡെമോ അഭ്യർത്ഥന ലഭിച്ചു",
        title: "ഡെമോ ആവശ്യപ്പെട്ടതിന് നന്ദി",
        intro: "നിങ്ങളുടെ അഭ്യർത്ഥന Academorix ടീമിന് ലഭിച്ചു.",
        next: [
          "ടീമിലെ ഒരാൾ നിങ്ങളുടെ അഭ്യർത്ഥന വായിക്കും.",
          "നിങ്ങൾക്ക് സൗകര്യപ്രദമായ സമയം കണ്ടെത്താൻ ഞങ്ങൾ ഇമെയിൽ ചെയ്യും.",
          "കോളിൽ, നിങ്ങളുടെ ചോദ്യങ്ങൾ മനസ്സിൽ വെച്ച് ഞങ്ങൾ Academorix കാണിക്കും.",
        ],
      },
      dpa: {
        subject: "നിങ്ങളുടെ DPA അഭ്യർത്ഥന ലഭിച്ചു",
        title: "നിങ്ങളുടെ DPA അഭ്യർത്ഥന രേഖപ്പെടുത്തി",
        intro: "ഡാറ്റ പ്രോസസ്സിംഗ് കരാറിനായുള്ള നിങ്ങളുടെ അഭ്യർത്ഥന Academorix ടീമിന് ലഭിച്ചു.",
        next: [
          "നിങ്ങളുടെ സ്ഥാപനത്തിനായി ഞങ്ങൾ കരാർ തയ്യാറാക്കും.",
          "ഞങ്ങൾ അത് ഈ വിലാസത്തിലേക്ക് ഇമെയിൽ ചെയ്യും.",
          "നിങ്ങളുടെ അഭിപ്രായം ആവശ്യമുണ്ടെങ്കിൽ ഞങ്ങൾ ബന്ധപ്പെടും.",
        ],
      },
      beta: {
        subject: "നിങ്ങൾ Academorix ബീറ്റ പട്ടികയിലുണ്ട്",
        title: "നിങ്ങൾ ബീറ്റ പട്ടികയിലുണ്ട്",
        intro: "Academorix മൊബൈൽ ബീറ്റയ്ക്കുള്ള നിങ്ങളുടെ സൈൻ-അപ്പ് ടീമിന് ലഭിച്ചു.",
        next: [
          "ആപ്പ് പരീക്ഷിക്കാനുള്ള ക്ഷണം ഞങ്ങൾ ഇമെയിൽ ചെയ്യും.",
          "ആപ്പ് ഇൻസ്റ്റാൾ ചെയ്യാൻ ക്ഷണം നിങ്ങളുടെ ഫോണിൽ തുറക്കുക.",
        ],
      },
      waitlist: {
        subject: "നിങ്ങൾ Academorix കാത്തിരിപ്പ് പട്ടികയിലുണ്ട്",
        title: "നിങ്ങൾ കാത്തിരിപ്പ് പട്ടികയിലുണ്ട്",
        intro: "നിങ്ങളുടെ സൈൻ-അപ്പ് Academorix ടീമിന് ലഭിച്ചു.",
        next: ["നിങ്ങളുടെ ഊഴം വരുമ്പോൾ ഈ വിലാസത്തിലേക്ക് ഇമെയിൽ ചെയ്യും."],
      },
    },
  },
  fil: {
    eyebrow: "Natanggap ang kahilingan",
    reference: "Reference",
    reply: "May tanong habang naghihintay? Sumagot sa email na ito at banggitin ang reference.",
    reason:
      "Natanggap mo ito dahil inilagay ang address na ito sa isang form sa academorix.com. Kung hindi ikaw iyon, maaari mong balewalain ang email na ito.",
    kinds: {
      demo: {
        subject: "Natanggap namin ang iyong kahilingan para sa demo",
        title: "Salamat sa paghingi ng demo",
        intro: "Nakarating na sa Academorix team ang iyong kahilingan.",
        next: [
          "Babasahin ng isang miyembro ng team ang iyong kahilingan.",
          "Mag-e-email kami para maghanap ng oras na swak sa iyo.",
          "Sa tawag, ipapakita namin ang Academorix batay sa sarili mong mga tanong.",
        ],
      },
      dpa: {
        subject: "Natanggap namin ang iyong kahilingan para sa DPA",
        title: "Natanggap na ang iyong kahilingan para sa DPA",
        intro:
          "Nakarating na sa Academorix team ang iyong kahilingan para sa data processing agreement.",
        next: [
          "Ihahanda namin ang kasunduan para sa iyong organisasyon.",
          "Ipapadala namin ito sa address na ito.",
          "Babalikan ka namin kung may kailangan kaming malaman mula sa iyo.",
        ],
      },
      beta: {
        subject: "Nasa beta list ka na ng Academorix",
        title: "Nasa beta list ka na",
        intro: "Nakarating na sa team ang iyong pag-sign up sa Academorix mobile beta.",
        next: [
          "Mag-e-email kami ng imbitasyon para subukan ang app.",
          "Buksan ang imbitasyon sa iyong telepono para i-install ang app.",
        ],
      },
      waitlist: {
        subject: "Nasa waitlist ka na ng Academorix",
        title: "Nasa waitlist ka na",
        intro: "Nakarating na sa Academorix team ang iyong pag-sign up.",
        next: ["Mag-e-email kami sa address na ito kapag bukas na ang iyong puwesto."],
      },
    },
  },
  fa: {
    eyebrow: "درخواست دریافت شد",
    reference: "شماره پیگیری",
    reply: "در این فاصله سؤالی دارید؟ به همین ایمیل پاسخ دهید و شماره پیگیری را ذکر کنید.",
    reason:
      "این ایمیل را دریافت کرده‌اید چون این نشانی در فرمی در academorix.com وارد شده است. اگر شما نبودید، می‌توانید این ایمیل را نادیده بگیرید.",
    kinds: {
      demo: {
        subject: "درخواست دموی شما را دریافت کردیم",
        title: "سپاس از درخواست دمو",
        intro: "درخواست شما به تیم Academorix رسید.",
        next: [
          "یکی از اعضای تیم درخواستتان را می‌خواند.",
          "برای یافتن زمانی مناسب به شما ایمیل می‌زنیم.",
          "در تماس، Academorix را با توجه به پرسش‌های خودتان نشان می‌دهیم.",
        ],
      },
      dpa: {
        subject: "درخواست DPA شما را دریافت کردیم",
        title: "درخواست DPA شما ثبت شد",
        intro: "درخواست شما برای قرارداد پردازش داده به تیم Academorix رسید.",
        next: [
          "قرارداد را برای سازمان شما آماده می‌کنیم.",
          "آن را به همین نشانی ایمیل می‌کنیم.",
          "اگر به نظر شما نیاز باشد، با شما تماس می‌گیریم.",
        ],
      },
      beta: {
        subject: "شما در فهرست بتای Academorix هستید",
        title: "شما در فهرست بتا هستید",
        intro: "ثبت‌نام شما برای نسخه بتای موبایل Academorix به تیم رسید.",
        next: [
          "دعوت‌نامه‌ای برای آزمایش اپ برایتان ایمیل می‌کنیم.",
          "برای نصب اپ، دعوت‌نامه را روی گوشی خود باز کنید.",
        ],
      },
      waitlist: {
        subject: "شما در فهرست انتظار Academorix هستید",
        title: "شما در فهرست انتظار هستید",
        intro: "ثبت‌نام شما به تیم Academorix رسید.",
        next: ["وقتی نوبت شما برسد، به همین نشانی ایمیل می‌زنیم."],
      },
    },
  },
  "zh-Hans": {
    eyebrow: "已收到请求",
    reference: "参考编号",
    reply: "在此期间有疑问？直接回复此邮件并注明参考编号。",
    reason:
      "你收到这封邮件，是因为有人在 academorix.com 的表单中填写了此地址。如果不是你，可以忽略此邮件。",
    kinds: {
      demo: {
        subject: "我们已收到你的演示请求",
        title: "感谢你申请演示",
        intro: "你的请求已送达 Academorix 团队。",
        next: [
          "团队成员会阅读你的请求。",
          "我们会发邮件与你约定合适的时间。",
          "通话中，我们会结合你的问题演示 Academorix。",
        ],
      },
      dpa: {
        subject: "我们已收到你的 DPA 请求",
        title: "你的 DPA 请求已提交",
        intro: "你关于数据处理协议的请求已送达 Academorix 团队。",
        next: [
          "我们会为你的组织准备协议。",
          "我们会将其发送到此邮箱。",
          "如有需要你补充的内容，我们会跟进。",
        ],
      },
      beta: {
        subject: "你已加入 Academorix 测试名单",
        title: "你已加入测试名单",
        intro: "你报名 Academorix 移动端测试的申请已送达团队。",
        next: ["我们会通过邮件发送测试应用的邀请。", "在手机上打开邀请即可安装应用。"],
      },
      waitlist: {
        subject: "你已加入 Academorix 候补名单",
        title: "你已加入候补名单",
        intro: "你的报名已送达 Academorix 团队。",
        next: ["名额开放时，我们会发送邮件到此地址。"],
      },
    },
  },
  fr: {
    eyebrow: "Demande reçue",
    reference: "Référence",
    reply: "Une question d’ici là ? Répondez à cet e-mail en indiquant la référence.",
    reason:
      "Vous recevez cet e-mail parce que cette adresse a été saisie dans un formulaire sur academorix.com. Si ce n’était pas vous, vous pouvez ignorer cet e-mail.",
    kinds: {
      demo: {
        subject: "Nous avons bien reçu votre demande de démo",
        title: "Merci pour votre demande de démo",
        intro: "Votre demande est parvenue à l’équipe Academorix.",
        next: [
          "Un membre de l’équipe lit votre demande.",
          "Nous vous écrivons pour trouver un créneau qui vous convient.",
          "Pendant l’appel, nous vous présentons Academorix en partant de vos questions.",
        ],
      },
      dpa: {
        subject: "Nous avons bien reçu votre demande de DPA",
        title: "Votre demande de DPA est enregistrée",
        intro:
          "Votre demande d’accord de traitement des données est parvenue à l’équipe Academorix.",
        next: [
          "Nous préparons l’accord pour votre organisation.",
          "Nous l’envoyons à cette adresse.",
          "Nous revenons vers vous si nous avons besoin de précisions.",
        ],
      },
      beta: {
        subject: "Vous êtes inscrit à la bêta d’Academorix",
        title: "Vous êtes sur la liste bêta",
        intro: "Votre inscription à la bêta mobile d’Academorix est parvenue à l’équipe.",
        next: [
          "Nous vous envoyons une invitation pour tester l’app.",
          "Ouvrez l’invitation sur votre téléphone pour installer l’app.",
        ],
      },
      waitlist: {
        subject: "Vous êtes sur la liste d’attente d’Academorix",
        title: "Vous êtes sur la liste d’attente",
        intro: "Votre inscription est parvenue à l’équipe Academorix.",
        next: ["Nous vous écrivons à cette adresse dès que votre place est disponible."],
      },
    },
  },
  es: {
    eyebrow: "Solicitud recibida",
    reference: "Referencia",
    reply: "¿Tienes preguntas mientras tanto? Responde a este correo e indica la referencia.",
    reason:
      "Recibes este correo porque esta dirección se introdujo en un formulario de academorix.com. Si no fuiste tú, puedes ignorarlo.",
    kinds: {
      demo: {
        subject: "Hemos recibido tu solicitud de demo",
        title: "Gracias por pedir una demo",
        intro: "Tu solicitud ha llegado al equipo de Academorix.",
        next: [
          "Alguien del equipo lee tu solicitud.",
          "Te escribimos para encontrar un horario que te venga bien.",
          "En la llamada te mostramos Academorix pensando en tus propias preguntas.",
        ],
      },
      dpa: {
        subject: "Hemos recibido tu solicitud de DPA",
        title: "Tu solicitud de DPA está registrada",
        intro:
          "Tu solicitud del acuerdo de tratamiento de datos ha llegado al equipo de Academorix.",
        next: [
          "Preparamos el acuerdo para tu organización.",
          "Te lo enviamos a esta dirección.",
          "Te contactamos si necesitamos algo de tu parte.",
        ],
      },
      beta: {
        subject: "Estás en la lista de la beta de Academorix",
        title: "Estás en la lista de la beta",
        intro: "Tu registro en la beta móvil de Academorix ha llegado al equipo.",
        next: [
          "Te enviamos por correo una invitación para probar la app.",
          "Abre la invitación en tu teléfono para instalar la app.",
        ],
      },
      waitlist: {
        subject: "Estás en la lista de espera de Academorix",
        title: "Estás en la lista de espera",
        intro: "Tu registro ha llegado al equipo de Academorix.",
        next: ["Te escribimos a esta dirección cuando haya una plaza para ti."],
      },
    },
  },
  "pt-BR": {
    eyebrow: "Solicitação recebida",
    reference: "Referência",
    reply: "Alguma dúvida enquanto isso? Responda a este e-mail e informe a referência.",
    reason:
      "Você está recebendo este e-mail porque este endereço foi informado em um formulário em academorix.com. Se não foi você, pode ignorar este e-mail.",
    kinds: {
      demo: {
        subject: "Recebemos sua solicitação de demonstração",
        title: "Obrigado por pedir uma demonstração",
        intro: "Sua solicitação chegou à equipe do Academorix.",
        next: [
          "Alguém da equipe lê sua solicitação.",
          "Enviamos um e-mail para combinar um horário que funcione para você.",
          "Na chamada, mostramos o Academorix com base nas suas perguntas.",
        ],
      },
      dpa: {
        subject: "Recebemos sua solicitação de DPA",
        title: "Sua solicitação de DPA foi registrada",
        intro: "Sua solicitação do acordo de tratamento de dados chegou à equipe do Academorix.",
        next: [
          "Preparamos o acordo para sua organização.",
          "Enviamos o acordo para este endereço.",
          "Entramos em contato se precisarmos de alguma informação sua.",
        ],
      },
      beta: {
        subject: "Você está na lista do beta do Academorix",
        title: "Você está na lista do beta",
        intro: "Sua inscrição no beta do app do Academorix chegou à equipe.",
        next: [
          "Enviamos por e-mail um convite para testar o app.",
          "Abra o convite no seu celular para instalar o app.",
        ],
      },
      waitlist: {
        subject: "Você está na lista de espera do Academorix",
        title: "Você está na lista de espera",
        intro: "Sua inscrição chegou à equipe do Academorix.",
        next: ["Enviamos um e-mail para este endereço quando sua vaga abrir."],
      },
    },
  },
  de: {
    eyebrow: "Anfrage erhalten",
    reference: "Referenz",
    reply:
      "Fragen in der Zwischenzeit? Antworten Sie auf diese E-Mail und nennen Sie die Referenz.",
    reason:
      "Sie erhalten diese E-Mail, weil diese Adresse in ein Formular auf academorix.com eingetragen wurde. Wenn Sie das nicht waren, können Sie diese E-Mail ignorieren.",
    kinds: {
      demo: {
        subject: "Wir haben Ihre Demo-Anfrage erhalten",
        title: "Danke für Ihre Demo-Anfrage",
        intro: "Ihre Anfrage ist beim Academorix-Team angekommen.",
        next: [
          "Jemand aus dem Team liest Ihre Anfrage.",
          "Wir schreiben Ihnen, um einen passenden Termin zu finden.",
          "Im Gespräch zeigen wir Academorix mit Blick auf Ihre Fragen.",
        ],
      },
      dpa: {
        subject: "Wir haben Ihre AVV-Anfrage erhalten",
        title: "Ihre AVV-Anfrage ist eingegangen",
        intro: "Ihre Anfrage zum Auftragsverarbeitungsvertrag ist beim Academorix-Team angekommen.",
        next: [
          "Wir bereiten den Vertrag für Ihre Organisation vor.",
          "Wir senden ihn an diese Adresse.",
          "Wir melden uns, falls wir etwas von Ihnen brauchen.",
        ],
      },
      beta: {
        subject: "Sie stehen auf der Academorix-Beta-Liste",
        title: "Sie stehen auf der Beta-Liste",
        intro: "Ihre Anmeldung zur mobilen Beta von Academorix ist beim Team angekommen.",
        next: [
          "Wir senden Ihnen eine Einladung zum Testen der App.",
          "Öffnen Sie die Einladung auf Ihrem Smartphone, um die App zu installieren.",
        ],
      },
      waitlist: {
        subject: "Sie stehen auf der Academorix-Warteliste",
        title: "Sie stehen auf der Warteliste",
        intro: "Ihre Anmeldung ist beim Academorix-Team angekommen.",
        next: ["Wir schreiben an diese Adresse, sobald Ihr Platz frei wird."],
      },
    },
  },
  tr: {
    eyebrow: "Talep alındı",
    reference: "Referans",
    reply: "Bu arada sorunuz mu var? Bu e-postayı yanıtlayın ve referansı belirtin.",
    reason:
      "Bu e-postayı, bu adres academorix.com'daki bir forma girildiği için alıyorsunuz. Bu siz değilseniz bu e-postayı yok sayabilirsiniz.",
    kinds: {
      demo: {
        subject: "Demo talebinizi aldık",
        title: "Demo talep ettiğiniz için teşekkürler",
        intro: "Talebiniz Academorix ekibine ulaştı.",
        next: [
          "Ekipten biri talebinizi okur.",
          "Size uygun bir zaman bulmak için e-posta göndeririz.",
          "Görüşmede Academorix'i kendi sorularınızı göz önünde bulundurarak gösteririz.",
        ],
      },
      dpa: {
        subject: "DPA talebinizi aldık",
        title: "DPA talebiniz alındı",
        intro: "Veri işleme sözleşmesi talebiniz Academorix ekibine ulaştı.",
        next: [
          "Sözleşmeyi kuruluşunuz için hazırlarız.",
          "Bu adrese e-postayla göndeririz.",
          "Sizden bir bilgi gerekirse iletişime geçeriz.",
        ],
      },
      beta: {
        subject: "Academorix beta listesindesiniz",
        title: "Beta listesindesiniz",
        intro: "Academorix mobil beta kaydınız ekibe ulaştı.",
        next: [
          "Uygulamayı test etmeniz için size bir davet göndeririz.",
          "Uygulamayı yüklemek için daveti telefonunuzda açın.",
        ],
      },
      waitlist: {
        subject: "Academorix bekleme listesindesiniz",
        title: "Bekleme listesindesiniz",
        intro: "Kaydınız Academorix ekibine ulaştı.",
        next: ["Sıranız geldiğinde bu adrese e-posta göndeririz."],
      },
    },
  },
});

export const subject = (p: LeadAcknowledgedEmailProps) => copy(p.locale).kinds[p.kind].subject;

export default function LeadAcknowledgedEmail(p: LeadAcknowledgedEmailProps) {
  const t = copy(p.locale);
  const k = t.kinds[p.kind];
  return (
    <Layout
      academy={null}
      preview={k.intro}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
    >
      <Title>{k.title}</Title>
      <Paragraph>{k.intro}</Paragraph>
      <Steps items={k.next} />
      <Facts locale={p.locale} rows={[[t.reference, p.reference]]} />
      <Paragraph muted>{t.reply}</Paragraph>
    </Layout>
  );
}

LeadAcknowledgedEmail.PreviewProps = {
  kind: "demo",
  reference: "a1b2c3d4",
} satisfies LeadAcknowledgedEmailProps;
