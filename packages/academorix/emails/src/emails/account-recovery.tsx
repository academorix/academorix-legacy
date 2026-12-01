import { Layout } from "../components/layout";
import { Cta, InlineLink, Note, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";
import { personName } from "../names";

/**
 * Security: a member's self-serve account recovery (ACA-2768, services/platform/identity
 * member-recovery.ts). One template, five stages:
 *
 *   requested    someone proved this mailbox and asked to remove the second step; nothing changes
 *                before `when`; "This wasn't me" cancels it and signs every device out
 *   completed    the wait is over: the factors were removed, every device signed out; sign in and set
 *                up a new second step before `when`; "This wasn't me" still closes the window
 *   cancelled    stopped by "This wasn't me": every device was signed out
 *   stopped      stopped because the member signed in with their second step
 *   unavailable  this path isn't for this account (an operator, an official, or no second step)
 *
 * Academorix-framed everywhere (a security mail). Names no academy, factor detail, code or address.
 */
export type AccountRecoveryStage =
  | "requested"
  | "completed"
  | "cancelled"
  | "stopped"
  | "unavailable";

export interface AccountRecoveryEmailProps {
  stage: AccountRecoveryStage;
  firstName?: string | null;
  /** Pre-formatted ("3 Oct 2026, 09:14 UTC"): requested, the wait's end; completed, set-up's end. */
  when?: string | null;
  /** "This wasn't me" (requested, completed). A credential: never logged. */
  notMeUrl?: string | null;
  /** The sign-in page (completed). */
  signInUrl?: string | null;
  locale?: EmailLocale;
}

interface Copy {
  eyebrow: string;
  greeting: (n: string | null | undefined) => string;
  subject: Record<AccountRecoveryStage, string>;
  requested: (when: string) => string;
  completed: (when: string) => string;
  cancelled: string;
  stopped: string;
  unavailable: string;
  notMe: string;
  notMeNote: string;
  signIn: string;
  reason: string;
}

const copy = bilingual<Copy>({
  en: {
    eyebrow: "Security",
    greeting: (n) => (n ? `Hi ${n},` : "Hi,"),
    subject: {
      requested: "Someone asked to recover your Academorix sign-in",
      completed: "Your second step was removed after recovery",
      cancelled: "Your account recovery was cancelled",
      stopped: "Your account recovery was stopped",
      unavailable: "Account recovery isn't available for this account",
    },
    requested: (when) =>
      `We received a request to recover the sign-in of your Academorix account because its passkeys, authenticator app and backup codes can't be used. Nothing changes before ${when}. Then your second step is removed and you set up a new one.`,
    completed: (when) =>
      `The waiting period is over. Your passkeys, authenticator app and backup codes were removed and every device was signed out. Sign in and set up a new second step before ${when}.`,
    cancelled:
      "The recovery was stopped and every device was signed out. If you didn't ask for it, change your email password and tell your academy.",
    stopped:
      "You signed in with your second step, so the recovery request was stopped. Nothing was removed.",
    unavailable:
      "Someone asked to recover this account's second step, but this way isn't available for it. Ops operators recover in Ops; officials ask their authority's admin; an account without a second step signs in with its email. Nothing changed.",
    notMe: "This wasn't me",
    notMeNote: "If you didn't ask for this, stop it now. Every device is signed out.",
    signIn: "Sign in",
    reason: "Security alerts are always sent so you know when your account is used.",
  },
  ar: {
    eyebrow: "الأمان",
    greeting: (n) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    subject: {
      requested: "طلب أحدهم استعادة تسجيل الدخول إلى حسابك في Academorix",
      completed: "أُزيلت خطوة التحقق الثانية بعد الاستعادة",
      cancelled: "أُلغيت استعادة حسابك",
      stopped: "توقّفت استعادة حسابك",
      unavailable: "استعادة الحساب غير متاحة لهذا الحساب",
    },
    requested: (when) =>
      `تلقّينا طلبًا لاستعادة تسجيل الدخول إلى حسابك في Academorix لأن مفاتيح المرور وتطبيق المصادقة والرموز الاحتياطية لا يمكن استخدامها. لن يتغيّر شيء قبل ${when}. بعدها تُزال خطوة التحقق الثانية وتُعِدّ خطوة جديدة.`,
    completed: (when) =>
      `انتهت مدة الانتظار. أُزيلت مفاتيح المرور وتطبيق المصادقة والرموز الاحتياطية، وسُجّل الخروج من كل الأجهزة. سجّل الدخول وأعِدّ خطوة تحقق ثانية جديدة قبل ${when}.`,
    cancelled:
      "أُوقفت الاستعادة وسُجّل الخروج من كل الأجهزة. إن لم تطلبها أنت، فغيّر كلمة مرور بريدك الإلكتروني وأبلغ أكاديميتك.",
    stopped: "سجّلت الدخول بخطوة التحقق الثانية، لذا توقّف طلب الاستعادة. لم يُزَل شيء.",
    unavailable:
      "طلب أحدهم استعادة خطوة التحقق الثانية لهذا الحساب، لكن هذه الطريقة غير متاحة له. يستعيد مشغّلو Ops الوصول من Ops، ويطلب المسؤولون ذلك من مشرف جهتهم، ويسجّل الحساب الذي لا خطوة ثانية له الدخول ببريده. لم يتغيّر شيء.",
    notMe: "لست أنا",
    notMeNote: "إن لم تطلب هذا، فأوقفه الآن. سيُسجَّل الخروج من كل الأجهزة.",
    signIn: "تسجيل الدخول",
    reason: "تُرسَل تنبيهات الأمان دائماً لتعرف متى يُستخدم حسابك.",
  },
  ru: {
    eyebrow: "Безопасность",
    greeting: (n) => (n ? `Привет, ${n}!` : "Привет!"),
    subject: {
      requested: "Кто-то запросил восстановление входа в Academorix",
      completed: "Второй шаг удалён после восстановления",
      cancelled: "Восстановление учётной записи отменено",
      stopped: "Восстановление учётной записи остановлено",
      unavailable: "Восстановление недоступно для этой учётной записи",
    },
    requested: (when) =>
      `Мы получили запрос на восстановление входа в вашу учётную запись Academorix: ключи доступа, приложение-аутентификатор и резервные коды недоступны. До ${when} ничего не изменится. Затем второй шаг будет удалён, и вы настроите новый.`,
    completed: (when) =>
      `Срок ожидания истёк. Ключи доступа, приложение-аутентификатор и резервные коды удалены, все устройства вышли из системы. Войдите и настройте новый второй шаг до ${when}.`,
    cancelled:
      "Восстановление остановлено, все устройства вышли из системы. Если это были не вы, смените пароль от почты и сообщите в академию.",
    stopped:
      "Вы вошли со вторым шагом, поэтому запрос на восстановление остановлен. Ничего не удалено.",
    unavailable:
      "Кто-то запросил восстановление второго шага для этой учётной записи, но этот способ для неё недоступен. Операторы Ops восстанавливают доступ в Ops, должностные лица — через администратора своего ведомства, а учётная запись без второго шага входит по почте. Ничего не изменилось.",
    notMe: "Это был не я",
    notMeNote: "Если вы этого не запрашивали, остановите сейчас. Все устройства выйдут из системы.",
    signIn: "Войти",
    reason:
      "Оповещения о безопасности всегда отправляются, чтобы вы знали, когда используется ваша учётная запись.",
  },
  hi: {
    eyebrow: "सुरक्षा",
    greeting: (n) => (n ? `नमस्ते ${n},` : "नमस्ते,"),
    subject: {
      requested: "किसी ने आपके Academorix साइन-इन को रिकवर करने का अनुरोध किया है",
      completed: "रिकवरी के बाद आपका दूसरा चरण हटा दिया गया",
      cancelled: "आपके खाते की रिकवरी रद्द कर दी गई",
      stopped: "आपके खाते की रिकवरी रोक दी गई",
      unavailable: "इस खाते के लिए रिकवरी उपलब्ध नहीं है",
    },
    requested: (when) =>
      `हमें आपके Academorix खाते का साइन-इन रिकवर करने का अनुरोध मिला है, क्योंकि उसकी पासकी, ऑथेंटिकेटर ऐप और बैकअप कोड इस्तेमाल नहीं किए जा सकते। ${when} से पहले कुछ नहीं बदलेगा। उसके बाद आपका दूसरा चरण हटा दिया जाएगा और आप नया सेट करेंगे।`,
    completed: (when) =>
      `प्रतीक्षा अवधि खत्म हो गई। आपकी पासकी, ऑथेंटिकेटर ऐप और बैकअप कोड हटा दिए गए और हर डिवाइस से साइन आउट कर दिया गया। ${when} से पहले साइन इन करें और नया दूसरा चरण सेट करें।`,
    cancelled:
      "रिकवरी रोक दी गई और हर डिवाइस से साइन आउट कर दिया गया। अगर आपने यह नहीं माँगा था, तो अपने ईमेल का पासवर्ड बदलें और अपनी अकादमी को बताएँ।",
    stopped:
      "आपने अपने दूसरे चरण से साइन इन किया, इसलिए रिकवरी अनुरोध रोक दिया गया। कुछ भी नहीं हटाया गया।",
    unavailable:
      "किसी ने इस खाते का दूसरा चरण रिकवर करने का अनुरोध किया, लेकिन यह तरीका इसके लिए उपलब्ध नहीं है। Ops ऑपरेटर Ops में रिकवर करते हैं, अधिकारी अपने प्राधिकरण के एडमिन से पूछते हैं, और बिना दूसरे चरण वाला खाता अपने ईमेल से साइन इन करता है। कुछ नहीं बदला।",
    notMe: "यह मैं नहीं था",
    notMeNote: "अगर आपने यह नहीं माँगा था, तो इसे अभी रोकें। हर डिवाइस से साइन आउट हो जाएगा।",
    signIn: "साइन इन करें",
    reason: "सुरक्षा अलर्ट हमेशा भेजे जाते हैं ताकि आपको पता रहे कि आपका खाता कब इस्तेमाल हुआ।",
  },
  ur: {
    eyebrow: "سیکیورٹی",
    greeting: (n) => (n ? `السلام علیکم ${n}،` : "السلام علیکم،"),
    subject: {
      requested: "کسی نے آپ کے Academorix سائن اِن کی بحالی کی درخواست کی ہے",
      completed: "بحالی کے بعد آپ کا دوسرا مرحلہ ہٹا دیا گیا",
      cancelled: "آپ کے اکاؤنٹ کی بحالی منسوخ کر دی گئی",
      stopped: "آپ کے اکاؤنٹ کی بحالی روک دی گئی",
      unavailable: "اس اکاؤنٹ کے لیے بحالی دستیاب نہیں",
    },
    requested: (when) =>
      `ہمیں آپ کے Academorix اکاؤنٹ کا سائن اِن بحال کرنے کی درخواست ملی ہے کیونکہ اس کی پاس کیز، آتھنٹیکیٹر ایپ اور بیک اپ کوڈ استعمال نہیں ہو سکتے۔ ${when} سے پہلے کچھ نہیں بدلے گا۔ اس کے بعد آپ کا دوسرا مرحلہ ہٹا دیا جائے گا اور آپ نیا ترتیب دیں گے۔`,
    completed: (when) =>
      `انتظار کی مدت ختم ہو گئی۔ آپ کی پاس کیز، آتھنٹیکیٹر ایپ اور بیک اپ کوڈ ہٹا دیے گئے اور ہر ڈیوائس سے سائن آؤٹ کر دیا گیا۔ ${when} سے پہلے سائن اِن کریں اور نیا دوسرا مرحلہ ترتیب دیں۔`,
    cancelled:
      "بحالی روک دی گئی اور ہر ڈیوائس سے سائن آؤٹ کر دیا گیا۔ اگر یہ درخواست آپ نے نہیں کی تھی تو اپنی ای میل کا پاس ورڈ بدلیں اور اپنی اکیڈمی کو بتائیں۔",
    stopped:
      "آپ نے اپنے دوسرے مرحلے سے سائن اِن کیا، اس لیے بحالی کی درخواست روک دی گئی۔ کچھ نہیں ہٹایا گیا۔",
    unavailable:
      "کسی نے اس اکاؤنٹ کے دوسرے مرحلے کی بحالی کی درخواست کی، لیکن یہ طریقہ اس کے لیے دستیاب نہیں۔ Ops آپریٹر Ops میں بحالی کرتے ہیں، عہدیدار اپنے ادارے کے ایڈمن سے کہتے ہیں، اور دوسرے مرحلے کے بغیر اکاؤنٹ اپنی ای میل سے سائن اِن کرتا ہے۔ کچھ نہیں بدلا۔",
    notMe: "یہ میں نہیں تھا",
    notMeNote: "اگر یہ درخواست آپ نے نہیں کی تو اسے ابھی روکیں۔ ہر ڈیوائس سے سائن آؤٹ ہو جائے گا۔",
    signIn: "سائن اِن کریں",
    reason:
      "سیکیورٹی الرٹس ہمیشہ بھیجے جاتے ہیں تاکہ آپ کو معلوم رہے کہ آپ کا اکاؤنٹ کب استعمال ہوا۔",
  },
  bn: {
    eyebrow: "নিরাপত্তা",
    greeting: (n) => (n ? `নমস্কার ${n},` : "নমস্কার,"),
    subject: {
      requested: "কেউ আপনার Academorix সাইন-ইন পুনরুদ্ধারের অনুরোধ করেছে",
      completed: "পুনরুদ্ধারের পর আপনার দ্বিতীয় ধাপ সরানো হয়েছে",
      cancelled: "আপনার অ্যাকাউন্ট পুনরুদ্ধার বাতিল করা হয়েছে",
      stopped: "আপনার অ্যাকাউন্ট পুনরুদ্ধার থামানো হয়েছে",
      unavailable: "এই অ্যাকাউন্টের জন্য পুনরুদ্ধার উপলব্ধ নয়",
    },
    requested: (when) =>
      `আপনার Academorix অ্যাকাউন্টের সাইন-ইন পুনরুদ্ধারের একটি অনুরোধ পেয়েছি, কারণ এর পাসকি, অথেনটিকেটর অ্যাপ ও ব্যাকআপ কোড ব্যবহার করা যাচ্ছে না। ${when}-এর আগে কিছুই বদলাবে না। তারপর আপনার দ্বিতীয় ধাপ সরানো হবে এবং আপনি নতুন একটি সেট করবেন।`,
    completed: (when) =>
      `অপেক্ষার সময় শেষ। আপনার পাসকি, অথেনটিকেটর অ্যাপ ও ব্যাকআপ কোড সরানো হয়েছে এবং সব ডিভাইস থেকে সাইন আউট করা হয়েছে। ${when}-এর আগে সাইন ইন করে নতুন দ্বিতীয় ধাপ সেট করুন।`,
    cancelled:
      "পুনরুদ্ধার থামানো হয়েছে এবং সব ডিভাইস থেকে সাইন আউট করা হয়েছে। অনুরোধটি আপনি না করে থাকলে আপনার ইমেলের পাসওয়ার্ড বদলান এবং আপনার একাডেমিকে জানান।",
    stopped: "আপনি দ্বিতীয় ধাপ দিয়ে সাইন ইন করেছেন, তাই পুনরুদ্ধারের অনুরোধ থামানো হয়েছে। কিছুই সরানো হয়নি।",
    unavailable:
      "কেউ এই অ্যাকাউন্টের দ্বিতীয় ধাপ পুনরুদ্ধারের অনুরোধ করেছে, কিন্তু এই উপায়টি এর জন্য উপলব্ধ নয়। Ops অপারেটররা Ops-এ পুনরুদ্ধার করেন, কর্মকর্তারা তাঁদের কর্তৃপক্ষের অ্যাডমিনকে বলেন, আর দ্বিতীয় ধাপ ছাড়া অ্যাকাউন্ট তার ইমেল দিয়ে সাইন ইন করে। কিছুই বদলায়নি।",
    notMe: "এটা আমি নই",
    notMeNote: "অনুরোধটি আপনি না করে থাকলে এখনই থামান। সব ডিভাইস থেকে সাইন আউট হয়ে যাবে।",
    signIn: "সাইন ইন করুন",
    reason: "নিরাপত্তা সতর্কতা সবসময় পাঠানো হয়, যাতে আপনি জানেন কখন আপনার অ্যাকাউন্ট ব্যবহার হয়েছে।",
  },
  ml: {
    eyebrow: "സുരക്ഷ",
    greeting: (n) => (n ? `നമസ്കാരം ${n},` : "നമസ്കാരം,"),
    subject: {
      requested: "നിങ്ങളുടെ Academorix സൈൻ-ഇൻ വീണ്ടെടുക്കാൻ ആരോ അഭ്യർത്ഥിച്ചു",
      completed: "വീണ്ടെടുക്കലിന് ശേഷം നിങ്ങളുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്തു",
      cancelled: "നിങ്ങളുടെ അക്കൗണ്ട് വീണ്ടെടുക്കൽ റദ്ദാക്കി",
      stopped: "നിങ്ങളുടെ അക്കൗണ്ട് വീണ്ടെടുക്കൽ നിർത്തി",
      unavailable: "ഈ അക്കൗണ്ടിന് വീണ്ടെടുക്കൽ ലഭ്യമല്ല",
    },
    requested: (when) =>
      `നിങ്ങളുടെ Academorix അക്കൗണ്ടിന്റെ പാസ്‌കീകൾ, ഓതന്റിക്കേറ്റർ ആപ്പ്, ബാക്കപ്പ് കോഡുകൾ ഉപയോഗിക്കാൻ കഴിയാത്തതിനാൽ അതിന്റെ സൈൻ-ഇൻ വീണ്ടെടുക്കാൻ ഒരു അഭ്യർത്ഥന ലഭിച്ചു. ${when}-ന് മുമ്പ് ഒന്നും മാറില്ല. അതിനുശേഷം നിങ്ങളുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്യും, നിങ്ങൾ പുതിയൊന്ന് സജ്ജമാക്കും.`,
    completed: (when) =>
      `കാത്തിരിപ്പ് സമയം കഴിഞ്ഞു. നിങ്ങളുടെ പാസ്‌കീകൾ, ഓതന്റിക്കേറ്റർ ആപ്പ്, ബാക്കപ്പ് കോഡുകൾ നീക്കം ചെയ്തു, എല്ലാ ഉപകരണങ്ങളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്തു. ${when}-ന് മുമ്പ് സൈൻ ഇൻ ചെയ്ത് പുതിയ രണ്ടാം ഘട്ടം സജ്ജമാക്കുക.`,
    cancelled:
      "വീണ്ടെടുക്കൽ നിർത്തി, എല്ലാ ഉപകരണങ്ങളിൽ നിന്നും സൈൻ ഔട്ട് ചെയ്തു. ഇത് നിങ്ങൾ ആവശ്യപ്പെട്ടതല്ലെങ്കിൽ, നിങ്ങളുടെ ഇമെയിൽ പാസ്‌വേഡ് മാറ്റി അക്കാദമിയെ അറിയിക്കുക.",
    stopped:
      "നിങ്ങൾ രണ്ടാം ഘട്ടം ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്തതിനാൽ വീണ്ടെടുക്കൽ അഭ്യർത്ഥന നിർത്തി. ഒന്നും നീക്കം ചെയ്തിട്ടില്ല.",
    unavailable:
      "ഈ അക്കൗണ്ടിന്റെ രണ്ടാം ഘട്ടം വീണ്ടെടുക്കാൻ ആരോ അഭ്യർത്ഥിച്ചു, പക്ഷേ ഈ വഴി ഇതിന് ലഭ്യമല്ല. Ops ഓപ്പറേറ്റർമാർ Ops-ൽ വീണ്ടെടുക്കുന്നു, ഉദ്യോഗസ്ഥർ അവരുടെ അതോറിറ്റിയുടെ അഡ്മിനോട് ചോദിക്കുന്നു, രണ്ടാം ഘട്ടമില്ലാത്ത അക്കൗണ്ട് ഇമെയിൽ ഉപയോഗിച്ച് സൈൻ ഇൻ ചെയ്യുന്നു. ഒന്നും മാറിയിട്ടില്ല.",
    notMe: "ഇത് ഞാനല്ല",
    notMeNote: "ഇത് നിങ്ങൾ ആവശ്യപ്പെട്ടതല്ലെങ്കിൽ, ഇപ്പോൾ തന്നെ നിർത്തുക. എല്ലാ ഉപകരണങ്ങളിൽ നിന്നും സൈൻ ഔട്ട് ആകും.",
    signIn: "സൈൻ ഇൻ ചെയ്യുക",
    reason: "നിങ്ങളുടെ അക്കൗണ്ട് എപ്പോൾ ഉപയോഗിക്കുന്നുവെന്ന് അറിയാൻ സുരക്ഷാ അലേർട്ടുകൾ എപ്പോഴും അയയ്ക്കും.",
  },
  fil: {
    eyebrow: "Seguridad",
    greeting: (n) => (n ? `Kumusta, ${n}!` : "Kumusta!"),
    subject: {
      requested: "May humiling na mabawi ang pag-sign in mo sa Academorix",
      completed: "Inalis ang iyong ikalawang hakbang pagkatapos ng pagbawi",
      cancelled: "Kinansela ang pagbawi ng iyong account",
      stopped: "Itinigil ang pagbawi ng iyong account",
      unavailable: "Hindi available ang pagbawi para sa account na ito",
    },
    requested: (when) =>
      `May natanggap kaming kahilingan na mabawi ang pag-sign in sa iyong Academorix account dahil hindi magamit ang mga passkey, authenticator app at backup code nito. Walang magbabago bago ang ${when}. Pagkatapos, aalisin ang iyong ikalawang hakbang at magse-set up ka ng bago.`,
    completed: (when) =>
      `Tapos na ang panahon ng paghihintay. Inalis ang iyong mga passkey, authenticator app at backup code, at na-sign out ang lahat ng device. Mag-sign in at mag-set up ng bagong ikalawang hakbang bago ang ${when}.`,
    cancelled:
      "Itinigil ang pagbawi at na-sign out ang lahat ng device. Kung hindi ikaw ang humiling, palitan ang password ng iyong email at sabihan ang iyong akademya.",
    stopped:
      "Nag-sign in ka gamit ang iyong ikalawang hakbang, kaya itinigil ang kahilingan sa pagbawi. Walang inalis.",
    unavailable:
      "May humiling na mabawi ang ikalawang hakbang ng account na ito, pero hindi available ang paraang ito para rito. Sa Ops nagbabawi ang mga Ops operator, sa admin ng kanilang awtoridad humihingi ang mga opisyal, at ang account na walang ikalawang hakbang ay nagsa-sign in gamit ang email nito. Walang nagbago.",
    notMe: "Hindi ako ito",
    notMeNote:
      "Kung hindi ikaw ang humiling, itigil ito ngayon. Masa-sign out ang lahat ng device.",
    signIn: "Mag-sign in",
    reason:
      "Laging ipinapadala ang mga security alert para malaman mo kapag ginamit ang iyong account.",
  },
  fa: {
    eyebrow: "امنیت",
    greeting: (n) => (n ? `سلام ${n}،` : "سلام،"),
    subject: {
      requested: "کسی درخواست بازیابی ورود به Academorix شما را داده است",
      completed: "مرحله دوم شما پس از بازیابی حذف شد",
      cancelled: "بازیابی حساب شما لغو شد",
      stopped: "بازیابی حساب شما متوقف شد",
      unavailable: "بازیابی برای این حساب در دسترس نیست",
    },
    requested: (when) =>
      `درخواستی برای بازیابی ورود به حساب Academorix شما دریافت کردیم، چون کلیدهای عبور، برنامه احراز هویت و کدهای پشتیبان آن قابل استفاده نیستند. پیش از ${when} چیزی تغییر نمی‌کند. سپس مرحله دوم شما حذف می‌شود و مرحله‌ای تازه تنظیم می‌کنید.`,
    completed: (when) =>
      `مدت انتظار تمام شد. کلیدهای عبور، برنامه احراز هویت و کدهای پشتیبان شما حذف شدند و از همه دستگاه‌ها خارج شدید. پیش از ${when} وارد شوید و مرحله دوم تازه‌ای تنظیم کنید.`,
    cancelled:
      "بازیابی متوقف شد و از همه دستگاه‌ها خارج شدید. اگر این درخواست از شما نبود، گذرواژه ایمیل خود را تغییر دهید و به آکادمی خود خبر دهید.",
    stopped: "با مرحله دوم خود وارد شدید، پس درخواست بازیابی متوقف شد. چیزی حذف نشد.",
    unavailable:
      "کسی درخواست بازیابی مرحله دوم این حساب را داد، اما این راه برای آن در دسترس نیست. اپراتورهای Ops در Ops بازیابی می‌کنند، مقام‌ها از مدیر نهاد خود می‌خواهند، و حسابی که مرحله دوم ندارد با ایمیل خود وارد می‌شود. چیزی تغییر نکرد.",
    notMe: "این من نبودم",
    notMeNote: "اگر این درخواست از شما نبود، همین حالا متوقفش کنید. از همه دستگاه‌ها خارج می‌شوید.",
    signIn: "ورود",
    reason: "هشدارهای امنیتی همیشه ارسال می‌شوند تا بدانید چه زمانی از حسابتان استفاده شده است.",
  },
  "zh-Hans": {
    eyebrow: "安全",
    greeting: (n) => (n ? `${n}，你好：` : "你好："),
    subject: {
      requested: "有人请求恢复你的 Academorix 登录",
      completed: "恢复完成后，你的第二步验证已被移除",
      cancelled: "你的账户恢复已取消",
      stopped: "你的账户恢复已停止",
      unavailable: "此账户无法使用账户恢复",
    },
    requested: (when) =>
      `我们收到一个恢复你的 Academorix 账户登录的请求，原因是其通行密钥、身份验证器应用和备用码都无法使用。${when}之前不会有任何变化。之后你的第二步验证将被移除，由你设置新的。`,
    completed: (when) =>
      `等待期已结束。你的通行密钥、身份验证器应用和备用码已被移除，所有设备均已退出登录。请在${when}之前登录并设置新的第二步验证。`,
    cancelled:
      "恢复已停止，所有设备均已退出登录。如果请求不是你发起的，请更改邮箱密码并告知你的学院。",
    stopped: "你已使用第二步验证登录，因此恢复请求已停止。没有移除任何内容。",
    unavailable:
      "有人请求恢复此账户的第二步验证，但此方式不适用于该账户。Ops 操作员在 Ops 中恢复，官员向其机构管理员申请，没有第二步验证的账户直接用邮箱登录。没有任何变化。",
    notMe: "不是我本人",
    notMeNote: "如果不是你发起的，请立即停止。所有设备都将退出登录。",
    signIn: "登录",
    reason: "安全提醒始终会发送，让你知道账户何时被使用。",
  },
  fr: {
    eyebrow: "Sécurité",
    greeting: (n) => (n ? `Bonjour ${n},` : "Bonjour,"),
    subject: {
      requested: "Quelqu’un a demandé à récupérer votre connexion Academorix",
      completed: "Votre deuxième étape a été supprimée après la récupération",
      cancelled: "La récupération de votre compte a été annulée",
      stopped: "La récupération de votre compte a été arrêtée",
      unavailable: "La récupération n’est pas disponible pour ce compte",
    },
    requested: (when) =>
      `Nous avons reçu une demande de récupération de la connexion à votre compte Academorix : ses clés d’accès, son application d’authentification et ses codes de secours ne peuvent pas être utilisés. Rien ne change avant ${when}. Ensuite, votre deuxième étape est supprimée et vous en configurez une nouvelle.`,
    completed: (when) =>
      `Le délai d’attente est terminé. Vos clés d’accès, votre application d’authentification et vos codes de secours ont été supprimés, et tous les appareils ont été déconnectés. Connectez-vous et configurez une nouvelle deuxième étape avant ${when}.`,
    cancelled:
      "La récupération a été arrêtée et tous les appareils ont été déconnectés. Si ce n’était pas vous, changez le mot de passe de votre messagerie et prévenez votre académie.",
    stopped:
      "Vous vous êtes connecté avec votre deuxième étape : la demande de récupération a donc été arrêtée. Rien n’a été supprimé.",
    unavailable:
      "Quelqu’un a demandé à récupérer la deuxième étape de ce compte, mais cette voie n’est pas disponible pour lui. Les opérateurs Ops récupèrent leur accès dans Ops, les agents officiels s’adressent à l’administrateur de leur autorité, et un compte sans deuxième étape se connecte avec son e-mail. Rien n’a changé.",
    notMe: "Ce n’était pas moi",
    notMeNote:
      "Si vous n’avez pas fait cette demande, arrêtez-la maintenant. Tous les appareils seront déconnectés.",
    signIn: "Se connecter",
    reason:
      "Les alertes de sécurité sont toujours envoyées pour que vous sachiez quand votre compte est utilisé.",
  },
  es: {
    eyebrow: "Seguridad",
    greeting: (n) => (n ? `Hola, ${n}:` : "Hola:"),
    subject: {
      requested: "Alguien pidió recuperar tu acceso a Academorix",
      completed: "Se quitó tu segundo paso tras la recuperación",
      cancelled: "Se canceló la recuperación de tu cuenta",
      stopped: "Se detuvo la recuperación de tu cuenta",
      unavailable: "La recuperación no está disponible para esta cuenta",
    },
    requested: (when) =>
      `Recibimos una solicitud para recuperar el acceso a tu cuenta de Academorix porque no se pueden usar sus llaves de acceso, su aplicación de autenticación ni sus códigos de respaldo. Nada cambia antes de ${when}. Después se quita tu segundo paso y configuras uno nuevo.`,
    completed: (when) =>
      `Terminó el periodo de espera. Se quitaron tus llaves de acceso, tu aplicación de autenticación y tus códigos de respaldo, y se cerró la sesión en todos los dispositivos. Inicia sesión y configura un nuevo segundo paso antes de ${when}.`,
    cancelled:
      "Se detuvo la recuperación y se cerró la sesión en todos los dispositivos. Si no fuiste tú, cambia la contraseña de tu correo y avisa a tu academia.",
    stopped:
      "Iniciaste sesión con tu segundo paso, así que se detuvo la solicitud de recuperación. No se quitó nada.",
    unavailable:
      "Alguien pidió recuperar el segundo paso de esta cuenta, pero esta vía no está disponible para ella. Los operadores de Ops recuperan el acceso en Ops, los funcionarios se lo piden al administrador de su autoridad y una cuenta sin segundo paso inicia sesión con su correo. No cambió nada.",
    notMe: "No fui yo",
    notMeNote: "Si no lo pediste, detenlo ahora. Se cerrará la sesión en todos los dispositivos.",
    signIn: "Iniciar sesión",
    reason: "Las alertas de seguridad se envían siempre para que sepas cuándo se usa tu cuenta.",
  },
  "pt-BR": {
    eyebrow: "Segurança",
    greeting: (n) => (n ? `Olá, ${n},` : "Olá,"),
    subject: {
      requested: "Alguém pediu para recuperar seu acesso ao Academorix",
      completed: "Sua segunda etapa foi removida após a recuperação",
      cancelled: "A recuperação da sua conta foi cancelada",
      stopped: "A recuperação da sua conta foi interrompida",
      unavailable: "A recuperação não está disponível para esta conta",
    },
    requested: (when) =>
      `Recebemos um pedido para recuperar o acesso à sua conta Academorix porque as chaves de acesso, o app autenticador e os códigos de backup dela não podem ser usados. Nada muda antes de ${when}. Depois, sua segunda etapa é removida e você configura uma nova.`,
    completed: (when) =>
      `O período de espera terminou. Suas chaves de acesso, seu app autenticador e seus códigos de backup foram removidos, e todos os dispositivos foram desconectados. Entre e configure uma nova segunda etapa antes de ${when}.`,
    cancelled:
      "A recuperação foi interrompida e todos os dispositivos foram desconectados. Se não foi você, troque a senha do seu e-mail e avise sua academia.",
    stopped:
      "Você entrou com sua segunda etapa, então o pedido de recuperação foi interrompido. Nada foi removido.",
    unavailable:
      "Alguém pediu para recuperar a segunda etapa desta conta, mas este caminho não está disponível para ela. Operadores do Ops recuperam o acesso no Ops, autoridades pedem ao administrador do seu órgão e uma conta sem segunda etapa entra com o e-mail. Nada mudou.",
    notMe: "Não fui eu",
    notMeNote: "Se não foi você, interrompa agora. Todos os dispositivos serão desconectados.",
    signIn: "Entrar",
    reason: "Alertas de segurança são sempre enviados para você saber quando sua conta é usada.",
  },
  de: {
    eyebrow: "Sicherheit",
    greeting: (n) => (n ? `Hallo ${n},` : "Hallo,"),
    subject: {
      requested: "Jemand möchte Ihre Academorix-Anmeldung wiederherstellen",
      completed: "Ihr zweiter Schritt wurde nach der Wiederherstellung entfernt",
      cancelled: "Die Wiederherstellung Ihres Kontos wurde abgebrochen",
      stopped: "Die Wiederherstellung Ihres Kontos wurde gestoppt",
      unavailable: "Für dieses Konto ist keine Wiederherstellung möglich",
    },
    requested: (when) =>
      `Wir haben eine Anfrage erhalten, die Anmeldung bei Ihrem Academorix-Konto wiederherzustellen, weil seine Passkeys, die Authenticator-App und die Backup-Codes nicht nutzbar sind. Vor ${when} ändert sich nichts. Danach wird Ihr zweiter Schritt entfernt und Sie richten einen neuen ein.`,
    completed: (when) =>
      `Die Wartezeit ist vorbei. Ihre Passkeys, Ihre Authenticator-App und Ihre Backup-Codes wurden entfernt, und alle Geräte wurden abgemeldet. Melden Sie sich vor ${when} an und richten Sie einen neuen zweiten Schritt ein.`,
    cancelled:
      "Die Wiederherstellung wurde gestoppt und alle Geräte wurden abgemeldet. Wenn Sie das nicht waren, ändern Sie das Passwort Ihres E-Mail-Kontos und informieren Sie Ihre Akademie.",
    stopped:
      "Sie haben sich mit Ihrem zweiten Schritt angemeldet, daher wurde die Wiederherstellungsanfrage gestoppt. Nichts wurde entfernt.",
    unavailable:
      "Jemand wollte den zweiten Schritt dieses Kontos wiederherstellen, aber dieser Weg steht dafür nicht zur Verfügung. Ops-Operatoren stellen den Zugang in Ops wieder her, Amtsträger wenden sich an den Admin ihrer Behörde, und ein Konto ohne zweiten Schritt meldet sich mit seiner E-Mail an. Nichts hat sich geändert.",
    notMe: "Das war ich nicht",
    notMeNote:
      "Wenn Sie das nicht angefragt haben, stoppen Sie es jetzt. Alle Geräte werden abgemeldet.",
    signIn: "Anmelden",
    reason:
      "Sicherheitshinweise werden immer gesendet, damit Sie wissen, wann Ihr Konto verwendet wird.",
  },
  tr: {
    eyebrow: "Güvenlik",
    greeting: (n) => (n ? `Merhaba ${n},` : "Merhaba,"),
    subject: {
      requested: "Biri Academorix girişinizi kurtarmak istedi",
      completed: "Kurtarmanın ardından ikinci adımınız kaldırıldı",
      cancelled: "Hesap kurtarma işleminiz iptal edildi",
      stopped: "Hesap kurtarma işleminiz durduruldu",
      unavailable: "Bu hesap için kurtarma kullanılamıyor",
    },
    requested: (when) =>
      `Academorix hesabınızın geçiş anahtarları, kimlik doğrulama uygulaması ve yedek kodları kullanılamadığı için girişini kurtarma isteği aldık. ${when} öncesinde hiçbir şey değişmez. Ardından ikinci adımınız kaldırılır ve yeni bir tane ayarlarsınız.`,
    completed: (when) =>
      `Bekleme süresi doldu. Geçiş anahtarlarınız, kimlik doğrulama uygulamanız ve yedek kodlarınız kaldırıldı; tüm cihazlarda oturum kapatıldı. ${when} öncesinde giriş yapın ve yeni bir ikinci adım ayarlayın.`,
    cancelled:
      "Kurtarma durduruldu ve tüm cihazlarda oturum kapatıldı. Bu siz değilseniz e-posta parolanızı değiştirin ve akademinize haber verin.",
    stopped:
      "İkinci adımınızla giriş yaptığınız için kurtarma isteği durduruldu. Hiçbir şey kaldırılmadı.",
    unavailable:
      "Biri bu hesabın ikinci adımını kurtarmak istedi, ancak bu yol bu hesap için kullanılamıyor. Ops operatörleri Ops üzerinden kurtarır, yetkililer kurumlarının yöneticisine başvurur, ikinci adımı olmayan bir hesap ise e-postasıyla giriş yapar. Hiçbir şey değişmedi.",
    notMe: "Bu ben değildim",
    notMeNote: "Bu isteği siz yapmadıysanız şimdi durdurun. Tüm cihazlarda oturum kapatılır.",
    signIn: "Giriş yap",
    reason:
      "Hesabınızın ne zaman kullanıldığını bilmeniz için güvenlik uyarıları her zaman gönderilir.",
  },
});

export const subject = (p: AccountRecoveryEmailProps) => copy(p.locale).subject[p.stage];

function bodyOf(t: Copy, p: AccountRecoveryEmailProps): string {
  const when = p.when ?? "";
  switch (p.stage) {
    case "requested":
      return t.requested(when);
    case "completed":
      return t.completed(when);
    case "cancelled":
      return t.cancelled;
    case "stopped":
      return t.stopped;
    case "unavailable":
      return t.unavailable;
  }
}

export default function AccountRecoveryEmail(p: AccountRecoveryEmailProps) {
  const t = copy(p.locale);
  const subjectLine = t.subject[p.stage];
  return (
    <Layout
      academy={null}
      preview={subjectLine}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "warning" }}
    >
      <Title>{subjectLine}</Title>
      <Paragraph>{t.greeting(personName(p.firstName))}</Paragraph>
      <Paragraph>{bodyOf(t, p)}</Paragraph>
      {p.stage === "requested" && p.notMeUrl ? (
        <>
          <Cta href={p.notMeUrl}>{t.notMe}</Cta>
          <Note>{t.notMeNote}</Note>
        </>
      ) : null}
      {p.stage === "completed" ? (
        <>
          {p.signInUrl ? <Cta href={p.signInUrl}>{t.signIn}</Cta> : null}
          {p.notMeUrl ? (
            <Note>
              {t.notMeNote} <InlineLink href={p.notMeUrl}>{t.notMe}</InlineLink>
            </Note>
          ) : null}
        </>
      ) : null}
    </Layout>
  );
}

AccountRecoveryEmail.PreviewProps = {
  stage: "requested",
  firstName: "Reem",
  when: "3 Oct 2026, 09:14 UTC",
  notMeUrl: "https://auth.academorix.com/recover/cancel#t=preview",
  signInUrl: "https://auth.academorix.com/sign-in",
} satisfies AccountRecoveryEmailProps;
