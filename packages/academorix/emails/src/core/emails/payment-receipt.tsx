import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { invoiceMarkupFor, markupList, type InvoiceFacts } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Money in: a payment received, a refund decided, or wallet credit added. Amounts arrive
 * formatted (`formatMoney` over integer minor units upstream).
 */
export interface PaymentReceiptEmailProps {
  academy: Academy;
  payerFirstName: string;
  kind: "payment" | "refund_approved" | "refund_declined" | "wallet_credit";
  amount: string;
  /**
   * A payment's money as integer minor units plus the ISO currency (`balanceMinor`: what is still
   * owed after a part payment) and the invoice's ISO due date, for the Gmail Invoice markup
   * (ACA-2874). Used for `kind: "payment"` with a `reference` only; omitted: no markup.
   */
  invoice?: InvoiceFacts | null;
  /** A part payment: what is still owed on the invoice after it (pre-formatted); null = paid in full. */
  balance?: string | null;
  /** Invoice number (payment), refund / credit reference. */
  reference?: string | null;
  athleteName?: string | null;
  /** Pre-formatted date. */
  on?: string | null;
  /** Credit reason or a refund decision note (staff-written, shown as is). */
  note?: string | null;
  url: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

type Kind = PaymentReceiptEmailProps["kind"];

const copy = bilingual({
  en: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Receipt: ${p.amount}${p.reference ? ` for ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Your refund of ${p.amount} is approved`,
      refund_declined: (p: PaymentReceiptEmailProps) => `Update on your refund of ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `${p.amount} credit added to your account`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "Receipt",
      refund_approved: "Refund",
      refund_declined: "Refund",
      wallet_credit: "Credit",
    } satisfies Record<Kind, string>,
    title: {
      payment: "Thanks — payment received",
      refund_approved: "Your refund is approved",
      refund_declined: "Your refund wasn't approved",
      wallet_credit: "Credit added to your account",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) =>
        `Hi ${n}, we've received your payment. Keep this email as your receipt.`,
      refund_approved: (n: string) =>
        `Hi ${n}, your refund is approved. It usually reaches your card within 5–10 working days.`,
      refund_declined: (n: string) =>
        `Hi ${n}, the academy reviewed your refund request and couldn't approve it. Contact them if you have questions.`,
      wallet_credit: (n: string) =>
        `Hi ${n}, credit was added to your account. It's used automatically on your next invoice.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "Amount",
    balance: "Balance left",
    reference: "Reference",
    athlete: "Athlete",
    date: "Date",
    note: "Note",
    cta: "View billing",
  },
  ar: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `إيصال: ${p.amount}${p.reference ? ` للفاتورة ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `تمت الموافقة على استرداد ${p.amount}`,
      refund_declined: (p: PaymentReceiptEmailProps) => `تحديث بشأن طلب استرداد ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `أُضيف رصيد بقيمة ${p.amount} إلى حسابك`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "إيصال",
      refund_approved: "استرداد",
      refund_declined: "استرداد",
      wallet_credit: "رصيد",
    } satisfies Record<Kind, string>,
    title: {
      payment: "شكراً — استلمنا دفعتك",
      refund_approved: "تمت الموافقة على الاسترداد",
      refund_declined: "لم تتم الموافقة على الاسترداد",
      wallet_credit: "أُضيف رصيد إلى حسابك",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) => `مرحباً ${n}، استلمنا دفعتك. احتفظ بهذه الرسالة إيصالاً.`,
      refund_approved: (n: string) =>
        `مرحباً ${n}، تمت الموافقة على الاسترداد. يصل عادةً إلى بطاقتك خلال 5 إلى 10 أيام عمل.`,
      refund_declined: (n: string) =>
        `مرحباً ${n}، راجعت الأكاديمية طلب الاسترداد ولم تتمكن من الموافقة عليه. تواصل معها إن كانت لديك أسئلة.`,
      wallet_credit: (n: string) =>
        `مرحباً ${n}، أُضيف رصيد إلى حسابك وسيُستخدم تلقائياً في فاتورتك القادمة.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "المبلغ",
    balance: "الرصيد المتبقي",
    reference: "المرجع",
    athlete: "الرياضي",
    date: "التاريخ",
    note: "ملاحظة",
    cta: "عرض الفواتير",
  },
  ru: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Квитанция: ${p.amount}${p.reference ? ` для ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Ваш возврат ${p.amount} одобрен`,
      refund_declined: (p: PaymentReceiptEmailProps) => `Обновление по вашему возврату ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `${p.amount} зачислено на ваш счёт`,
    } satisfies Record<Kind, (p: PaymentReceiptEmailProps) => string>,
    eyebrow: {
      payment: "Квитанция",
      refund_approved: "Возврат",
      refund_declined: "Возврат",
      wallet_credit: "Кредит",
    } satisfies Record<Kind, string>,
    title: {
      payment: "Спасибо — платёж получен",
      refund_approved: "Возврат одобрен",
      refund_declined: "Возврат не одобрен",
      wallet_credit: "Кредит зачислен на ваш счёт",
    } satisfies Record<Kind, string>,
    body: {
      payment: (n: string) =>
        `Привет, ${n}! Мы получили ваш платёж. Сохраните это письмо как квитанцию.`,
      refund_approved: (n: string) =>
        `Привет, ${n}! Ваш возврат одобрен. Обычно он зачисляется на вашу карту в течение 5–10 рабочих дней.`,
      refund_declined: (n: string) =>
        `Привет, ${n}! Академия рассмотрела ваш запрос на возврат и не смогла его одобрить. Свяжитесь с ней, если у вас есть вопросы.`,
      wallet_credit: (n: string) =>
        `Привет, ${n}! Кредит зачислен на ваш счёт и будет автоматически использован для следующего счёта.`,
    } satisfies Record<Kind, (n: string) => string>,
    amount: "Сумма",
    balance: "Остаток к оплате",
    reference: "Референс",
    athlete: "Спортсмен",
    date: "Дата",
    note: "Примечание",
    cta: "Открыть счета",
  },
  hi: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `रसीद: ${p.amount}${p.reference ? ` — ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `${p.amount} का आपका रिफ़ंड स्वीकृत हो गया है`,
      refund_declined: (p: PaymentReceiptEmailProps) => `${p.amount} के आपके रिफ़ंड पर अपडेट`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `आपके खाते में ${p.amount} का क्रेडिट जोड़ा गया`,
    },
    eyebrow: {
      payment: "रसीद",
      refund_approved: "रिफ़ंड",
      refund_declined: "रिफ़ंड",
      wallet_credit: "क्रेडिट",
    },
    title: {
      payment: "धन्यवाद — भुगतान मिल गया",
      refund_approved: "आपका रिफ़ंड स्वीकृत हो गया है",
      refund_declined: "आपका रिफ़ंड स्वीकृत नहीं हुआ",
      wallet_credit: "आपके खाते में क्रेडिट जोड़ा गया",
    },
    body: {
      payment: (n: string) => `नमस्ते ${n}, हमें आपका भुगतान मिल गया है। इस ईमेल को अपनी रसीद के रूप में रखें।`,
      refund_approved: (n: string) =>
        `नमस्ते ${n}, आपका रिफ़ंड स्वीकृत हो गया है। यह आमतौर पर 5–10 कार्यदिवसों में आपके कार्ड तक पहुँचता है।`,
      refund_declined: (n: string) =>
        `नमस्ते ${n}, अकादमी ने आपके रिफ़ंड अनुरोध की समीक्षा की और उसे स्वीकृत नहीं कर सकी। कोई सवाल हो तो उनसे संपर्क करें।`,
      wallet_credit: (n: string) =>
        `नमस्ते ${n}, आपके खाते में क्रेडिट जोड़ा गया है। यह आपके अगले इनवॉइस पर अपने-आप लग जाएगा।`,
    },
    amount: "राशि",
    balance: "शेष बैलेंस",
    reference: "संदर्भ",
    athlete: "खिलाड़ी",
    date: "तिथि",
    note: "नोट",
    cta: "बिलिंग देखें",
  },
  ur: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `رسید: ${p.amount}${p.reference ? ` — ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) =>
        `${p.amount} کی آپ کی رقم واپسی منظور ہو گئی ہے`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `${p.amount} کی آپ کی رقم واپسی کے بارے میں اپ ڈیٹ`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `آپ کے اکاؤنٹ میں ${p.amount} کا کریڈٹ شامل کیا گیا`,
    },
    eyebrow: {
      payment: "رسید",
      refund_approved: "رقم واپسی",
      refund_declined: "رقم واپسی",
      wallet_credit: "کریڈٹ",
    },
    title: {
      payment: "شکریہ — ادائیگی موصول ہو گئی",
      refund_approved: "آپ کی رقم واپسی منظور ہو گئی ہے",
      refund_declined: "آپ کی رقم واپسی منظور نہیں ہوئی",
      wallet_credit: "آپ کے اکاؤنٹ میں کریڈٹ شامل کیا گیا",
    },
    body: {
      payment: (n: string) =>
        `السلام علیکم ${n}، ہمیں آپ کی ادائیگی موصول ہو گئی ہے۔ اس ای میل کو اپنی رسید کے طور پر رکھیں۔`,
      refund_approved: (n: string) =>
        `السلام علیکم ${n}، آپ کی رقم واپسی منظور ہو گئی ہے۔ یہ عموماً 5–10 کاروباری دنوں میں آپ کے کارڈ تک پہنچ جاتی ہے۔`,
      refund_declined: (n: string) =>
        `السلام علیکم ${n}، اکیڈمی نے آپ کی رقم واپسی کی درخواست کا جائزہ لیا اور اسے منظور نہیں کر سکی۔ کوئی سوال ہو تو ان سے رابطہ کریں۔`,
      wallet_credit: (n: string) =>
        `السلام علیکم ${n}، آپ کے اکاؤنٹ میں کریڈٹ شامل کیا گیا ہے۔ یہ آپ کی اگلی انوائس پر خود بخود استعمال ہو گا۔`,
    },
    amount: "رقم",
    balance: "باقی بیلنس",
    reference: "حوالہ",
    athlete: "کھلاڑی",
    date: "تاریخ",
    note: "نوٹ",
    cta: "بلنگ دیکھیں",
  },
  bn: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `রসিদ: ${p.amount}${p.reference ? ` — ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `আপনার ${p.amount} রিফান্ড অনুমোদিত হয়েছে`,
      refund_declined: (p: PaymentReceiptEmailProps) => `আপনার ${p.amount} রিফান্ড সম্পর্কে আপডেট`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `আপনার অ্যাকাউন্টে ${p.amount} ক্রেডিট যোগ হয়েছে`,
    },
    eyebrow: {
      payment: "রসিদ",
      refund_approved: "রিফান্ড",
      refund_declined: "রিফান্ড",
      wallet_credit: "ক্রেডিট",
    },
    title: {
      payment: "ধন্যবাদ — পেমেন্ট পাওয়া গেছে",
      refund_approved: "আপনার রিফান্ড অনুমোদিত হয়েছে",
      refund_declined: "আপনার রিফান্ড অনুমোদিত হয়নি",
      wallet_credit: "আপনার অ্যাকাউন্টে ক্রেডিট যোগ হয়েছে",
    },
    body: {
      payment: (n: string) => `নমস্কার ${n}, আমরা আপনার পেমেন্ট পেয়েছি। এই ইমেলটি আপনার রসিদ হিসেবে রাখুন।`,
      refund_approved: (n: string) =>
        `নমস্কার ${n}, আপনার রিফান্ড অনুমোদিত হয়েছে। এটি সাধারণত 5–10 কর্মদিবসের মধ্যে আপনার কার্ডে পৌঁছায়।`,
      refund_declined: (n: string) =>
        `নমস্কার ${n}, একাডেমি আপনার রিফান্ডের অনুরোধ পর্যালোচনা করেছে এবং অনুমোদন করতে পারেনি। কোনো প্রশ্ন থাকলে তাদের সঙ্গে যোগাযোগ করুন।`,
      wallet_credit: (n: string) =>
        `নমস্কার ${n}, আপনার অ্যাকাউন্টে ক্রেডিট যোগ হয়েছে। এটি আপনার পরবর্তী ইনভয়েসে স্বয়ংক্রিয়ভাবে ব্যবহার হবে।`,
    },
    amount: "পরিমাণ",
    balance: "অবশিষ্ট ব্যালেন্স",
    reference: "রেফারেন্স",
    athlete: "খেলোয়াড়",
    date: "তারিখ",
    note: "নোট",
    cta: "বিলিং দেখুন",
  },
  ml: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `രസീത്: ${p.amount}${p.reference ? ` — ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `${p.amount} റീഫണ്ട് അംഗീകരിച്ചു`,
      refund_declined: (p: PaymentReceiptEmailProps) => `${p.amount} റീഫണ്ടിനെക്കുറിച്ചുള്ള അപ്ഡേറ്റ്`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `നിങ്ങളുടെ അക്കൗണ്ടിൽ ${p.amount} ക്രെഡിറ്റ് ചേർത്തു`,
    },
    eyebrow: {
      payment: "രസീത്",
      refund_approved: "റീഫണ്ട്",
      refund_declined: "റീഫണ്ട്",
      wallet_credit: "ക്രെഡിറ്റ്",
    },
    title: {
      payment: "നന്ദി — പേയ്മെന്റ് ലഭിച്ചു",
      refund_approved: "നിങ്ങളുടെ റീഫണ്ട് അംഗീകരിച്ചു",
      refund_declined: "നിങ്ങളുടെ റീഫണ്ട് അംഗീകരിച്ചില്ല",
      wallet_credit: "നിങ്ങളുടെ അക്കൗണ്ടിൽ ക്രെഡിറ്റ് ചേർത്തു",
    },
    body: {
      payment: (n: string) =>
        `നമസ്കാരം ${n}, നിങ്ങളുടെ പേയ്മെന്റ് ലഭിച്ചു. ഈ ഇമെയിൽ നിങ്ങളുടെ രസീതായി സൂക്ഷിക്കുക.`,
      refund_approved: (n: string) =>
        `നമസ്കാരം ${n}, നിങ്ങളുടെ റീഫണ്ട് അംഗീകരിച്ചു. ഇത് സാധാരണയായി 5–10 പ്രവൃത്തി ദിവസങ്ങൾക്കുള്ളിൽ നിങ്ങളുടെ കാർഡിൽ എത്തും.`,
      refund_declined: (n: string) =>
        `നമസ്കാരം ${n}, അക്കാദമി നിങ്ങളുടെ റീഫണ്ട് അഭ്യർത്ഥന പരിശോധിച്ചു, അത് അംഗീകരിക്കാനായില്ല. ചോദ്യങ്ങളുണ്ടെങ്കിൽ അവരെ ബന്ധപ്പെടുക.`,
      wallet_credit: (n: string) =>
        `നമസ്കാരം ${n}, നിങ്ങളുടെ അക്കൗണ്ടിൽ ക്രെഡിറ്റ് ചേർത്തു. അടുത്ത ഇൻവോയ്സിൽ ഇത് സ്വയം ഉപയോഗിക്കും.`,
    },
    amount: "തുക",
    balance: "ബാക്കി ബാലൻസ്",
    reference: "റഫറൻസ്",
    athlete: "കായികതാരം",
    date: "തീയതി",
    note: "കുറിപ്പ്",
    cta: "ബില്ലിംഗ് കാണുക",
  },
  fil: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Resibo: ${p.amount}${p.reference ? ` para sa ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) =>
        `Naaprubahan ang iyong refund na ${p.amount}`,
      refund_declined: (p: PaymentReceiptEmailProps) => `Update sa iyong refund na ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `Nadagdagan ng ${p.amount} na credit ang iyong account`,
    },
    eyebrow: {
      payment: "Resibo",
      refund_approved: "Refund",
      refund_declined: "Refund",
      wallet_credit: "Credit",
    },
    title: {
      payment: "Salamat — natanggap ang bayad",
      refund_approved: "Naaprubahan ang iyong refund",
      refund_declined: "Hindi naaprubahan ang iyong refund",
      wallet_credit: "Nadagdagan ng credit ang iyong account",
    },
    body: {
      payment: (n: string) =>
        `Kumusta, ${n}! Natanggap namin ang iyong bayad. Itago ang email na ito bilang iyong resibo.`,
      refund_approved: (n: string) =>
        `Kumusta, ${n}! Naaprubahan ang iyong refund. Karaniwan itong pumapasok sa iyong card sa loob ng 5–10 araw ng trabaho.`,
      refund_declined: (n: string) =>
        `Kumusta, ${n}! Sinuri ng academy ang iyong hiling na refund at hindi ito naaprubahan. Kontakin sila kung may tanong ka.`,
      wallet_credit: (n: string) =>
        `Kumusta, ${n}! Nadagdagan ng credit ang iyong account. Awtomatiko itong gagamitin sa susunod mong invoice.`,
    },
    amount: "Halaga",
    balance: "Natitirang balanse",
    reference: "Reference",
    athlete: "Atleta",
    date: "Petsa",
    note: "Tala",
    cta: "Tingnan ang billing",
  },
  fa: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `رسید: ${p.amount}${p.reference ? ` بابت ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `بازپرداخت ${p.amount} شما تأیید شد`,
      refund_declined: (p: PaymentReceiptEmailProps) => `خبر تازه درباره بازپرداخت ${p.amount} شما`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `${p.amount} اعتبار به حساب شما افزوده شد`,
    },
    eyebrow: {
      payment: "رسید",
      refund_approved: "بازپرداخت",
      refund_declined: "بازپرداخت",
      wallet_credit: "اعتبار",
    },
    title: {
      payment: "سپاس — پرداخت دریافت شد",
      refund_approved: "بازپرداخت شما تأیید شد",
      refund_declined: "بازپرداخت شما تأیید نشد",
      wallet_credit: "اعتبار به حساب شما افزوده شد",
    },
    body: {
      payment: (n: string) =>
        `سلام ${n}، پرداخت شما را دریافت کردیم. این ایمیل را به‌عنوان رسید نگه دارید.`,
      refund_approved: (n: string) =>
        `سلام ${n}، بازپرداخت شما تأیید شد. معمولاً ظرف 5 تا 10 روز کاری به کارت شما می‌رسد.`,
      refund_declined: (n: string) =>
        `سلام ${n}، آکادمی درخواست بازپرداخت شما را بررسی کرد و نتوانست آن را تأیید کند. اگر سؤالی دارید با آن‌ها تماس بگیرید.`,
      wallet_credit: (n: string) =>
        `سلام ${n}، اعتبار به حساب شما افزوده شد. این اعتبار به‌طور خودکار برای صورت‌حساب بعدی‌تان استفاده می‌شود.`,
    },
    amount: "مبلغ",
    balance: "مانده",
    reference: "شماره پیگیری",
    athlete: "ورزشکار",
    date: "تاریخ",
    note: "یادداشت",
    cta: "مشاهده صورت‌حساب‌ها",
  },
  "zh-Hans": {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `收据：${p.amount}${p.reference ? `（${p.reference}）` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `你的 ${p.amount} 退款已获批准`,
      refund_declined: (p: PaymentReceiptEmailProps) => `关于你的 ${p.amount} 退款的最新情况`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `你的账户已增加 ${p.amount} 余额`,
    },
    eyebrow: {
      payment: "收据",
      refund_approved: "退款",
      refund_declined: "退款",
      wallet_credit: "余额",
    },
    title: {
      payment: "谢谢——已收到付款",
      refund_approved: "你的退款已获批准",
      refund_declined: "你的退款未获批准",
      wallet_credit: "你的账户已增加余额",
    },
    body: {
      payment: (n: string) => `${n}，你好：我们已收到你的付款。请保留此邮件作为收据。`,
      refund_approved: (n: string) =>
        `${n}，你好：你的退款已获批准，通常会在 5–10 个工作日内退回到你的银行卡。`,
      refund_declined: (n: string) =>
        `${n}，你好：学院审核了你的退款申请，但未能批准。如有疑问，请联系学院。`,
      wallet_credit: (n: string) => `${n}，你好：你的账户已增加余额，将自动用于你的下一张账单。`,
    },
    amount: "金额",
    balance: "剩余余额",
    reference: "参考编号",
    athlete: "运动员",
    date: "日期",
    note: "备注",
    cta: "查看账单",
  },
  fr: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Reçu : ${p.amount}${p.reference ? ` pour ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) =>
        `Votre remboursement de ${p.amount} est accepté`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `Point sur votre remboursement de ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `${p.amount} de crédit ajoutés à votre compte`,
    },
    eyebrow: {
      payment: "Reçu",
      refund_approved: "Remboursement",
      refund_declined: "Remboursement",
      wallet_credit: "Crédit",
    },
    title: {
      payment: "Merci — paiement reçu",
      refund_approved: "Votre remboursement est accepté",
      refund_declined: "Votre remboursement n’a pas été accepté",
      wallet_credit: "Crédit ajouté à votre compte",
    },
    body: {
      payment: (n: string) =>
        `Bonjour ${n}, nous avons bien reçu votre paiement. Conservez cet e-mail comme reçu.`,
      refund_approved: (n: string) =>
        `Bonjour ${n}, votre remboursement est accepté. Il arrive généralement sur votre carte sous 5 à 10 jours ouvrés.`,
      refund_declined: (n: string) =>
        `Bonjour ${n}, l’académie a examiné votre demande de remboursement et n’a pas pu l’accepter. Contactez-la si vous avez des questions.`,
      wallet_credit: (n: string) =>
        `Bonjour ${n}, un crédit a été ajouté à votre compte. Il sera utilisé automatiquement sur votre prochaine facture.`,
    },
    amount: "Montant",
    balance: "Solde restant",
    reference: "Référence",
    athlete: "Athlète",
    date: "Date",
    note: "Note",
    cta: "Voir la facturation",
  },
  es: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Recibo: ${p.amount}${p.reference ? ` por ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Tu reembolso de ${p.amount} está aprobado`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `Novedades sobre tu reembolso de ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `Se añadieron ${p.amount} de saldo a tu cuenta`,
    },
    eyebrow: {
      payment: "Recibo",
      refund_approved: "Reembolso",
      refund_declined: "Reembolso",
      wallet_credit: "Saldo",
    },
    title: {
      payment: "Gracias, pago recibido",
      refund_approved: "Tu reembolso está aprobado",
      refund_declined: "Tu reembolso no se aprobó",
      wallet_credit: "Saldo añadido a tu cuenta",
    },
    body: {
      payment: (n: string) => `Hola, ${n}: hemos recibido tu pago. Guarda este correo como recibo.`,
      refund_approved: (n: string) =>
        `Hola, ${n}: tu reembolso está aprobado. Suele llegar a tu tarjeta en 5–10 días hábiles.`,
      refund_declined: (n: string) =>
        `Hola, ${n}: la academia revisó tu solicitud de reembolso y no pudo aprobarla. Contacta con ellos si tienes preguntas.`,
      wallet_credit: (n: string) =>
        `Hola, ${n}: se añadió saldo a tu cuenta. Se usará automáticamente en tu próxima factura.`,
    },
    amount: "Importe",
    balance: "Saldo restante",
    reference: "Referencia",
    athlete: "Deportista",
    date: "Fecha",
    note: "Nota",
    cta: "Ver facturación",
  },
  "pt-BR": {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Recibo: ${p.amount}${p.reference ? ` referente a ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `Seu reembolso de ${p.amount} foi aprovado`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `Atualização sobre seu reembolso de ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `${p.amount} de crédito adicionados à sua conta`,
    },
    eyebrow: {
      payment: "Recibo",
      refund_approved: "Reembolso",
      refund_declined: "Reembolso",
      wallet_credit: "Crédito",
    },
    title: {
      payment: "Obrigado — pagamento recebido",
      refund_approved: "Seu reembolso foi aprovado",
      refund_declined: "Seu reembolso não foi aprovado",
      wallet_credit: "Crédito adicionado à sua conta",
    },
    body: {
      payment: (n: string) => `Olá, ${n}! Recebemos seu pagamento. Guarde este e-mail como recibo.`,
      refund_approved: (n: string) =>
        `Olá, ${n}! Seu reembolso foi aprovado. Ele costuma chegar ao seu cartão em 5–10 dias úteis.`,
      refund_declined: (n: string) =>
        `Olá, ${n}! A academia analisou seu pedido de reembolso e não pôde aprová-lo. Fale com ela se tiver dúvidas.`,
      wallet_credit: (n: string) =>
        `Olá, ${n}! Um crédito foi adicionado à sua conta. Ele é usado automaticamente na sua próxima fatura.`,
    },
    amount: "Valor",
    balance: "Saldo restante",
    reference: "Referência",
    athlete: "Atleta",
    date: "Data",
    note: "Observação",
    cta: "Ver cobranças",
  },
  de: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Beleg: ${p.amount}${p.reference ? ` für ${p.reference}` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) =>
        `Ihre Erstattung über ${p.amount} ist genehmigt`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `Neuigkeiten zu Ihrer Erstattung über ${p.amount}`,
      wallet_credit: (p: PaymentReceiptEmailProps) =>
        `${p.amount} Guthaben wurde Ihrem Konto gutgeschrieben`,
    },
    eyebrow: {
      payment: "Beleg",
      refund_approved: "Erstattung",
      refund_declined: "Erstattung",
      wallet_credit: "Guthaben",
    },
    title: {
      payment: "Danke – Zahlung erhalten",
      refund_approved: "Ihre Erstattung ist genehmigt",
      refund_declined: "Ihre Erstattung wurde nicht genehmigt",
      wallet_credit: "Guthaben gutgeschrieben",
    },
    body: {
      payment: (n: string) =>
        `Hallo ${n}, wir haben Ihre Zahlung erhalten. Bewahren Sie diese E-Mail als Beleg auf.`,
      refund_approved: (n: string) =>
        `Hallo ${n}, Ihre Erstattung ist genehmigt. Sie erreicht Ihre Karte meist innerhalb von 5–10 Werktagen.`,
      refund_declined: (n: string) =>
        `Hallo ${n}, die Akademie hat Ihren Erstattungsantrag geprüft und konnte ihn nicht genehmigen. Wenden Sie sich bei Fragen an sie.`,
      wallet_credit: (n: string) =>
        `Hallo ${n}, Ihrem Konto wurde Guthaben gutgeschrieben. Es wird automatisch mit Ihrer nächsten Rechnung verrechnet.`,
    },
    amount: "Betrag",
    balance: "Restguthaben",
    reference: "Referenz",
    athlete: "Athlet",
    date: "Datum",
    note: "Notiz",
    cta: "Abrechnung ansehen",
  },
  tr: {
    subject: {
      payment: (p: PaymentReceiptEmailProps) =>
        `Makbuz: ${p.amount}${p.reference ? ` (${p.reference})` : ""}`,
      refund_approved: (p: PaymentReceiptEmailProps) => `${p.amount} tutarındaki iadeniz onaylandı`,
      refund_declined: (p: PaymentReceiptEmailProps) =>
        `${p.amount} tutarındaki iadenizle ilgili güncelleme`,
      wallet_credit: (p: PaymentReceiptEmailProps) => `Hesabınıza ${p.amount} bakiye eklendi`,
    },
    eyebrow: {
      payment: "Makbuz",
      refund_approved: "İade",
      refund_declined: "İade",
      wallet_credit: "Bakiye",
    },
    title: {
      payment: "Teşekkürler — ödeme alındı",
      refund_approved: "İadeniz onaylandı",
      refund_declined: "İadeniz onaylanmadı",
      wallet_credit: "Hesabınıza bakiye eklendi",
    },
    body: {
      payment: (n: string) =>
        `Merhaba ${n}, ödemenizi aldık. Bu e-postayı makbuzunuz olarak saklayın.`,
      refund_approved: (n: string) =>
        `Merhaba ${n}, iadeniz onaylandı. Genellikle 5–10 iş günü içinde kartınıza ulaşır.`,
      refund_declined: (n: string) =>
        `Merhaba ${n}, akademi iade talebinizi inceledi ve onaylayamadı. Sorularınız varsa akademiyle iletişime geçin.`,
      wallet_credit: (n: string) =>
        `Merhaba ${n}, hesabınıza bakiye eklendi. Bir sonraki faturanızda otomatik olarak kullanılır.`,
    },
    amount: "Tutar",
    balance: "Kalan bakiye",
    reference: "Referans",
    athlete: "Sporcu",
    date: "Tarih",
    note: "Not",
    cta: "Faturalandırmayı gör",
  },
});

export const subject = (p: PaymentReceiptEmailProps) => copy(p.locale).subject[p.kind](p);

export default function PaymentReceiptEmail(p: PaymentReceiptEmailProps) {
  const t = copy(p.locale);
  const rows: (readonly [string, string])[] = [
    [t.amount, p.amount],
    ...(p.balance ? [[t.balance, p.balance] as const] : []),
    ...(p.reference ? [[t.reference, p.reference] as const] : []),
    ...(p.athleteName ? [[t.athlete, p.athleteName] as const] : []),
    ...(p.on ? [[t.date, p.on] as const] : []),
    ...(p.note ? [[t.note, p.note] as const] : []),
  ];
  return (
    <Layout
      academy={p.academy}
      preview={subject(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{
        label: t.eyebrow[p.kind],
        tone: p.kind === "refund_declined" ? "warning" : "success",
      }}
      markup={markupList(
        p.kind === "payment" && p.reference
          ? invoiceMarkupFor(p.academy, p.reference, p.invoice, "receipt", p.url)
          : null,
      )}
    >
      <Title>{t.title[p.kind]}</Title>
      <Paragraph>{t.body[p.kind](p.payerFirstName)}</Paragraph>
      <Facts locale={p.locale} rows={rows} />
      <Cta href={p.url}>{t.cta}</Cta>
    </Layout>
  );
}

PaymentReceiptEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  kind: "payment",
  amount: "AED 450.00",
  invoice: { amountMinor: 45_000, currency: "AED", dueOn: "2026-10-01" },
  reference: "INV-2026-0142",
  athleteName: "Adam Al Mansoori",
  on: "1 Oct 2026",
  url: "https://console.academorix.com/billing",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentReceiptEmailProps;
