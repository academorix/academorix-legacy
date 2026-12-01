/*
 * LANG-L04 (ACA-1353): the session-units notice copy (spec 058 E.29) in the twelve languages beyond
 * en / ar / ru. `entitlement-notices.ts` merges these into `ENTITLEMENT_NOTICE_COPY`, so the
 * booking, low-units, renewal and extra-session notices (in-app, push and email) carry the
 * recipient's language in all fifteen. Ids, counts and amounts only, as in English.
 *
 * Every sentence takes exactly the `{{slots}}` its English one takes (the unit test checks it).
 * Machine-drafted for the Beta: each language stays Beta until its native read (LANG-L10, ACA-1385).
 */

/** The twelve languages written in this file (the fifteen minus en, ar and ru). */
export const MORE_NOTICE_LOCALES = [
  "hi",
  "ur",
  "bn",
  "ml",
  "fil",
  "fa",
  "zh-Hans",
  "fr",
  "es",
  "pt-BR",
  "de",
  "tr",
] as const;

/** One of the twelve languages of this file. */
export type MoreNoticeLocale = (typeof MORE_NOTICE_LOCALES)[number];

/** The notice keys (plus `#variant`) the copy table carries. */
export type EntitlementCopyKey =
  | "schedule.booking_confirmed#allowance"
  | "schedule.booking_confirmed#credits"
  | "schedule.booking_confirmed#payg"
  | "schedule.booking_cancelled#released"
  | "schedule.booking_cancelled#forfeited"
  | "schedule.booking_changed"
  | "schedule.booking_changed#make_up"
  | "payments.session_units_low"
  | "payments.session_allowance_renewed"
  | "payments.extra_session_approval"
  | "payments.extra_session_charged";

type Words = Record<EntitlementCopyKey, { title: string; body: string }>;

/** The copy per language for the twelve (see the file header). */
export const ENTITLEMENT_NOTICE_COPY_MORE: Record<MoreNoticeLocale, Words> = {
  hi: {
    "schedule.booking_confirmed#allowance": {
      title: "बुकिंग की पुष्टि हुई",
      body: "प्लान के सत्रों से भुगतान ({{units}})। वापस पाने के लिए {{deadline}} से पहले रद्द करें।",
    },
    "schedule.booking_confirmed#credits": {
      title: "बुकिंग की पुष्टि हुई",
      body: "{{units}} सत्र क्रेडिट से भुगतान। वापस पाने के लिए {{deadline}} से पहले रद्द करें।",
    },
    "schedule.booking_confirmed#payg": {
      title: "बुकिंग की पुष्टि हुई",
      body: "हर सत्र का भुगतान: {{amount}}। बिना शुल्क के {{deadline}} से पहले रद्द करें।",
    },
    "schedule.booking_cancelled#released": {
      title: "बुकिंग रद्द हुई",
      body: "सत्र ({{units}}) वॉलेट में वापस आ गए हैं।",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "बुकिंग देर से रद्द हुई",
      body: "रद्द करने की समय-सीमा के बाद रद्द किया गया, इसलिए सत्र ({{units}}) उपयोग हो गए।",
    },
    "schedule.booking_changed": {
      title: "अकादमी ने सत्र रद्द किया",
      body: "बुक किया गया सत्र नहीं होगा। उसके सत्र ({{units}}) वॉलेट में वापस आ गए हैं।",
    },
    "schedule.booking_changed#make_up": {
      title: "अकादमी ने सत्र रद्द किया",
      body: "बुक किया गया सत्र नहीं होगा। उसके सत्र ({{units}}) वापस आ गए हैं, साथ में एक मेक-अप क्रेडिट भी।",
    },
    "payments.session_units_low": {
      title: "सत्र कम बचे हैं",
      body: "बचे सत्र: {{available}}। अगली बुकिंग से पहले एक पैक लेकर टॉप-अप करें।",
    },
    "payments.session_allowance_renewed": {
      title: "इस अवधि के नए सत्र",
      body: "सदस्यता नवीनीकृत हुई: {{cycleEnd}} तक {{units}} सत्र।",
    },
    "payments.extra_session_approval": {
      title: "अतिरिक्त सत्र स्वीकृत करें?",
      body: "एक सत्र में भाग लिया गया जिसके भुगतान के लिए कुछ नहीं बचा था ({{amount}})। आपकी सहमति तक कोई शुल्क नहीं लिया जाएगा।",
    },
    "payments.extra_session_charged": {
      title: "अतिरिक्त सत्र का चालान",
      body: "एक अतिरिक्त सत्र का चालान बना: {{amount}}।",
    },
  },
  ur: {
    "schedule.booking_confirmed#allowance": {
      title: "بکنگ کی تصدیق ہو گئی",
      body: "پلان کے سیشنز سے ادائیگی ({{units}})۔ واپس پانے کے لیے {{deadline}} سے پہلے منسوخ کریں۔",
    },
    "schedule.booking_confirmed#credits": {
      title: "بکنگ کی تصدیق ہو گئی",
      body: "{{units}} سیشن کریڈٹ سے ادائیگی۔ واپس پانے کے لیے {{deadline}} سے پہلے منسوخ کریں۔",
    },
    "schedule.booking_confirmed#payg": {
      title: "بکنگ کی تصدیق ہو گئی",
      body: "فی سیشن ادائیگی: {{amount}}۔ بغیر کسی چارج کے {{deadline}} سے پہلے منسوخ کریں۔",
    },
    "schedule.booking_cancelled#released": {
      title: "بکنگ منسوخ ہو گئی",
      body: "سیشنز ({{units}}) والٹ میں واپس آ گئے ہیں۔",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "بکنگ تاخیر سے منسوخ ہوئی",
      body: "منسوخی کی آخری تاریخ کے بعد منسوخ کی گئی، اس لیے سیشنز ({{units}}) استعمال ہو گئے۔",
    },
    "schedule.booking_changed": {
      title: "اکیڈمی نے سیشن منسوخ کر دیا",
      body: "بک کیا گیا سیشن نہیں ہوگا۔ اس کے سیشنز ({{units}}) والٹ میں واپس آ گئے ہیں۔",
    },
    "schedule.booking_changed#make_up": {
      title: "اکیڈمی نے سیشن منسوخ کر دیا",
      body: "بک کیا گیا سیشن نہیں ہوگا۔ اس کے سیشنز ({{units}}) واپس آ گئے ہیں، ساتھ میں ایک تلافی کریڈٹ بھی۔",
    },
    "payments.session_units_low": {
      title: "سیشنز کم رہ گئے ہیں",
      body: "باقی سیشنز: {{available}}۔ اگلی بکنگ سے پہلے ایک پیک خرید لیں۔",
    },
    "payments.session_allowance_renewed": {
      title: "اس مدت کے نئے سیشنز",
      body: "رکنیت کی تجدید ہو گئی: {{cycleEnd}} تک {{units}} سیشن۔",
    },
    "payments.extra_session_approval": {
      title: "اضافی سیشن منظور کریں؟",
      body: "ایک سیشن میں شرکت ہوئی جس کی ادائیگی کے لیے کچھ باقی نہیں تھا ({{amount}})۔ آپ کی رضامندی تک کچھ وصول نہیں کیا جائے گا۔",
    },
    "payments.extra_session_charged": {
      title: "اضافی سیشن کی انوائس",
      body: "ایک اضافی سیشن کی انوائس بنی: {{amount}}۔",
    },
  },
  bn: {
    "schedule.booking_confirmed#allowance": {
      title: "বুকিং নিশ্চিত হয়েছে",
      body: "প্ল্যানের সেশন থেকে পরিশোধ ({{units}})। ফেরত পেতে {{deadline}}-এর আগে বাতিল করুন।",
    },
    "schedule.booking_confirmed#credits": {
      title: "বুকিং নিশ্চিত হয়েছে",
      body: "{{units}}টি সেশন ক্রেডিট দিয়ে পরিশোধ। ফেরত পেতে {{deadline}}-এর আগে বাতিল করুন।",
    },
    "schedule.booking_confirmed#payg": {
      title: "বুকিং নিশ্চিত হয়েছে",
      body: "প্রতি সেশনে পরিশোধ: {{amount}}। চার্জ এড়াতে {{deadline}}-এর আগে বাতিল করুন।",
    },
    "schedule.booking_cancelled#released": {
      title: "বুকিং বাতিল হয়েছে",
      body: "সেশনগুলো ({{units}}) ওয়ালেটে ফিরে এসেছে।",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "বুকিং দেরিতে বাতিল হয়েছে",
      body: "বাতিলের সময়সীমার পরে বাতিল করা হয়েছে, তাই সেশনগুলো ({{units}}) ব্যবহৃত হয়েছে।",
    },
    "schedule.booking_changed": {
      title: "একাডেমি সেশন বাতিল করেছে",
      body: "বুক করা সেশনটি হবে না। এর সেশনগুলো ({{units}}) ওয়ালেটে ফিরে এসেছে।",
    },
    "schedule.booking_changed#make_up": {
      title: "একাডেমি সেশন বাতিল করেছে",
      body: "বুক করা সেশনটি হবে না। এর সেশনগুলো ({{units}}) ফিরে এসেছে, সাথে একটি মেক-আপ ক্রেডিট।",
    },
    "payments.session_units_low": {
      title: "সেশন প্রায় শেষ",
      body: "বাকি সেশন: {{available}}। পরের বুকিংয়ের আগে একটি প্যাক কিনে নিন।",
    },
    "payments.session_allowance_renewed": {
      title: "এই চক্রের নতুন সেশন",
      body: "সদস্যপদ নবায়ন হয়েছে: {{cycleEnd}} পর্যন্ত {{units}}টি সেশন।",
    },
    "payments.extra_session_approval": {
      title: "অতিরিক্ত সেশন অনুমোদন করবেন?",
      body: "একটি সেশনে উপস্থিতি হয়েছে কিন্তু পরিশোধের জন্য কিছু বাকি ছিল না ({{amount}})। আপনি সম্মতি না দেওয়া পর্যন্ত কিছু নেওয়া হবে না।",
    },
    "payments.extra_session_charged": {
      title: "অতিরিক্ত সেশনের চালান",
      body: "একটি অতিরিক্ত সেশনের চালান করা হয়েছে: {{amount}}।",
    },
  },
  ml: {
    "schedule.booking_confirmed#allowance": {
      title: "ബുക്കിംഗ് സ്ഥിരീകരിച്ചു",
      body: "പ്ലാനിലെ സെഷനുകളിൽ നിന്ന് അടച്ചു ({{units}}). തിരികെ ലഭിക്കാൻ {{deadline}}-ന് മുമ്പ് റദ്ദാക്കുക.",
    },
    "schedule.booking_confirmed#credits": {
      title: "ബുക്കിംഗ് സ്ഥിരീകരിച്ചു",
      body: "{{units}} സെഷൻ ക്രെഡിറ്റ് ഉപയോഗിച്ച് അടച്ചു. തിരികെ ലഭിക്കാൻ {{deadline}}-ന് മുമ്പ് റദ്ദാക്കുക.",
    },
    "schedule.booking_confirmed#payg": {
      title: "ബുക്കിംഗ് സ്ഥിരീകരിച്ചു",
      body: "ഓരോ സെഷനും പണം: {{amount}}. നിരക്ക് ഒഴിവാക്കാൻ {{deadline}}-ന് മുമ്പ് റദ്ദാക്കുക.",
    },
    "schedule.booking_cancelled#released": {
      title: "ബുക്കിംഗ് റദ്ദാക്കി",
      body: "സെഷനുകൾ ({{units}}) വാലറ്റിൽ തിരികെയെത്തി.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "ബുക്കിംഗ് വൈകി റദ്ദാക്കി",
      body: "റദ്ദാക്കൽ സമയപരിധി കഴിഞ്ഞായിരുന്നു, അതിനാൽ സെഷനുകൾ ({{units}}) ഉപയോഗിച്ചതായി കണക്കാക്കി.",
    },
    "schedule.booking_changed": {
      title: "അക്കാദമി സെഷൻ റദ്ദാക്കി",
      body: "ബുക്ക് ചെയ്ത സെഷൻ നടക്കില്ല. അതിന്റെ സെഷനുകൾ ({{units}}) വാലറ്റിൽ തിരികെയെത്തി.",
    },
    "schedule.booking_changed#make_up": {
      title: "അക്കാദമി സെഷൻ റദ്ദാക്കി",
      body: "ബുക്ക് ചെയ്ത സെഷൻ നടക്കില്ല. അതിന്റെ സെഷനുകൾ ({{units}}) തിരികെയെത്തി, ഒപ്പം ഒരു മേക്കപ്പ് ക്രെഡിറ്റും.",
    },
    "payments.session_units_low": {
      title: "സെഷനുകൾ കുറയുന്നു",
      body: "ശേഷിക്കുന്ന സെഷനുകൾ: {{available}}. അടുത്ത ബുക്കിംഗിന് മുമ്പ് ഒരു പാക്ക് വാങ്ങുക.",
    },
    "payments.session_allowance_renewed": {
      title: "ഈ കാലയളവിലെ പുതിയ സെഷനുകൾ",
      body: "അംഗത്വം പുതുക്കി: {{cycleEnd}} വരെ {{units}} സെഷനുകൾ.",
    },
    "payments.extra_session_approval": {
      title: "ഒരു അധിക സെഷൻ അംഗീകരിക്കണോ?",
      body: "പണമടയ്ക്കാൻ ഒന്നും ശേഷിക്കാതെ ഒരു സെഷനിൽ പങ്കെടുത്തു ({{amount}}). നിങ്ങൾ സമ്മതിക്കുന്നത് വരെ ഒന്നും ഈടാക്കില്ല.",
    },
    "payments.extra_session_charged": {
      title: "അധിക സെഷന്റെ ഇൻവോയ്സ്",
      body: "ഒരു അധിക സെഷന് ഇൻവോയ്സ് നൽകി: {{amount}}.",
    },
  },
  fil: {
    "schedule.booking_confirmed#allowance": {
      title: "Kumpirmado ang booking",
      body: "Binayaran mula sa mga session ng plan ({{units}}). Kanselahin bago ang {{deadline}} para maibalik ito.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Kumpirmado ang booking",
      body: "Binayaran gamit ang {{units}} session credit. Kanselahin bago ang {{deadline}} para maibalik ang mga ito.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Kumpirmado ang booking",
      body: "Bayad kada session: {{amount}}. Kanselahin bago ang {{deadline}} para walang singil.",
    },
    "schedule.booking_cancelled#released": {
      title: "Kinansela ang booking",
      body: "Bumalik na sa wallet ang mga session ({{units}}).",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Huli nang kinansela ang booking",
      body: "Lampas na sa deadline ng pagkansela, kaya nagamit na ang mga session ({{units}}).",
    },
    "schedule.booking_changed": {
      title: "Kinansela ng academy ang session",
      body: "Hindi matutuloy ang na-book na session. Bumalik na sa wallet ang mga session nito ({{units}}).",
    },
    "schedule.booking_changed#make_up": {
      title: "Kinansela ng academy ang session",
      body: "Hindi matutuloy ang na-book na session. Bumalik na ang mga session nito ({{units}}), may kasama pang make-up credit.",
    },
    "payments.session_units_low": {
      title: "Paubos na ang mga session",
      body: "Natitirang session: {{available}}. Bumili ng pack bago ang susunod na booking.",
    },
    "payments.session_allowance_renewed": {
      title: "Mga bagong session ngayong cycle",
      body: "Na-renew ang membership: {{units}} session hanggang {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "Aprubahan ang dagdag na session?",
      body: "May dinaluhang session na wala nang natitirang pambayad ({{amount}}). Walang sisingilin hangga't hindi ka pumapayag.",
    },
    "payments.extra_session_charged": {
      title: "Na-invoice ang dagdag na session",
      body: "Na-invoice ang isang dagdag na session: {{amount}}.",
    },
  },
  fa: {
    "schedule.booking_confirmed#allowance": {
      title: "رزرو تأیید شد",
      body: "از جلسه‌های طرح پرداخت شد ({{units}}). برای بازگشت آن، پیش از {{deadline}} لغو کنید.",
    },
    "schedule.booking_confirmed#credits": {
      title: "رزرو تأیید شد",
      body: "با {{units}} اعتبار جلسه پرداخت شد. برای بازگشت آن‌ها، پیش از {{deadline}} لغو کنید.",
    },
    "schedule.booking_confirmed#payg": {
      title: "رزرو تأیید شد",
      body: "پرداخت به ازای هر جلسه: {{amount}}. برای لغو بدون هزینه، پیش از {{deadline}} اقدام کنید.",
    },
    "schedule.booking_cancelled#released": {
      title: "رزرو لغو شد",
      body: "جلسه‌ها ({{units}}) به کیف پول بازگشتند.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "رزرو دیرهنگام لغو شد",
      body: "لغو پس از مهلت انجام شد، بنابراین جلسه‌ها ({{units}}) مصرف شدند.",
    },
    "schedule.booking_changed": {
      title: "آکادمی جلسه را لغو کرد",
      body: "جلسهٔ رزروشده برگزار نمی‌شود. جلسه‌های آن ({{units}}) به کیف پول بازگشتند.",
    },
    "schedule.booking_changed#make_up": {
      title: "آکادمی جلسه را لغو کرد",
      body: "جلسهٔ رزروشده برگزار نمی‌شود. جلسه‌های آن ({{units}}) بازگشتند، به‌همراه یک اعتبار جبرانی.",
    },
    "payments.session_units_low": {
      title: "جلسه‌ها رو به پایان است",
      body: "جلسه‌های باقی‌مانده: {{available}}. پیش از رزرو بعدی یک بسته بخرید.",
    },
    "payments.session_allowance_renewed": {
      title: "جلسه‌های جدید این دوره",
      body: "عضویت تمدید شد: {{units}} جلسه تا {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "جلسهٔ اضافی را تأیید می‌کنید؟",
      body: "در جلسه‌ای شرکت شد که اعتباری برای پرداخت آن باقی نمانده بود ({{amount}}). تا موافقت شما مبلغی کسر نمی‌شود.",
    },
    "payments.extra_session_charged": {
      title: "صورتحساب جلسهٔ اضافی",
      body: "برای یک جلسهٔ اضافی صورتحساب صادر شد: {{amount}}.",
    },
  },
  "zh-Hans": {
    "schedule.booking_confirmed#allowance": {
      title: "预约已确认",
      body: "已从套餐课时中支付（{{units}}）。在 {{deadline}} 前取消可退回。",
    },
    "schedule.booking_confirmed#credits": {
      title: "预约已确认",
      body: "已用 {{units}} 个课时额度支付。在 {{deadline}} 前取消可退回。",
    },
    "schedule.booking_confirmed#payg": {
      title: "预约已确认",
      body: "按次付费：{{amount}}。在 {{deadline}} 前取消不收费。",
    },
    "schedule.booking_cancelled#released": {
      title: "预约已取消",
      body: "课时（{{units}}）已退回钱包。",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "预约逾期取消",
      body: "取消时已过截止时间，因此课时（{{units}}）已扣除。",
    },
    "schedule.booking_changed": {
      title: "学院取消了课程",
      body: "已预约的课程不会进行。其课时（{{units}}）已退回钱包。",
    },
    "schedule.booking_changed#make_up": {
      title: "学院取消了课程",
      body: "已预约的课程不会进行。其课时（{{units}}）已退回，另加一次补课额度。",
    },
    "payments.session_units_low": {
      title: "课时即将用完",
      body: "剩余课时：{{available}}。请在下次预约前购买课时包。",
    },
    "payments.session_allowance_renewed": {
      title: "本周期新课时",
      body: "会员已续期：{{units}} 个课时，有效期至 {{cycleEnd}}。",
    },
    "payments.extra_session_approval": {
      title: "批准一节额外课程？",
      body: "有一节课程已上，但没有剩余额度支付（{{amount}}）。在您同意之前不会收费。",
    },
    "payments.extra_session_charged": {
      title: "额外课程已开票",
      body: "已为一节额外课程开具账单：{{amount}}。",
    },
  },
  fr: {
    "schedule.booking_confirmed#allowance": {
      title: "Réservation confirmée",
      body: "Payée avec les séances de la formule ({{units}}). Annulez avant le {{deadline}} pour la récupérer.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Réservation confirmée",
      body: "Payée avec {{units}} crédit(s) de séance. Annulez avant le {{deadline}} pour les récupérer.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Réservation confirmée",
      body: "Paiement à la séance : {{amount}}. Annulez avant le {{deadline}} sans frais.",
    },
    "schedule.booking_cancelled#released": {
      title: "Réservation annulée",
      body: "Les séances ({{units}}) sont de retour dans le portefeuille.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Réservation annulée tardivement",
      body: "L'annulation est intervenue après la date limite, les séances ({{units}}) sont donc utilisées.",
    },
    "schedule.booking_changed": {
      title: "Séance annulée par l'académie",
      body: "La séance réservée n'aura pas lieu. Ses séances ({{units}}) sont de retour dans le portefeuille.",
    },
    "schedule.booking_changed#make_up": {
      title: "Séance annulée par l'académie",
      body: "La séance réservée n'aura pas lieu. Ses séances ({{units}}) sont rendues, plus un crédit de rattrapage.",
    },
    "payments.session_units_low": {
      title: "Bientôt plus de séances",
      body: "Séances restantes : {{available}}. Rechargez avec un pack avant la prochaine réservation.",
    },
    "payments.session_allowance_renewed": {
      title: "Nouvelles séances pour ce cycle",
      body: "L'adhésion est renouvelée : {{units}} séance(s) jusqu'au {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "Approuver une séance supplémentaire ?",
      body: "Une séance a eu lieu sans solde pour la payer ({{amount}}). Rien n'est prélevé sans votre accord.",
    },
    "payments.extra_session_charged": {
      title: "Séance supplémentaire facturée",
      body: "Une séance supplémentaire a été facturée : {{amount}}.",
    },
  },
  es: {
    "schedule.booking_confirmed#allowance": {
      title: "Reserva confirmada",
      body: "Pagada con las sesiones del plan ({{units}}). Cancele antes del {{deadline}} para recuperarla.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Reserva confirmada",
      body: "Pagada con {{units}} crédito(s) de sesión. Cancele antes del {{deadline}} para recuperarlos.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Reserva confirmada",
      body: "Pago por sesión: {{amount}}. Cancele antes del {{deadline}} sin coste.",
    },
    "schedule.booking_cancelled#released": {
      title: "Reserva cancelada",
      body: "Las sesiones ({{units}}) han vuelto al monedero.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Reserva cancelada tarde",
      body: "Se canceló después del plazo, así que las sesiones ({{units}}) se han consumido.",
    },
    "schedule.booking_changed": {
      title: "La academia canceló la sesión",
      body: "La sesión reservada no se realizará. Sus sesiones ({{units}}) han vuelto al monedero.",
    },
    "schedule.booking_changed#make_up": {
      title: "La academia canceló la sesión",
      body: "La sesión reservada no se realizará. Sus sesiones ({{units}}) han vuelto, más un crédito de recuperación.",
    },
    "payments.session_units_low": {
      title: "Quedan pocas sesiones",
      body: "Sesiones restantes: {{available}}. Recargue con un paquete antes de la próxima reserva.",
    },
    "payments.session_allowance_renewed": {
      title: "Nuevas sesiones este ciclo",
      body: "La membresía se renovó: {{units}} sesión(es) hasta el {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "¿Aprobar una sesión extra?",
      body: "Se asistió a una sesión sin saldo para pagarla ({{amount}}). No se cobra nada hasta que usted acepte.",
    },
    "payments.extra_session_charged": {
      title: "Sesión extra facturada",
      body: "Se facturó una sesión extra: {{amount}}.",
    },
  },
  "pt-BR": {
    "schedule.booking_confirmed#allowance": {
      title: "Reserva confirmada",
      body: "Paga com as sessões do plano ({{units}}). Cancele antes de {{deadline}} para recuperá-la.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Reserva confirmada",
      body: "Paga com {{units}} crédito(s) de sessão. Cancele antes de {{deadline}} para recuperá-los.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Reserva confirmada",
      body: "Pagamento por sessão: {{amount}}. Cancele antes de {{deadline}} sem cobrança.",
    },
    "schedule.booking_cancelled#released": {
      title: "Reserva cancelada",
      body: "As sessões ({{units}}) voltaram para a carteira.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Reserva cancelada com atraso",
      body: "O cancelamento foi depois do prazo, então as sessões ({{units}}) foram usadas.",
    },
    "schedule.booking_changed": {
      title: "Sessão cancelada pela academia",
      body: "A sessão reservada não vai acontecer. As sessões dela ({{units}}) voltaram para a carteira.",
    },
    "schedule.booking_changed#make_up": {
      title: "Sessão cancelada pela academia",
      body: "A sessão reservada não vai acontecer. As sessões dela ({{units}}) voltaram, mais um crédito de reposição.",
    },
    "payments.session_units_low": {
      title: "Poucas sessões restantes",
      body: "Sessões restantes: {{available}}. Recarregue com um pacote antes da próxima reserva.",
    },
    "payments.session_allowance_renewed": {
      title: "Novas sessões neste ciclo",
      body: "A assinatura foi renovada: {{units}} sessão(ões) até {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "Aprovar uma sessão extra?",
      body: "Houve presença em uma sessão sem saldo para pagá-la ({{amount}}). Nada é cobrado até você concordar.",
    },
    "payments.extra_session_charged": {
      title: "Sessão extra faturada",
      body: "Uma sessão extra foi faturada: {{amount}}.",
    },
  },
  de: {
    "schedule.booking_confirmed#allowance": {
      title: "Buchung bestätigt",
      body: "Bezahlt aus den Einheiten des Tarifs ({{units}}). Stornieren Sie vor {{deadline}}, um sie zurückzubekommen.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Buchung bestätigt",
      body: "Bezahlt mit {{units}} Einheitenguthaben. Stornieren Sie vor {{deadline}}, um es zurückzubekommen.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Buchung bestätigt",
      body: "Bezahlung pro Einheit: {{amount}}. Stornieren Sie vor {{deadline}} kostenlos.",
    },
    "schedule.booking_cancelled#released": {
      title: "Buchung storniert",
      body: "Die Einheiten ({{units}}) sind wieder im Wallet.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Buchung zu spät storniert",
      body: "Die Stornierung kam nach der Frist, daher sind die Einheiten ({{units}}) verbraucht.",
    },
    "schedule.booking_changed": {
      title: "Einheit von der Akademie abgesagt",
      body: "Die gebuchte Einheit findet nicht statt. Ihre Einheiten ({{units}}) sind wieder im Wallet.",
    },
    "schedule.booking_changed#make_up": {
      title: "Einheit von der Akademie abgesagt",
      body: "Die gebuchte Einheit findet nicht statt. Ihre Einheiten ({{units}}) sind zurück, dazu ein Nachholguthaben.",
    },
    "payments.session_units_low": {
      title: "Nur noch wenige Einheiten",
      body: "Verbleibende Einheiten: {{available}}. Laden Sie vor der nächsten Buchung mit einem Paket auf.",
    },
    "payments.session_allowance_renewed": {
      title: "Neue Einheiten in diesem Zeitraum",
      body: "Die Mitgliedschaft wurde verlängert: {{units}} Einheit(en) bis {{cycleEnd}}.",
    },
    "payments.extra_session_approval": {
      title: "Eine zusätzliche Einheit genehmigen?",
      body: "Eine Einheit wurde besucht, ohne dass noch etwas zur Bezahlung übrig war ({{amount}}). Es wird nichts abgebucht, bis Sie zustimmen.",
    },
    "payments.extra_session_charged": {
      title: "Zusätzliche Einheit abgerechnet",
      body: "Eine zusätzliche Einheit wurde in Rechnung gestellt: {{amount}}.",
    },
  },
  tr: {
    "schedule.booking_confirmed#allowance": {
      title: "Rezervasyon onaylandı",
      body: "Planın seanslarından ödendi ({{units}}). Geri almak için {{deadline}} öncesinde iptal edin.",
    },
    "schedule.booking_confirmed#credits": {
      title: "Rezervasyon onaylandı",
      body: "{{units}} seans kredisiyle ödendi. Geri almak için {{deadline}} öncesinde iptal edin.",
    },
    "schedule.booking_confirmed#payg": {
      title: "Rezervasyon onaylandı",
      body: "Seans başına ödeme: {{amount}}. Ücretsiz iptal için {{deadline}} öncesinde iptal edin.",
    },
    "schedule.booking_cancelled#released": {
      title: "Rezervasyon iptal edildi",
      body: "Seanslar ({{units}}) cüzdana geri döndü.",
    },
    "schedule.booking_cancelled#forfeited": {
      title: "Rezervasyon geç iptal edildi",
      body: "İptal son tarihten sonra yapıldı, bu yüzden seanslar ({{units}}) kullanılmış sayıldı.",
    },
    "schedule.booking_changed": {
      title: "Akademi seansı iptal etti",
      body: "Rezerve edilen seans yapılmayacak. Seansları ({{units}}) cüzdana geri döndü.",
    },
    "schedule.booking_changed#make_up": {
      title: "Akademi seansı iptal etti",
      body: "Rezerve edilen seans yapılmayacak. Seansları ({{units}}) geri döndü, ayrıca bir telafi kredisi eklendi.",
    },
    "payments.session_units_low": {
      title: "Seanslarınız azalıyor",
      body: "Kalan seans: {{available}}. Sonraki rezervasyondan önce bir paket alın.",
    },
    "payments.session_allowance_renewed": {
      title: "Bu dönem için yeni seanslar",
      body: "Üyelik yenilendi: {{cycleEnd}} tarihine kadar {{units}} seans.",
    },
    "payments.extra_session_approval": {
      title: "Ek bir seansı onaylıyor musunuz?",
      body: "Ödemesi için bakiye kalmamış bir seansa katılındı ({{amount}}). Siz onaylayana kadar ücret alınmaz.",
    },
    "payments.extra_session_charged": {
      title: "Ek seans faturalandı",
      body: "Ek bir seans faturalandı: {{amount}}.",
    },
  },
};
