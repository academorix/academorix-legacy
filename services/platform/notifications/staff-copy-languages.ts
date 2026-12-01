import type { StaffNotificationKind } from "@academorix/domain";

import type { MoreLocale } from "./family-copy-languages";

/*
 * LANG-L04 (ACA-1353): the kind-only staff notification copy (spec 054 Requirement 10.3) in the
 * twelve languages beyond en / ar / ru. `templates.ts` merges it into `STAFF_TEMPLATE_COPY`, so the
 * `staff-task` email, push, SMS and WhatsApp carry the recipient's language in all fifteen. Kind
 * only, as in English: no child's name, no medical detail, no amount.
 *
 * The type requires every staff kind in every language: a new kind in `STAFF_PUSH_COPY` does not
 * compile until it is written here. Machine-drafted for the Beta: each language stays Beta until its
 * native read (LANG-L10, ACA-1385).
 */

type StaffWords = Record<StaffNotificationKind, { title: string; body: string }>;

/** Staff copy per language for the twelve (see the file header). */
export const STAFF_COPY_MORE: Record<MoreLocale, StaffWords> = {
  hi: {
    approval_requested: { title: "स्वीकृति आवश्यक", body: "एक अनुरोध आपके निर्णय की प्रतीक्षा में है।" },
    expense_submitted: { title: "समीक्षा के लिए खर्च", body: "एक खर्च दावा आपकी प्रतीक्षा में है।" },
    registration_submitted: { title: "नया पंजीकरण", body: "एक पंजीकरण समीक्षा की प्रतीक्षा में है।" },
    clearance_due: { title: "क्लीयरेंस बाकी", body: "एक खिलाड़ी का क्लीयरेंस दर्ज करना है।" },
    incident_reported_staff: { title: "घटना की सूचना", body: "रिपोर्ट पढ़ने के लिए ऐप खोलें।" },
    approval_decided: { title: "अनुरोध पर निर्णय हुआ", body: "निर्णय देखने के लिए ऐप खोलें।" },
    expense_decided: { title: "खर्च पर निर्णय हुआ", body: "निर्णय देखने के लिए ऐप खोलें।" },
    expense_paid: { title: "खर्च का भुगतान हुआ", body: "आपके खर्च दावे का भुगतान हो गया।" },
    card_suggestion_proposed: {
      title: "कार्ड सुझाव",
      body: "एक खिलाड़ी कार्ड पर समीक्षा के लिए सुझाव है।",
    },
    showcase_render_ready: { title: "आपका रेंडर तैयार है", body: "देखने के लिए शोकेस खोलें।" },
    showcase_render_failed: { title: "एक रेंडर विफल हुआ", body: "फिर से कोशिश करने के लिए शोकेस खोलें।" },
    showcase_taken_down: {
      title: "शोकेस की एक रचना हटाई गई",
      body: "शोकेस की एक रचना हटाई गई, क्योंकि एक सहमति बदल गई।",
    },
    message_reported: {
      title: "संदेश की रिपोर्ट",
      body: "एक संदेश की समीक्षा के लिए रिपोर्ट की गई है।",
    },
    website_profile_asked: {
      title: "वेबसाइट प्रोफ़ाइल",
      body: "अकादमी पूछ रही है कि क्या आपकी प्रोफ़ाइल उसकी वेबसाइट पर दिखाई जा सकती है।",
    },
    website_quote_answered: {
      title: "वेबसाइट उद्धरण",
      body: "एक अभिभावक ने वेबसाइट पर उद्धृत करने के आपके अनुरोध का उत्तर दिया।",
    },
    video_analysis_ready: {
      title: "वीडियो विश्लेषण तैयार",
      body: "एक मैच विश्लेषण आपकी समीक्षा के लिए तैयार है।",
    },
    video_analysis_failed: {
      title: "वीडियो विश्लेषण पूरा नहीं हुआ",
      body: "विश्लेषण पूरा नहीं हो सका। फिर से कोशिश करने के लिए मैच खोलें।",
    },
    staff_photo_waiting: {
      title: "समीक्षा के लिए स्टाफ़ फ़ोटो",
      body: "एक स्टाफ़ फ़ोटो आपकी समीक्षा की प्रतीक्षा में है।",
    },
    staff_photo_approved: {
      title: "स्टाफ़ फ़ोटो स्वीकृत",
      body: "आपकी आधिकारिक स्टाफ़ फ़ोटो स्वीकृत हो गई।",
    },
    staff_photo_rejected: {
      title: "स्टाफ़ फ़ोटो स्वीकृत नहीं",
      body: "आपकी आधिकारिक स्टाफ़ फ़ोटो स्वीकृत नहीं हुई। कारण देखने और दूसरी जोड़ने के लिए अपनी प्रोफ़ाइल खोलें।",
    },
    member_recovery_requested: {
      title: "खाता पुनर्प्राप्ति का अनुरोध",
      body: "आपकी अकादमी के एक सदस्य ने अपना साइन-इन पुनर्प्राप्त करने का अनुरोध किया। प्रतीक्षा अवधि के बाद उनका दूसरा चरण हटा दिया जाएगा।",
    },
  },
  ur: {
    approval_requested: { title: "منظوری درکار", body: "ایک درخواست آپ کے فیصلے کی منتظر ہے۔" },
    expense_submitted: { title: "جائزے کے لیے خرچ", body: "اخراجات کا ایک دعویٰ آپ کا منتظر ہے۔" },
    registration_submitted: { title: "نئی رجسٹریشن", body: "ایک رجسٹریشن جائزے کی منتظر ہے۔" },
    clearance_due: { title: "کلیئرنس باقی", body: "ایک کھلاڑی کی کلیئرنس درج کرنی ہے۔" },
    incident_reported_staff: { title: "واقعے کی اطلاع", body: "رپورٹ پڑھنے کے لیے ایپ کھولیں۔" },
    approval_decided: { title: "درخواست پر فیصلہ ہو گیا", body: "فیصلہ دیکھنے کے لیے ایپ کھولیں۔" },
    expense_decided: { title: "خرچ پر فیصلہ ہو گیا", body: "فیصلہ دیکھنے کے لیے ایپ کھولیں۔" },
    expense_paid: { title: "خرچ ادا ہو گیا", body: "آپ کے اخراجات کا دعویٰ ادا کر دیا گیا۔" },
    card_suggestion_proposed: {
      title: "کارڈ کی تجویز",
      body: "ایک کھلاڑی کارڈ پر جائزے کے لیے تجویز ہے۔",
    },
    showcase_render_ready: { title: "آپ کا رینڈر تیار ہے", body: "دیکھنے کے لیے شوکیس کھولیں۔" },
    showcase_render_failed: {
      title: "ایک رینڈر ناکام ہوا",
      body: "دوبارہ کوشش کے لیے شوکیس کھولیں۔",
    },
    showcase_taken_down: {
      title: "شوکیس کی ایک تخلیق ہٹا دی گئی",
      body: "شوکیس کی ایک تخلیق ہٹا دی گئی کیونکہ ایک رضامندی بدل گئی۔",
    },
    message_reported: { title: "پیغام کی رپورٹ", body: "ایک پیغام جائزے کے لیے رپورٹ کیا گیا ہے۔" },
    website_profile_asked: {
      title: "ویب سائٹ پروفائل",
      body: "اکیڈمی پوچھ رہی ہے کہ کیا آپ کی پروفائل اس کی ویب سائٹ پر دکھائی جا سکتی ہے۔",
    },
    website_quote_answered: {
      title: "ویب سائٹ اقتباس",
      body: "ایک سرپرست نے ویب سائٹ پر ان کی بات نقل کرنے کی آپ کی درخواست کا جواب دیا۔",
    },
    video_analysis_ready: {
      title: "ویڈیو تجزیہ تیار",
      body: "ایک میچ کا تجزیہ آپ کے جائزے کے لیے تیار ہے۔",
    },
    video_analysis_failed: {
      title: "ویڈیو تجزیہ مکمل نہیں ہوا",
      body: "تجزیہ مکمل نہیں ہو سکا۔ دوبارہ کوشش کے لیے میچ کھولیں۔",
    },
    staff_photo_waiting: {
      title: "جائزے کے لیے عملے کی تصویر",
      body: "عملے کی ایک تصویر آپ کے جائزے کی منتظر ہے۔",
    },
    staff_photo_approved: {
      title: "عملے کی تصویر منظور",
      body: "آپ کی سرکاری عملے کی تصویر منظور ہو گئی۔",
    },
    staff_photo_rejected: {
      title: "عملے کی تصویر منظور نہیں ہوئی",
      body: "آپ کی سرکاری تصویر منظور نہیں ہوئی۔ وجہ دیکھنے اور دوسری تصویر شامل کرنے کے لیے اپنی پروفائل کھولیں۔",
    },
    member_recovery_requested: {
      title: "اکاؤنٹ کی بحالی کی درخواست",
      body: "آپ کی اکیڈمی کے ایک رکن نے اپنا سائن اِن بحال کرنے کی درخواست کی۔ انتظار کی مدت کے بعد ان کا دوسرا مرحلہ ہٹا دیا جائے گا۔",
    },
  },
  bn: {
    approval_requested: { title: "অনুমোদন প্রয়োজন", body: "একটি অনুরোধ আপনার সিদ্ধান্তের অপেক্ষায়।" },
    expense_submitted: { title: "পর্যালোচনার জন্য খরচ", body: "একটি খরচের দাবি আপনার অপেক্ষায়।" },
    registration_submitted: { title: "নতুন নিবন্ধন", body: "একটি নিবন্ধন পর্যালোচনার অপেক্ষায়।" },
    clearance_due: {
      title: "ক্লিয়ারেন্স বাকি",
      body: "একজন খেলোয়াড়ের ক্লিয়ারেন্স নথিভুক্ত করতে হবে।",
    },
    incident_reported_staff: { title: "ঘটনার রিপোর্ট", body: "রিপোর্টটি পড়তে অ্যাপ খুলুন।" },
    approval_decided: { title: "অনুরোধের সিদ্ধান্ত হয়েছে", body: "সিদ্ধান্ত দেখতে অ্যাপ খুলুন।" },
    expense_decided: { title: "খরচের সিদ্ধান্ত হয়েছে", body: "সিদ্ধান্ত দেখতে অ্যাপ খুলুন।" },
    expense_paid: { title: "খরচ পরিশোধ হয়েছে", body: "আপনার খরচের দাবি পরিশোধ করা হয়েছে।" },
    card_suggestion_proposed: {
      title: "কার্ডের পরামর্শ",
      body: "একটি প্লেয়ার কার্ডে পর্যালোচনার জন্য পরামর্শ আছে।",
    },
    showcase_render_ready: { title: "আপনার রেন্ডার প্রস্তুত", body: "দেখতে শোকেস খুলুন।" },
    showcase_render_failed: { title: "একটি রেন্ডার ব্যর্থ হয়েছে", body: "আবার চেষ্টা করতে শোকেস খুলুন।" },
    showcase_taken_down: {
      title: "শোকেসের একটি কাজ সরানো হয়েছে",
      body: "একটি সম্মতি বদলেছে বলে শোকেসের একটি কাজ সরানো হয়েছে।",
    },
    message_reported: {
      title: "বার্তা রিপোর্ট করা হয়েছে",
      body: "পর্যালোচনার জন্য একটি বার্তা রিপোর্ট করা হয়েছে।",
    },
    website_profile_asked: {
      title: "ওয়েবসাইট প্রোফাইল",
      body: "একাডেমি জানতে চায় আপনার প্রোফাইল তাদের ওয়েবসাইটে দেখানো যাবে কি না।",
    },
    website_quote_answered: {
      title: "ওয়েবসাইটের উদ্ধৃতি",
      body: "ওয়েবসাইটে উদ্ধৃত করার আপনার অনুরোধে একজন অভিভাবক উত্তর দিয়েছেন।",
    },
    video_analysis_ready: {
      title: "ভিডিও বিশ্লেষণ প্রস্তুত",
      body: "একটি ম্যাচ বিশ্লেষণ আপনার পর্যালোচনার জন্য প্রস্তুত।",
    },
    video_analysis_failed: {
      title: "ভিডিও বিশ্লেষণ শেষ হয়নি",
      body: "বিশ্লেষণ শেষ করা যায়নি। আবার চেষ্টা করতে ম্যাচটি খুলুন।",
    },
    staff_photo_waiting: {
      title: "পর্যালোচনার জন্য স্টাফ ছবি",
      body: "একটি স্টাফ ছবি আপনার পর্যালোচনার অপেক্ষায়।",
    },
    staff_photo_approved: {
      title: "স্টাফ ছবি অনুমোদিত",
      body: "আপনার অফিসিয়াল স্টাফ ছবি অনুমোদিত হয়েছে।",
    },
    staff_photo_rejected: {
      title: "স্টাফ ছবি অনুমোদিত হয়নি",
      body: "আপনার অফিসিয়াল স্টাফ ছবি অনুমোদিত হয়নি। কারণ দেখতে ও অন্য ছবি যোগ করতে আপনার প্রোফাইল খুলুন।",
    },
    member_recovery_requested: {
      title: "অ্যাকাউন্ট পুনরুদ্ধারের অনুরোধ",
      body: "আপনার একাডেমির একজন সদস্য তাদের সাইন-ইন পুনরুদ্ধারের অনুরোধ করেছেন। অপেক্ষার সময় শেষে তাদের দ্বিতীয় ধাপটি সরিয়ে দেওয়া হবে।",
    },
  },
  ml: {
    approval_requested: {
      title: "അംഗീകാരം ആവശ്യമാണ്",
      body: "ഒരു അഭ്യർത്ഥന നിങ്ങളുടെ തീരുമാനത്തിനായി കാത്തിരിക്കുന്നു.",
    },
    expense_submitted: {
      title: "പരിശോധിക്കേണ്ട ചെലവ്",
      body: "ഒരു ചെലവ് ക്ലെയിം നിങ്ങൾക്കായി കാത്തിരിക്കുന്നു.",
    },
    registration_submitted: {
      title: "പുതിയ രജിസ്ട്രേഷൻ",
      body: "ഒരു രജിസ്ട്രേഷൻ പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു.",
    },
    clearance_due: {
      title: "ക്ലിയറൻസ് ബാക്കി",
      body: "ഒരു കായികതാരത്തിന്റെ ക്ലിയറൻസ് രേഖപ്പെടുത്തണം.",
    },
    incident_reported_staff: {
      title: "സംഭവം റിപ്പോർട്ട് ചെയ്തു",
      body: "റിപ്പോർട്ട് വായിക്കാൻ ആപ്പ് തുറക്കുക.",
    },
    approval_decided: {
      title: "അഭ്യർത്ഥനയിൽ തീരുമാനമായി",
      body: "തീരുമാനം കാണാൻ ആപ്പ് തുറക്കുക.",
    },
    expense_decided: { title: "ചെലവിൽ തീരുമാനമായി", body: "തീരുമാനം കാണാൻ ആപ്പ് തുറക്കുക." },
    expense_paid: { title: "ചെലവ് നൽകി", body: "നിങ്ങളുടെ ചെലവ് ക്ലെയിം തുക നൽകി." },
    card_suggestion_proposed: {
      title: "കാർഡ് നിർദ്ദേശം",
      body: "ഒരു പ്ലെയർ കാർഡിൽ പരിശോധിക്കാൻ ഒരു നിർദ്ദേശമുണ്ട്.",
    },
    showcase_render_ready: { title: "നിങ്ങളുടെ റെൻഡർ തയ്യാർ", body: "കാണാൻ ഷോകേസ് തുറക്കുക." },
    showcase_render_failed: { title: "ഒരു റെൻഡർ പരാജയപ്പെട്ടു", body: "വീണ്ടും ശ്രമിക്കാൻ ഷോകേസ് തുറക്കുക." },
    showcase_taken_down: {
      title: "ഷോകേസിലെ ഒരു സൃഷ്ടി നീക്കം ചെയ്തു",
      body: "ഒരു സമ്മതം മാറിയതിനാൽ ഷോകേസിലെ ഒരു സൃഷ്ടി നീക്കം ചെയ്തു.",
    },
    message_reported: {
      title: "സന്ദേശം റിപ്പോർട്ട് ചെയ്തു",
      body: "പരിശോധനയ്ക്കായി ഒരു സന്ദേശം റിപ്പോർട്ട് ചെയ്തു.",
    },
    website_profile_asked: {
      title: "വെബ്സൈറ്റ് പ്രൊഫൈൽ",
      body: "നിങ്ങളുടെ പ്രൊഫൈൽ വെബ്സൈറ്റിൽ കാണിക്കാമോ എന്ന് അക്കാദമി ചോദിക്കുന്നു.",
    },
    website_quote_answered: {
      title: "വെബ്സൈറ്റ് ഉദ്ധരണി",
      body: "വെബ്സൈറ്റിൽ ഉദ്ധരിക്കാനുള്ള നിങ്ങളുടെ അഭ്യർത്ഥനയ്ക്ക് ഒരു രക്ഷിതാവ് മറുപടി നൽകി.",
    },
    video_analysis_ready: {
      title: "വീഡിയോ വിശകലനം തയ്യാർ",
      body: "ഒരു മത്സര വിശകലനം നിങ്ങളുടെ പരിശോധനയ്ക്ക് തയ്യാറാണ്.",
    },
    video_analysis_failed: {
      title: "വീഡിയോ വിശകലനം പൂർത്തിയായില്ല",
      body: "വിശകലനം പൂർത്തിയാക്കാനായില്ല. വീണ്ടും ശ്രമിക്കാൻ മത്സരം തുറക്കുക.",
    },
    staff_photo_waiting: {
      title: "പരിശോധിക്കേണ്ട സ്റ്റാഫ് ഫോട്ടോ",
      body: "ഒരു സ്റ്റാഫ് ഫോട്ടോ നിങ്ങളുടെ പരിശോധനയ്ക്കായി കാത്തിരിക്കുന്നു.",
    },
    staff_photo_approved: {
      title: "സ്റ്റാഫ് ഫോട്ടോ അംഗീകരിച്ചു",
      body: "നിങ്ങളുടെ ഔദ്യോഗിക സ്റ്റാഫ് ഫോട്ടോ അംഗീകരിച്ചു.",
    },
    staff_photo_rejected: {
      title: "സ്റ്റാഫ് ഫോട്ടോ അംഗീകരിച്ചില്ല",
      body: "നിങ്ങളുടെ ഔദ്യോഗിക സ്റ്റാഫ് ഫോട്ടോ അംഗീകരിച്ചില്ല. കാരണം കാണാനും മറ്റൊന്ന് ചേർക്കാനും പ്രൊഫൈൽ തുറക്കുക.",
    },
    member_recovery_requested: {
      title: "അക്കൗണ്ട് വീണ്ടെടുക്കൽ അഭ്യർത്ഥന",
      body: "നിങ്ങളുടെ അക്കാദമിയിലെ ഒരു അംഗം സൈൻ-ഇൻ വീണ്ടെടുക്കാൻ അഭ്യർത്ഥിച്ചു. കാത്തിരിപ്പ് കാലയളവിനു ശേഷം അവരുടെ രണ്ടാം ഘട്ടം നീക്കം ചെയ്യും.",
    },
  },
  fil: {
    approval_requested: {
      title: "Kailangan ng pag-apruba",
      body: "May request na naghihintay sa iyong desisyon.",
    },
    expense_submitted: {
      title: "Gastos na susuriin",
      body: "May expense claim na naghihintay sa iyo.",
    },
    registration_submitted: {
      title: "Bagong registration",
      body: "May registration na naghihintay ng pagsusuri.",
    },
    clearance_due: {
      title: "Kailangan ng clearance",
      body: "Kailangang itala ang clearance ng isang atleta.",
    },
    incident_reported_staff: {
      title: "May iniulat na insidente",
      body: "Buksan ang app para basahin ang ulat.",
    },
    approval_decided: {
      title: "May desisyon na sa request",
      body: "Buksan ang app para makita ang desisyon.",
    },
    expense_decided: {
      title: "May desisyon na sa gastos",
      body: "Buksan ang app para makita ang desisyon.",
    },
    expense_paid: { title: "Nabayaran ang gastos", body: "Nabayaran na ang iyong expense claim." },
    card_suggestion_proposed: {
      title: "Mungkahi para sa card",
      body: "May mungkahi sa isang player card na susuriin.",
    },
    showcase_render_ready: {
      title: "Handa na ang iyong render",
      body: "Buksan ang Showcase para makita ito.",
    },
    showcase_render_failed: {
      title: "Nabigo ang isang render",
      body: "Buksan ang Showcase para subukan ulit.",
    },
    showcase_taken_down: {
      title: "Inalis ang isang piyesa sa Showcase",
      body: "Inalis ang isang piyesa sa Showcase dahil may nagbagong pahintulot.",
    },
    message_reported: {
      title: "May iniulat na mensahe",
      body: "May mensaheng iniulat para suriin.",
    },
    website_profile_asked: {
      title: "Profile sa website",
      body: "Tinatanong ng academy kung puwedeng ipakita ang iyong profile sa website nito.",
    },
    website_quote_answered: {
      title: "Quote sa website",
      body: "Sumagot ang isang guardian sa hiling mong i-quote sila sa website.",
    },
    video_analysis_ready: {
      title: "Handa na ang video analysis",
      body: "Handa nang suriin ang isang match analysis.",
    },
    video_analysis_failed: {
      title: "Hindi natapos ang video analysis",
      body: "Hindi natapos ang analysis. Buksan ang laro para subukan ulit.",
    },
    staff_photo_waiting: {
      title: "Staff photo na susuriin",
      body: "May staff photo na naghihintay ng iyong pagsusuri.",
    },
    staff_photo_approved: {
      title: "Naaprubahan ang staff photo",
      body: "Naaprubahan na ang iyong opisyal na staff photo.",
    },
    staff_photo_rejected: {
      title: "Hindi naaprubahan ang staff photo",
      body: "Hindi naaprubahan ang iyong opisyal na staff photo. Buksan ang iyong profile para makita kung bakit at magdagdag ng iba.",
    },
    member_recovery_requested: {
      title: "Hiniling ang pag-recover ng account",
      body: "May miyembro ng iyong academy na humiling na i-recover ang kanilang sign-in. Aalisin ang kanilang pangalawang hakbang pagkatapos ng panahon ng paghihintay.",
    },
  },
  fa: {
    approval_requested: { title: "نیاز به تأیید", body: "درخواستی منتظر تصمیم شماست." },
    expense_submitted: { title: "هزینه برای بررسی", body: "یک درخواست هزینه منتظر شماست." },
    registration_submitted: { title: "ثبت‌نام جدید", body: "یک ثبت‌نام منتظر بررسی است." },
    clearance_due: { title: "مجوز لازم است", body: "باید مجوز یک ورزشکار ثبت شود." },
    incident_reported_staff: {
      title: "حادثه گزارش شد",
      body: "برای خواندن گزارش، برنامه را باز کنید.",
    },
    approval_decided: {
      title: "درباره درخواست تصمیم گرفته شد",
      body: "برای دیدن تصمیم، برنامه را باز کنید.",
    },
    expense_decided: {
      title: "درباره هزینه تصمیم گرفته شد",
      body: "برای دیدن تصمیم، برنامه را باز کنید.",
    },
    expense_paid: { title: "هزینه پرداخت شد", body: "درخواست هزینهٔ شما پرداخت شد." },
    card_suggestion_proposed: {
      title: "پیشنهاد برای کارت",
      body: "برای کارت یک بازیکن پیشنهادی برای بررسی هست.",
    },
    showcase_render_ready: {
      title: "رندر شما آماده است",
      body: "برای دیدن آن، ویترین را باز کنید.",
    },
    showcase_render_failed: {
      title: "یک رندر انجام نشد",
      body: "برای تلاش دوباره، ویترین را باز کنید.",
    },
    showcase_taken_down: {
      title: "اثری از ویترین برداشته شد",
      body: "اثری از ویترین برداشته شد، چون یک رضایت تغییر کرد.",
    },
    message_reported: { title: "پیام گزارش شد", body: "پیامی برای بررسی گزارش شده است." },
    website_profile_asked: {
      title: "نمایه در وب‌سایت",
      body: "آکادمی می‌پرسد آیا نمایهٔ شما می‌تواند در وب‌سایتش نمایش داده شود.",
    },
    website_quote_answered: {
      title: "نقل‌قول در وب‌سایت",
      body: "یکی از والدین به درخواست شما برای نقل سخنش در وب‌سایت پاسخ داد.",
    },
    video_analysis_ready: {
      title: "تحلیل ویدیو آماده است",
      body: "تحلیل یک مسابقه برای بررسی شما آماده است.",
    },
    video_analysis_failed: {
      title: "تحلیل ویدیو کامل نشد",
      body: "تحلیل کامل نشد. برای تلاش دوباره، مسابقه را باز کنید.",
    },
    staff_photo_waiting: {
      title: "عکس کارکنان برای بررسی",
      body: "یک عکس کارکنان منتظر بررسی شماست.",
    },
    staff_photo_approved: {
      title: "عکس کارکنان تأیید شد",
      body: "عکس رسمی شما به‌عنوان عضو کارکنان تأیید شد.",
    },
    staff_photo_rejected: {
      title: "عکس کارکنان تأیید نشد",
      body: "عکس رسمی شما تأیید نشد. برای دیدن دلیل و افزودن عکس دیگر، نمایهٔ خود را باز کنید.",
    },
    member_recovery_requested: {
      title: "درخواست بازیابی حساب",
      body: "یکی از اعضای آکادمی شما درخواست بازیابی ورود خود را داده است. مرحلهٔ دوم او پس از دورهٔ انتظار حذف می‌شود.",
    },
  },
  "zh-Hans": {
    approval_requested: { title: "需要审批", body: "有一项请求等待您决定。" },
    expense_submitted: { title: "待审核的费用", body: "有一笔费用报销等待您处理。" },
    registration_submitted: { title: "新报名", body: "有一份报名等待审核。" },
    clearance_due: { title: "需登记许可", body: "需要为一名运动员登记许可。" },
    incident_reported_staff: { title: "有事故报告", body: "打开应用阅读报告。" },
    approval_decided: { title: "请求已有决定", body: "打开应用查看决定。" },
    expense_decided: { title: "费用已有决定", body: "打开应用查看决定。" },
    expense_paid: { title: "费用已支付", body: "您的费用报销已支付。" },
    card_suggestion_proposed: { title: "球员卡建议", body: "有一张球员卡的建议待审核。" },
    showcase_render_ready: { title: "您的渲染已完成", body: "打开 Showcase 查看。" },
    showcase_render_failed: { title: "有一项渲染失败", body: "打开 Showcase 重试。" },
    showcase_taken_down: {
      title: "一件 Showcase 作品已下架",
      body: "因一项同意发生变更，一件 Showcase 作品已下架。",
    },
    message_reported: { title: "消息被举报", body: "有一条消息被举报，待审核。" },
    website_profile_asked: { title: "网站简介", body: "学院询问能否在其网站上展示您的简介。" },
    website_quote_answered: {
      title: "网站引用",
      body: "一位家长回复了您在网站上引用其话语的请求。",
    },
    video_analysis_ready: { title: "视频分析已就绪", body: "一场比赛的分析已可供您审核。" },
    video_analysis_failed: { title: "视频分析未完成", body: "分析未能完成。打开比赛重试。" },
    staff_photo_waiting: { title: "待审核的员工照片", body: "有一张员工照片等待您审核。" },
    staff_photo_approved: { title: "员工照片已通过", body: "您的正式员工照片已通过审核。" },
    staff_photo_rejected: {
      title: "员工照片未通过",
      body: "您的正式员工照片未通过审核。打开个人资料查看原因并添加另一张。",
    },
    member_recovery_requested: {
      title: "已申请恢复账户",
      body: "您学院的一名成员申请恢复其登录。等待期结束后，其第二步验证将被移除。",
    },
  },
  fr: {
    approval_requested: {
      title: "Approbation requise",
      body: "Une demande attend votre décision.",
    },
    expense_submitted: { title: "Dépense à examiner", body: "Une note de frais vous attend." },
    registration_submitted: {
      title: "Nouvelle inscription",
      body: "Une inscription attend d'être examinée.",
    },
    clearance_due: {
      title: "Autorisation à enregistrer",
      body: "L'autorisation d'un athlète doit être enregistrée.",
    },
    incident_reported_staff: {
      title: "Incident signalé",
      body: "Ouvrez l'application pour lire le rapport.",
    },
    approval_decided: {
      title: "Demande traitée",
      body: "Ouvrez l'application pour voir la décision.",
    },
    expense_decided: {
      title: "Dépense traitée",
      body: "Ouvrez l'application pour voir la décision.",
    },
    expense_paid: { title: "Dépense remboursée", body: "Votre note de frais a été remboursée." },
    card_suggestion_proposed: {
      title: "Suggestion de carte",
      body: "Une carte joueur a une suggestion à examiner.",
    },
    showcase_render_ready: { title: "Votre rendu est prêt", body: "Ouvrez Showcase pour le voir." },
    showcase_render_failed: { title: "Un rendu a échoué", body: "Ouvrez Showcase pour réessayer." },
    showcase_taken_down: {
      title: "Une création Showcase a été retirée",
      body: "Une création Showcase a été retirée car un consentement a changé.",
    },
    message_reported: { title: "Message signalé", body: "Un message a été signalé pour examen." },
    website_profile_asked: {
      title: "Profil sur le site",
      body: "L'académie demande si votre profil peut être affiché sur son site web.",
    },
    website_quote_answered: {
      title: "Citation sur le site",
      body: "Un parent a répondu à votre demande de le citer sur le site web.",
    },
    video_analysis_ready: {
      title: "Analyse vidéo prête",
      body: "Une analyse de match est prête à être examinée.",
    },
    video_analysis_failed: {
      title: "Analyse vidéo inachevée",
      body: "L'analyse n'a pas pu aboutir. Ouvrez le match pour réessayer.",
    },
    staff_photo_waiting: {
      title: "Photo du personnel à examiner",
      body: "Une photo du personnel attend votre examen.",
    },
    staff_photo_approved: {
      title: "Photo du personnel approuvée",
      body: "Votre photo officielle a été approuvée.",
    },
    staff_photo_rejected: {
      title: "Photo du personnel refusée",
      body: "Votre photo officielle n'a pas été approuvée. Ouvrez votre profil pour en voir la raison et en ajouter une autre.",
    },
    member_recovery_requested: {
      title: "Récupération de compte demandée",
      body: "Un membre de votre académie a demandé à récupérer sa connexion. Sa deuxième étape est supprimée après le délai d'attente.",
    },
  },
  es: {
    approval_requested: {
      title: "Se necesita aprobación",
      body: "Una solicitud espera su decisión.",
    },
    expense_submitted: { title: "Gasto por revisar", body: "Una solicitud de gasto le espera." },
    registration_submitted: {
      title: "Nueva inscripción",
      body: "Una inscripción espera revisión.",
    },
    clearance_due: {
      title: "Autorización pendiente",
      body: "Hay que registrar la autorización de un deportista.",
    },
    incident_reported_staff: {
      title: "Incidente notificado",
      body: "Abra la app para leer el informe.",
    },
    approval_decided: { title: "Solicitud resuelta", body: "Abra la app para ver la decisión." },
    expense_decided: { title: "Gasto resuelto", body: "Abra la app para ver la decisión." },
    expense_paid: { title: "Gasto pagado", body: "Su solicitud de gasto se ha pagado." },
    card_suggestion_proposed: {
      title: "Sugerencia para la ficha",
      body: "Una ficha de jugador tiene una sugerencia por revisar.",
    },
    showcase_render_ready: {
      title: "Su renderizado está listo",
      body: "Abra Showcase para verlo.",
    },
    showcase_render_failed: {
      title: "Un renderizado falló",
      body: "Abra Showcase para intentarlo de nuevo.",
    },
    showcase_taken_down: {
      title: "Se retiró una pieza de Showcase",
      body: "Se retiró una pieza de Showcase porque cambió un consentimiento.",
    },
    message_reported: {
      title: "Mensaje denunciado",
      body: "Se denunció un mensaje para su revisión.",
    },
    website_profile_asked: {
      title: "Perfil en la web",
      body: "La academia pregunta si su perfil puede mostrarse en su sitio web.",
    },
    website_quote_answered: {
      title: "Cita en la web",
      body: "Un tutor respondió a su solicitud de citarlo en el sitio web.",
    },
    video_analysis_ready: {
      title: "Análisis de vídeo listo",
      body: "Un análisis de partido está listo para su revisión.",
    },
    video_analysis_failed: {
      title: "Análisis de vídeo sin terminar",
      body: "El análisis no pudo terminar. Abra el partido para intentarlo de nuevo.",
    },
    staff_photo_waiting: {
      title: "Foto de personal por revisar",
      body: "Una foto de personal espera su revisión.",
    },
    staff_photo_approved: {
      title: "Foto de personal aprobada",
      body: "Su foto oficial de personal fue aprobada.",
    },
    staff_photo_rejected: {
      title: "Foto de personal no aprobada",
      body: "Su foto oficial de personal no fue aprobada. Abra su perfil para ver el motivo y añadir otra.",
    },
    member_recovery_requested: {
      title: "Recuperación de cuenta solicitada",
      body: "Un miembro de su academia pidió recuperar su inicio de sesión. Su segundo paso se elimina tras el periodo de espera.",
    },
  },
  "pt-BR": {
    approval_requested: {
      title: "Aprovação necessária",
      body: "Uma solicitação aguarda sua decisão.",
    },
    expense_submitted: {
      title: "Despesa para revisar",
      body: "Um pedido de reembolso de despesa aguarda você.",
    },
    registration_submitted: { title: "Nova inscrição", body: "Uma inscrição aguarda revisão." },
    clearance_due: {
      title: "Liberação pendente",
      body: "É preciso registrar a liberação de um atleta.",
    },
    incident_reported_staff: {
      title: "Incidente relatado",
      body: "Abra o app para ler o relatório.",
    },
    approval_decided: { title: "Solicitação decidida", body: "Abra o app para ver a decisão." },
    expense_decided: { title: "Despesa decidida", body: "Abra o app para ver a decisão." },
    expense_paid: { title: "Despesa paga", body: "Seu pedido de reembolso de despesa foi pago." },
    card_suggestion_proposed: {
      title: "Sugestão para o card",
      body: "Um card de jogador tem uma sugestão para revisar.",
    },
    showcase_render_ready: {
      title: "Sua renderização está pronta",
      body: "Abra o Showcase para ver.",
    },
    showcase_render_failed: {
      title: "Uma renderização falhou",
      body: "Abra o Showcase para tentar de novo.",
    },
    showcase_taken_down: {
      title: "Uma peça do Showcase foi retirada",
      body: "Uma peça do Showcase foi retirada porque um consentimento mudou.",
    },
    message_reported: {
      title: "Mensagem denunciada",
      body: "Uma mensagem foi denunciada para revisão.",
    },
    website_profile_asked: {
      title: "Perfil no site",
      body: "A academia pergunta se seu perfil pode aparecer no site dela.",
    },
    website_quote_answered: {
      title: "Citação no site",
      body: "Um responsável respondeu ao seu pedido para citá-lo no site.",
    },
    video_analysis_ready: {
      title: "Análise de vídeo pronta",
      body: "Uma análise de partida está pronta para sua revisão.",
    },
    video_analysis_failed: {
      title: "Análise de vídeo não concluída",
      body: "Não foi possível concluir a análise. Abra a partida para tentar de novo.",
    },
    staff_photo_waiting: {
      title: "Foto de equipe para revisar",
      body: "Uma foto de equipe aguarda sua revisão.",
    },
    staff_photo_approved: {
      title: "Foto de equipe aprovada",
      body: "Sua foto oficial de equipe foi aprovada.",
    },
    staff_photo_rejected: {
      title: "Foto de equipe não aprovada",
      body: "Sua foto oficial de equipe não foi aprovada. Abra seu perfil para ver o motivo e enviar outra.",
    },
    member_recovery_requested: {
      title: "Recuperação de conta solicitada",
      body: "Um membro da sua academia pediu para recuperar o acesso. A segunda etapa dele é removida após o período de espera.",
    },
  },
  de: {
    approval_requested: {
      title: "Freigabe erforderlich",
      body: "Eine Anfrage wartet auf Ihre Entscheidung.",
    },
    expense_submitted: {
      title: "Ausgabe zu prüfen",
      body: "Eine Spesenabrechnung wartet auf Sie.",
    },
    registration_submitted: { title: "Neue Anmeldung", body: "Eine Anmeldung wartet auf Prüfung." },
    clearance_due: {
      title: "Freigabe fällig",
      body: "Die Freigabe eines Athleten muss erfasst werden.",
    },
    incident_reported_staff: {
      title: "Vorfall gemeldet",
      body: "Öffnen Sie die App, um den Bericht zu lesen.",
    },
    approval_decided: {
      title: "Anfrage entschieden",
      body: "Öffnen Sie die App, um die Entscheidung zu sehen.",
    },
    expense_decided: {
      title: "Ausgabe entschieden",
      body: "Öffnen Sie die App, um die Entscheidung zu sehen.",
    },
    expense_paid: { title: "Ausgabe erstattet", body: "Ihre Spesenabrechnung wurde ausgezahlt." },
    card_suggestion_proposed: {
      title: "Vorschlag zur Spielerkarte",
      body: "Für eine Spielerkarte liegt ein Vorschlag zur Prüfung vor.",
    },
    showcase_render_ready: {
      title: "Ihr Rendering ist fertig",
      body: "Öffnen Sie Showcase, um es anzusehen.",
    },
    showcase_render_failed: {
      title: "Ein Rendering ist fehlgeschlagen",
      body: "Öffnen Sie Showcase, um es erneut zu versuchen.",
    },
    showcase_taken_down: {
      title: "Ein Showcase-Beitrag wurde entfernt",
      body: "Ein Showcase-Beitrag wurde entfernt, weil sich eine Einwilligung geändert hat.",
    },
    message_reported: {
      title: "Nachricht gemeldet",
      body: "Eine Nachricht wurde zur Prüfung gemeldet.",
    },
    website_profile_asked: {
      title: "Profil auf der Website",
      body: "Die Akademie fragt, ob Ihr Profil auf ihrer Website gezeigt werden darf.",
    },
    website_quote_answered: {
      title: "Zitat auf der Website",
      body: "Ein Elternteil hat auf Ihre Bitte geantwortet, es auf der Website zu zitieren.",
    },
    video_analysis_ready: {
      title: "Videoanalyse fertig",
      body: "Eine Spielanalyse ist bereit zur Prüfung.",
    },
    video_analysis_failed: {
      title: "Videoanalyse nicht abgeschlossen",
      body: "Die Analyse konnte nicht abgeschlossen werden. Öffnen Sie das Spiel, um es erneut zu versuchen.",
    },
    staff_photo_waiting: {
      title: "Mitarbeiterfoto zu prüfen",
      body: "Ein Mitarbeiterfoto wartet auf Ihre Prüfung.",
    },
    staff_photo_approved: {
      title: "Mitarbeiterfoto freigegeben",
      body: "Ihr offizielles Mitarbeiterfoto wurde freigegeben.",
    },
    staff_photo_rejected: {
      title: "Mitarbeiterfoto nicht freigegeben",
      body: "Ihr offizielles Mitarbeiterfoto wurde nicht freigegeben. Öffnen Sie Ihr Profil, um den Grund zu sehen und ein anderes hinzuzufügen.",
    },
    member_recovery_requested: {
      title: "Kontowiederherstellung angefordert",
      body: "Ein Mitglied Ihrer Akademie hat die Wiederherstellung seiner Anmeldung angefordert. Sein zweiter Schritt wird nach der Wartezeit entfernt.",
    },
  },
  tr: {
    approval_requested: { title: "Onay gerekiyor", body: "Bir talep kararınızı bekliyor." },
    expense_submitted: { title: "İncelenecek gider", body: "Bir gider talebi sizi bekliyor." },
    registration_submitted: { title: "Yeni kayıt", body: "Bir kayıt incelenmeyi bekliyor." },
    clearance_due: {
      title: "İzin kaydı gerekiyor",
      body: "Bir sporcunun izninin kaydedilmesi gerekiyor.",
    },
    incident_reported_staff: {
      title: "Olay bildirildi",
      body: "Raporu okumak için uygulamayı açın.",
    },
    approval_decided: {
      title: "Talep karara bağlandı",
      body: "Kararı görmek için uygulamayı açın.",
    },
    expense_decided: {
      title: "Gider karara bağlandı",
      body: "Kararı görmek için uygulamayı açın.",
    },
    expense_paid: { title: "Gider ödendi", body: "Gider talebiniz ödendi." },
    card_suggestion_proposed: {
      title: "Kart önerisi",
      body: "Bir oyuncu kartı için incelenecek bir öneri var.",
    },
    showcase_render_ready: { title: "Render'iniz hazır", body: "Görmek için Showcase'i açın." },
    showcase_render_failed: {
      title: "Bir render başarısız oldu",
      body: "Yeniden denemek için Showcase'i açın.",
    },
    showcase_taken_down: {
      title: "Bir Showcase çalışması kaldırıldı",
      body: "Bir onay değiştiği için bir Showcase çalışması kaldırıldı.",
    },
    message_reported: { title: "Mesaj bildirildi", body: "Bir mesaj inceleme için bildirildi." },
    website_profile_asked: {
      title: "Web sitesi profili",
      body: "Akademi, profilinizin web sitesinde gösterilip gösterilemeyeceğini soruyor.",
    },
    website_quote_answered: {
      title: "Web sitesi alıntısı",
      body: "Bir veli, kendisinden web sitesinde alıntı yapma isteğinizi yanıtladı.",
    },
    video_analysis_ready: {
      title: "Video analizi hazır",
      body: "Bir maç analizi incelemeniz için hazır.",
    },
    video_analysis_failed: {
      title: "Video analizi tamamlanmadı",
      body: "Analiz tamamlanamadı. Yeniden denemek için maçı açın.",
    },
    staff_photo_waiting: {
      title: "İncelenecek personel fotoğrafı",
      body: "Bir personel fotoğrafı incelemenizi bekliyor.",
    },
    staff_photo_approved: {
      title: "Personel fotoğrafı onaylandı",
      body: "Resmi personel fotoğrafınız onaylandı.",
    },
    staff_photo_rejected: {
      title: "Personel fotoğrafı onaylanmadı",
      body: "Resmi personel fotoğrafınız onaylanmadı. Nedenini görmek ve başka bir fotoğraf eklemek için profilinizi açın.",
    },
    member_recovery_requested: {
      title: "Hesap kurtarma istendi",
      body: "Akademinizden bir üye oturum açma erişimini kurtarmak istedi. İkinci adımı bekleme süresinden sonra kaldırılacak.",
    },
  },
};
