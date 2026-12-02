import { channelLocale, type ChannelLocale } from "@academorix/domain";

/*
 * The words of the approval controls (ACA-2724) in the fifteen channel languages
 * (`CHANNEL_LOCALES`, ai-channel-forms.ts). The three labels fit every channel's tightest limit
 * (a WhatsApp reply button, 20 characters). The answers to a press are fixed: an expired, used or
 * unknown id always gets `expired`, whatever the reason, and typed text always gets `typed`.
 * None carries a name, an amount or anything from the preview. Pure.
 */

export interface ApprovalWords {
  approve: string;
  change: string;
  cancel: string;
  /** Under the preview, before the controls. */
  ask: string;
  /** The Apple list picker's bubble title and its reply title. */
  pickerTitle: string;
  picked: string;
  /** The preview's amount line. */
  amount: (formatted: string) => string;
  /** The email's line above its three links. */
  emailIntro: string;
  /** The fixed answer to any refused id (expired, used, unknown, another person's). */
  expired: string;
  /** The fixed answer to typed text while a preview waits. */
  typed: string;
  approved: string;
  change_ask: string;
  cancelled: string;
  /** Sent instead of the controls when the preview can't go to a chat app. */
  inApp: string;
}

export const APPROVAL_WORDS: Readonly<Record<ChannelLocale, ApprovalWords>> = {
  en: {
    approve: "Approve",
    change: "Change",
    cancel: "Cancel",
    ask: "Nothing changes until you press Approve.",
    pickerTitle: "Approve this change?",
    picked: "Your answer",
    amount: (a) => `Amount: ${a}`,
    emailIntro:
      "Nothing changes until you approve. Each link opens Academorix, where you sign in first.",
    expired:
      "This button has expired or was already used. Nothing has changed. Ask again for a new preview.",
    typed:
      "Typing doesn't approve anything. Use the Approve, Change or Cancel button under the preview.",
    approved: "Approved. Making the change now.",
    change_ask: "What would you like to change? Write it here and I'll prepare a new preview.",
    cancelled: "Cancelled. Nothing has changed.",
    inApp: "Approve this change in the Academorix app. Nothing changes until you do.",
  },
  ar: {
    approve: "موافقة",
    change: "تعديل",
    cancel: "إلغاء",
    ask: "لن يتغير شيء حتى تضغط على موافقة.",
    pickerTitle: "هل توافق على هذا التغيير؟",
    picked: "إجابتك",
    amount: (a) => `المبلغ: ${a}`,
    emailIntro: "لن يتغير شيء حتى توافق. كل رابط يفتح أكاديموريكس، حيث تسجّل الدخول أولاً.",
    expired: "انتهت صلاحية هذا الزر أو استُخدم من قبل. لم يتغير شيء. اطلب معاينة جديدة.",
    typed: "الكتابة لا تعني الموافقة على أي شيء. استخدم زر موافقة أو تعديل أو إلغاء أسفل المعاينة.",
    approved: "تمت الموافقة. جارٍ تنفيذ التغيير الآن.",
    change_ask: "ما الذي تريد تعديله؟ اكتبه هنا وسأجهّز معاينة جديدة.",
    cancelled: "تم الإلغاء. لم يتغير شيء.",
    inApp: "وافق على هذا التغيير في تطبيق أكاديموريكس. لن يتغير شيء حتى تفعل.",
  },
  hi: {
    approve: "मंज़ूर करें",
    change: "बदलें",
    cancel: "रद्द करें",
    ask: "जब तक आप मंज़ूर करें नहीं दबाते, कुछ नहीं बदलेगा।",
    pickerTitle: "क्या यह बदलाव मंज़ूर है?",
    picked: "आपका जवाब",
    amount: (a) => `राशि: ${a}`,
    emailIntro: "आपकी मंज़ूरी तक कुछ नहीं बदलेगा। हर लिंक Academorix खोलता है, जहाँ आप पहले साइन इन करते हैं।",
    expired:
      "यह बटन समाप्त हो गया है या पहले ही इस्तेमाल हो चुका है। कुछ नहीं बदला। नए पूर्वावलोकन के लिए फिर से पूछें।",
    typed: "लिखने से कुछ मंज़ूर नहीं होता। पूर्वावलोकन के नीचे मंज़ूर करें, बदलें या रद्द करें बटन इस्तेमाल करें।",
    approved: "मंज़ूर हो गया। बदलाव अभी किया जा रहा है।",
    change_ask: "आप क्या बदलना चाहेंगे? यहाँ लिखें, मैं नया पूर्वावलोकन तैयार करूँगा।",
    cancelled: "रद्द कर दिया गया। कुछ नहीं बदला।",
    inApp: "इस बदलाव को Academorix ऐप में मंज़ूर करें। तब तक कुछ नहीं बदलेगा।",
  },
  ur: {
    approve: "منظور کریں",
    change: "تبدیل کریں",
    cancel: "منسوخ کریں",
    ask: "جب تک آپ منظور کریں نہیں دباتے، کچھ نہیں بدلے گا۔",
    pickerTitle: "کیا یہ تبدیلی منظور ہے؟",
    picked: "آپ کا جواب",
    amount: (a) => `رقم: ${a}`,
    emailIntro:
      "آپ کی منظوری تک کچھ نہیں بدلے گا۔ ہر لنک Academorix کھولتا ہے، جہاں آپ پہلے سائن ان کرتے ہیں۔",
    expired:
      "اس بٹن کی میعاد ختم ہو گئی ہے یا یہ پہلے ہی استعمال ہو چکا ہے۔ کچھ نہیں بدلا۔ نئے پیش منظر کے لیے دوبارہ پوچھیں۔",
    typed:
      "لکھنے سے کچھ منظور نہیں ہوتا۔ پیش منظر کے نیچے منظور کریں، تبدیل کریں یا منسوخ کریں کا بٹن استعمال کریں۔",
    approved: "منظور ہو گیا۔ تبدیلی ابھی کی جا رہی ہے۔",
    change_ask: "آپ کیا تبدیل کرنا چاہیں گے؟ یہاں لکھیں، میں نیا پیش منظر تیار کروں گا۔",
    cancelled: "منسوخ کر دیا گیا۔ کچھ نہیں بدلا۔",
    inApp: "اس تبدیلی کو Academorix ایپ میں منظور کریں۔ تب تک کچھ نہیں بدلے گا۔",
  },
  bn: {
    approve: "অনুমোদন",
    change: "পরিবর্তন",
    cancel: "বাতিল",
    ask: "আপনি অনুমোদন না চাপা পর্যন্ত কিছুই বদলাবে না।",
    pickerTitle: "এই পরিবর্তন অনুমোদন করবেন?",
    picked: "আপনার উত্তর",
    amount: (a) => `পরিমাণ: ${a}`,
    emailIntro:
      "আপনি অনুমোদন না করা পর্যন্ত কিছুই বদলাবে না। প্রতিটি লিংক Academorix খোলে, যেখানে আগে সাইন ইন করতে হয়।",
    expired:
      "এই বোতামের মেয়াদ শেষ বা এটি আগেই ব্যবহার হয়েছে। কিছুই বদলায়নি। নতুন প্রিভিউর জন্য আবার জিজ্ঞাসা করুন।",
    typed: "লিখলে কিছুই অনুমোদিত হয় না। প্রিভিউর নিচের অনুমোদন, পরিবর্তন বা বাতিল বোতাম ব্যবহার করুন।",
    approved: "অনুমোদিত। এখনই পরিবর্তন করা হচ্ছে।",
    change_ask: "আপনি কী পরিবর্তন করতে চান? এখানে লিখুন, আমি নতুন প্রিভিউ তৈরি করব।",
    cancelled: "বাতিল হয়েছে। কিছুই বদলায়নি।",
    inApp: "এই পরিবর্তনটি Academorix অ্যাপে অনুমোদন করুন। তার আগে কিছুই বদলাবে না।",
  },
  ml: {
    approve: "അംഗീകരിക്കുക",
    change: "മാറ്റുക",
    cancel: "റദ്ദാക്കുക",
    ask: "നിങ്ങൾ അംഗീകരിക്കുക അമർത്തുന്നതുവരെ ഒന്നും മാറില്ല.",
    pickerTitle: "ഈ മാറ്റം അംഗീകരിക്കണോ?",
    picked: "നിങ്ങളുടെ മറുപടി",
    amount: (a) => `തുക: ${a}`,
    emailIntro:
      "നിങ്ങൾ അംഗീകരിക്കുന്നതുവരെ ഒന്നും മാറില്ല. ഓരോ ലിങ്കും Academorix തുറക്കും, അവിടെ ആദ്യം സൈൻ ഇൻ ചെയ്യണം.",
    expired:
      "ഈ ബട്ടണിന്റെ കാലാവധി കഴിഞ്ഞു അല്ലെങ്കിൽ ഇതിനകം ഉപയോഗിച്ചു. ഒന്നും മാറിയിട്ടില്ല. പുതിയ പ്രിവ്യൂവിനായി വീണ്ടും ചോദിക്കുക.",
    typed:
      "ടൈപ്പ് ചെയ്താൽ ഒന്നും അംഗീകരിക്കപ്പെടില്ല. പ്രിവ്യൂവിന് താഴെയുള്ള അംഗീകരിക്കുക, മാറ്റുക അല്ലെങ്കിൽ റദ്ദാക്കുക ബട്ടൺ ഉപയോഗിക്കുക.",
    approved: "അംഗീകരിച്ചു. മാറ്റം ഇപ്പോൾ വരുത്തുന്നു.",
    change_ask: "എന്താണ് മാറ്റേണ്ടത്? ഇവിടെ എഴുതൂ, ഞാൻ പുതിയ പ്രിവ്യൂ തയ്യാറാക്കാം.",
    cancelled: "റദ്ദാക്കി. ഒന്നും മാറിയിട്ടില്ല.",
    inApp: "ഈ മാറ്റം Academorix ആപ്പിൽ അംഗീകരിക്കുക. അതുവരെ ഒന്നും മാറില്ല.",
  },
  fil: {
    approve: "Aprubahan",
    change: "Baguhin",
    cancel: "Kanselahin",
    ask: "Walang magbabago hangga't hindi mo pinipindot ang Aprubahan.",
    pickerTitle: "Aprubahan ang pagbabagong ito?",
    picked: "Ang sagot mo",
    amount: (a) => `Halaga: ${a}`,
    emailIntro:
      "Walang magbabago hangga't hindi mo inaaprubahan. Binubuksan ng bawat link ang Academorix, kung saan ka muna magsa-sign in.",
    expired:
      "Nag-expire na o nagamit na ang button na ito. Walang nagbago. Magtanong ulit para sa bagong preview.",
    typed:
      "Hindi nag-aaprubahan ang pag-type. Gamitin ang button na Aprubahan, Baguhin o Kanselahin sa ilalim ng preview.",
    approved: "Naaprubahan. Ginagawa na ang pagbabago.",
    change_ask: "Ano ang gusto mong baguhin? Isulat dito at maghahanda ako ng bagong preview.",
    cancelled: "Kinansela. Walang nagbago.",
    inApp:
      "Aprubahan ang pagbabagong ito sa Academorix app. Walang magbabago hangga't hindi mo ito ginagawa.",
  },
  fa: {
    approve: "تأیید",
    change: "تغییر",
    cancel: "لغو",
    ask: "تا وقتی تأیید را نزنید، چیزی تغییر نمی‌کند.",
    pickerTitle: "این تغییر را تأیید می‌کنید؟",
    picked: "پاسخ شما",
    amount: (a) => `مبلغ: ${a}`,
    emailIntro:
      "تا وقتی تأیید نکنید، چیزی تغییر نمی‌کند. هر پیوند Academorix را باز می‌کند و ابتدا وارد می‌شوید.",
    expired:
      "این دکمه منقضی شده یا قبلاً استفاده شده است. چیزی تغییر نکرد. برای پیش‌نمایش تازه دوباره بپرسید.",
    typed: "نوشتن چیزی را تأیید نمی‌کند. از دکمهٔ تأیید، تغییر یا لغو زیر پیش‌نمایش استفاده کنید.",
    approved: "تأیید شد. تغییر همین حالا انجام می‌شود.",
    change_ask: "چه چیزی را می‌خواهید تغییر دهید؟ اینجا بنویسید تا پیش‌نمایش تازه‌ای آماده کنم.",
    cancelled: "لغو شد. چیزی تغییر نکرد.",
    inApp: "این تغییر را در برنامهٔ Academorix تأیید کنید. تا آن زمان چیزی تغییر نمی‌کند.",
  },
  ru: {
    approve: "Подтвердить",
    change: "Изменить",
    cancel: "Отменить",
    ask: "Ничего не изменится, пока вы не нажмёте «Подтвердить».",
    pickerTitle: "Подтвердить это изменение?",
    picked: "Ваш ответ",
    amount: (a) => `Сумма: ${a}`,
    emailIntro:
      "Ничего не изменится без вашего подтверждения. Каждая ссылка открывает Academorix, где сначала нужно войти.",
    expired:
      "Срок действия этой кнопки истёк, или она уже использована. Ничего не изменилось. Попросите новый предпросмотр.",
    typed:
      "Текст ничего не подтверждает. Нажмите «Подтвердить», «Изменить» или «Отменить» под предпросмотром.",
    approved: "Подтверждено. Вношу изменение.",
    change_ask: "Что вы хотите изменить? Напишите здесь, и я подготовлю новый предпросмотр.",
    cancelled: "Отменено. Ничего не изменилось.",
    inApp: "Подтвердите это изменение в приложении Academorix. До этого ничего не изменится.",
  },
  "zh-Hans": {
    approve: "批准",
    change: "修改",
    cancel: "取消",
    ask: "在您按下“批准”之前，不会有任何更改。",
    pickerTitle: "批准此更改？",
    picked: "您的回答",
    amount: (a) => `金额：${a}`,
    emailIntro: "在您批准之前，不会有任何更改。每个链接都会打开 Academorix，您需要先登录。",
    expired: "此按钮已过期或已被使用。没有任何更改。请重新询问以获取新的预览。",
    typed: "输入文字不会批准任何内容。请使用预览下方的“批准”“修改”或“取消”按钮。",
    approved: "已批准。正在进行更改。",
    change_ask: "您想修改什么？请在这里写下，我会准备新的预览。",
    cancelled: "已取消。没有任何更改。",
    inApp: "请在 Academorix 应用中批准此更改。在此之前不会有任何更改。",
  },
  fr: {
    approve: "Approuver",
    change: "Modifier",
    cancel: "Annuler",
    ask: "Rien ne change tant que vous n'appuyez pas sur Approuver.",
    pickerTitle: "Approuver ce changement ?",
    picked: "Votre réponse",
    amount: (a) => `Montant : ${a}`,
    emailIntro:
      "Rien ne change sans votre accord. Chaque lien ouvre Academorix, où vous vous connectez d'abord.",
    expired:
      "Ce bouton a expiré ou a déjà été utilisé. Rien n'a changé. Redemandez pour obtenir un nouvel aperçu.",
    typed:
      "Écrire n'approuve rien. Utilisez le bouton Approuver, Modifier ou Annuler sous l'aperçu.",
    approved: "Approuvé. Le changement est en cours.",
    change_ask: "Que voulez-vous modifier ? Écrivez-le ici et je préparerai un nouvel aperçu.",
    cancelled: "Annulé. Rien n'a changé.",
    inApp: "Approuvez ce changement dans l'application Academorix. Rien ne change d'ici là.",
  },
  es: {
    approve: "Aprobar",
    change: "Cambiar",
    cancel: "Cancelar",
    ask: "Nada cambia hasta que pulses Aprobar.",
    pickerTitle: "¿Aprobar este cambio?",
    picked: "Tu respuesta",
    amount: (a) => `Importe: ${a}`,
    emailIntro:
      "Nada cambia hasta que lo apruebes. Cada enlace abre Academorix, donde primero inicias sesión.",
    expired:
      "Este botón ha caducado o ya se usó. No ha cambiado nada. Vuelve a preguntar para ver una nueva vista previa.",
    typed:
      "Escribir no aprueba nada. Usa el botón Aprobar, Cambiar o Cancelar debajo de la vista previa.",
    approved: "Aprobado. Haciendo el cambio ahora.",
    change_ask: "¿Qué quieres cambiar? Escríbelo aquí y prepararé una nueva vista previa.",
    cancelled: "Cancelado. No ha cambiado nada.",
    inApp: "Aprueba este cambio en la app de Academorix. Nada cambia hasta entonces.",
  },
  "pt-BR": {
    approve: "Aprovar",
    change: "Alterar",
    cancel: "Cancelar",
    ask: "Nada muda até você tocar em Aprovar.",
    pickerTitle: "Aprovar esta mudança?",
    picked: "Sua resposta",
    amount: (a) => `Valor: ${a}`,
    emailIntro:
      "Nada muda até você aprovar. Cada link abre o Academorix, onde você entra primeiro.",
    expired:
      "Este botão expirou ou já foi usado. Nada mudou. Pergunte de novo para ver uma nova prévia.",
    typed: "Escrever não aprova nada. Use o botão Aprovar, Alterar ou Cancelar abaixo da prévia.",
    approved: "Aprovado. Fazendo a mudança agora.",
    change_ask: "O que você quer alterar? Escreva aqui e eu preparo uma nova prévia.",
    cancelled: "Cancelado. Nada mudou.",
    inApp: "Aprove esta mudança no app Academorix. Nada muda até lá.",
  },
  de: {
    approve: "Bestätigen",
    change: "Ändern",
    cancel: "Abbrechen",
    ask: "Nichts ändert sich, bis Sie auf Bestätigen tippen.",
    pickerTitle: "Diese Änderung bestätigen?",
    picked: "Ihre Antwort",
    amount: (a) => `Betrag: ${a}`,
    emailIntro:
      "Nichts ändert sich ohne Ihre Bestätigung. Jeder Link öffnet Academorix, wo Sie sich zuerst anmelden.",
    expired:
      "Diese Schaltfläche ist abgelaufen oder wurde schon verwendet. Nichts hat sich geändert. Fragen Sie erneut nach einer neuen Vorschau.",
    typed:
      "Tippen bestätigt nichts. Nutzen Sie unter der Vorschau Bestätigen, Ändern oder Abbrechen.",
    approved: "Bestätigt. Die Änderung wird jetzt vorgenommen.",
    change_ask:
      "Was möchten Sie ändern? Schreiben Sie es hier, dann bereite ich eine neue Vorschau vor.",
    cancelled: "Abgebrochen. Nichts hat sich geändert.",
    inApp: "Bestätigen Sie diese Änderung in der Academorix-App. Bis dahin ändert sich nichts.",
  },
  tr: {
    approve: "Onayla",
    change: "Değiştir",
    cancel: "İptal et",
    ask: "Onayla'ya basana kadar hiçbir şey değişmez.",
    pickerTitle: "Bu değişikliği onaylıyor musunuz?",
    picked: "Yanıtınız",
    amount: (a) => `Tutar: ${a}`,
    emailIntro:
      "Siz onaylayana kadar hiçbir şey değişmez. Her bağlantı Academorix'i açar; önce oturum açarsınız.",
    expired:
      "Bu düğmenin süresi doldu veya zaten kullanıldı. Hiçbir şey değişmedi. Yeni bir önizleme için tekrar sorun.",
    typed:
      "Yazmak hiçbir şeyi onaylamaz. Önizlemenin altındaki Onayla, Değiştir veya İptal et düğmesini kullanın.",
    approved: "Onaylandı. Değişiklik şimdi yapılıyor.",
    change_ask: "Neyi değiştirmek istersiniz? Buraya yazın, yeni bir önizleme hazırlayayım.",
    cancelled: "İptal edildi. Hiçbir şey değişmedi.",
    inApp: "Bu değişikliği Academorix uygulamasında onaylayın. O zamana kadar hiçbir şey değişmez.",
  },
};

/** The words in the reader's language (any tag; unknown reads English). */
export const approvalWords = (locale: string | null | undefined): ApprovalWords =>
  APPROVAL_WORDS[channelLocale(locale)];
