import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { invoiceMarkupFor, markupList, type InvoiceFacts } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

export interface PaymentFailedEmailProps {
  academy: Academy;
  payerFirstName: string;
  invoiceNumber: string;
  athleteName: string;
  /** Pre-formatted with `formatMoney`. */
  amount: string;
  /**
   * The amount due as integer minor units plus the ISO currency, and the ISO due date, for the
   * Gmail Invoice markup (ACA-2874). Omitted: the email goes out without that markup.
   */
  invoice?: InvoiceFacts | null;
  /** Provider-safe reason ("Card declined"), never raw processor output. */
  reason: string;
  /** When the membership pauses if unpaid (dunning). */
  pausesOn?: string | null;
  updateCardUrl: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PaymentFailedEmailProps) => `Action needed: payment for ${p.invoiceNumber} failed`,
    preview: (p: PaymentFailedEmailProps) => `We couldn't take ${p.amount} for ${p.invoiceNumber}`,
    mandatory:
      "Failed-payment notices are always sent so a membership is never paused without warning.",
    eyebrow: "Payment failed",
    title: "We couldn't take your payment",
    body: (p: PaymentFailedEmailProps) =>
      `Hi ${p.payerFirstName}, the payment for ${p.athleteName}'s invoice didn't go through. Nothing has changed yet — update your card or pay another way to keep the membership active.`,
    invoice: "Invoice",
    amount: "Amount",
    reason: "Reason",
    pauses: "Membership pauses on",
    cta: "Update payment",
  },
  ar: {
    subject: (p: PaymentFailedEmailProps) => `إجراء مطلوب: تعذّر دفع الفاتورة ${p.invoiceNumber}`,
    preview: (p: PaymentFailedEmailProps) => `تعذّر تحصيل ${p.amount} للفاتورة ${p.invoiceNumber}`,
    mandatory: "نرسل إشعارات تعذّر الدفع دائماً حتى لا يتوقف أي اشتراك دون تنبيه مسبق.",
    eyebrow: "تعذّر الدفع",
    title: "تعذّر تحصيل دفعتك",
    body: (p: PaymentFailedEmailProps) =>
      `مرحباً ${p.payerFirstName}، لم تكتمل دفعة فاتورة ${p.athleteName}. لم يتغير شيء بعد — حدّث بطاقتك أو ادفع بطريقة أخرى ليبقى الاشتراك فعّالاً.`,
    invoice: "الفاتورة",
    amount: "المبلغ",
    reason: "السبب",
    pauses: "يتوقف الاشتراك في",
    cta: "تحديث وسيلة الدفع",
  },
  ru: {
    subject: (p: PaymentFailedEmailProps) =>
      `Требуется действие: платёж для ${p.invoiceNumber} не прошёл`,
    preview: (p: PaymentFailedEmailProps) =>
      `Не удалось списать ${p.amount} для ${p.invoiceNumber}`,
    mandatory:
      "Уведомления о неуспешных платежах всегда отправляются, чтобы подписка не приостанавливалась без предупреждения.",
    eyebrow: "Платёж не прошёл",
    title: "Не удалось списать платёж",
    body: (p: PaymentFailedEmailProps) =>
      `Привет, ${p.payerFirstName}! Платёж для счета ${p.athleteName} не прошёл. Пока ничего не изменилось — обновите данные карты или оплатите другим способом, чтобы подписка оставалась активной.`,
    invoice: "Счёт",
    amount: "Сумма",
    reason: "Причина",
    pauses: "Подписка приостановится",
    cta: "Обновить способ оплаты",
  },
  hi: {
    subject: (p: PaymentFailedEmailProps) => `कार्रवाई ज़रूरी: ${p.invoiceNumber} का भुगतान विफल रहा`,
    preview: (p: PaymentFailedEmailProps) => `हम ${p.invoiceNumber} के लिए ${p.amount} नहीं ले सके`,
    mandatory: "विफल भुगतान की सूचनाएँ हमेशा भेजी जाती हैं, ताकि कोई सदस्यता बिना चेतावनी के न रुके।",
    eyebrow: "भुगतान विफल",
    title: "हम आपका भुगतान नहीं ले सके",
    body: (p: PaymentFailedEmailProps) =>
      `नमस्ते ${p.payerFirstName}, ${p.athleteName} के इनवॉइस का भुगतान पूरा नहीं हो सका। अभी कुछ नहीं बदला है — सदस्यता चालू रखने के लिए अपना कार्ड अपडेट करें या किसी दूसरे तरीके से भुगतान करें।`,
    invoice: "इनवॉइस",
    amount: "राशि",
    reason: "कारण",
    pauses: "सदस्यता रुकने की तिथि",
    cta: "भुगतान अपडेट करें",
  },
  ur: {
    subject: (p: PaymentFailedEmailProps) =>
      `کارروائی درکار: ${p.invoiceNumber} کی ادائیگی ناکام ہو گئی`,
    preview: (p: PaymentFailedEmailProps) =>
      `ہم ${p.invoiceNumber} کے لیے ${p.amount} وصول نہیں کر سکے`,
    mandatory: "ناکام ادائیگی کی اطلاعات ہمیشہ بھیجی جاتی ہیں تاکہ کوئی رکنیت بغیر اطلاع کے نہ رکے۔",
    eyebrow: "ادائیگی ناکام",
    title: "ہم آپ کی ادائیگی وصول نہیں کر سکے",
    body: (p: PaymentFailedEmailProps) =>
      `السلام علیکم ${p.payerFirstName}، ${p.athleteName} کی انوائس کی ادائیگی مکمل نہیں ہو سکی۔ ابھی کچھ نہیں بدلا — رکنیت فعال رکھنے کے لیے اپنا کارڈ اپ ڈیٹ کریں یا کسی اور طریقے سے ادائیگی کریں۔`,
    invoice: "انوائس",
    amount: "رقم",
    reason: "وجہ",
    pauses: "رکنیت رکنے کی تاریخ",
    cta: "ادائیگی اپ ڈیٹ کریں",
  },
  bn: {
    subject: (p: PaymentFailedEmailProps) => `পদক্ষেপ দরকার: ${p.invoiceNumber}-এর পেমেন্ট ব্যর্থ হয়েছে`,
    preview: (p: PaymentFailedEmailProps) => `আমরা ${p.invoiceNumber}-এর জন্য ${p.amount} নিতে পারিনি`,
    mandatory: "ব্যর্থ পেমেন্টের নোটিশ সবসময় পাঠানো হয়, যাতে কোনো সদস্যপদ সতর্কতা ছাড়া স্থগিত না হয়।",
    eyebrow: "পেমেন্ট ব্যর্থ",
    title: "আমরা আপনার পেমেন্ট নিতে পারিনি",
    body: (p: PaymentFailedEmailProps) =>
      `নমস্কার ${p.payerFirstName}, ${p.athleteName}-এর ইনভয়েসের পেমেন্ট সম্পন্ন হয়নি। এখনো কিছু বদলায়নি — সদস্যপদ চালু রাখতে আপনার কার্ড আপডেট করুন বা অন্যভাবে পরিশোধ করুন।`,
    invoice: "ইনভয়েস",
    amount: "পরিমাণ",
    reason: "কারণ",
    pauses: "সদস্যপদ স্থগিত হবে",
    cta: "পেমেন্ট আপডেট করুন",
  },
  ml: {
    subject: (p: PaymentFailedEmailProps) =>
      `നടപടി ആവശ്യമാണ്: ${p.invoiceNumber}-ന്റെ പേയ്മെന്റ് പരാജയപ്പെട്ടു`,
    preview: (p: PaymentFailedEmailProps) => `${p.invoiceNumber}-നായി ${p.amount} ഈടാക്കാൻ കഴിഞ്ഞില്ല`,
    mandatory: "ഒരു അംഗത്വം മുന്നറിയിപ്പില്ലാതെ നിർത്താതിരിക്കാൻ പരാജയപ്പെട്ട പേയ്മെന്റ് അറിയിപ്പുകൾ എപ്പോഴും അയയ്ക്കും.",
    eyebrow: "പേയ്മെന്റ് പരാജയപ്പെട്ടു",
    title: "നിങ്ങളുടെ പേയ്മെന്റ് സ്വീകരിക്കാനായില്ല",
    body: (p: PaymentFailedEmailProps) =>
      `നമസ്കാരം ${p.payerFirstName}, ${p.athleteName}-ന്റെ ഇൻവോയ്സിന്റെ പേയ്മെന്റ് പൂർത്തിയായില്ല. ഇതുവരെ ഒന്നും മാറിയിട്ടില്ല — അംഗത്വം സജീവമായി നിലനിർത്താൻ കാർഡ് അപ്ഡേറ്റ് ചെയ്യുക അല്ലെങ്കിൽ മറ്റൊരു രീതിയിൽ പണമടയ്ക്കുക.`,
    invoice: "ഇൻവോയ്സ്",
    amount: "തുക",
    reason: "കാരണം",
    pauses: "അംഗത്വം നിർത്തുന്ന തീയതി",
    cta: "പേയ്മെന്റ് അപ്ഡേറ്റ് ചെയ്യുക",
  },
  fil: {
    subject: (p: PaymentFailedEmailProps) =>
      `Kailangan ng aksyon: hindi pumasok ang bayad para sa ${p.invoiceNumber}`,
    preview: (p: PaymentFailedEmailProps) =>
      `Hindi namin nakuha ang ${p.amount} para sa ${p.invoiceNumber}`,
    mandatory:
      "Laging ipinapadala ang abiso ng pumalyang bayad para hindi kailanman ma-pause ang membership nang walang babala.",
    eyebrow: "Pumalya ang bayad",
    title: "Hindi namin nakuha ang iyong bayad",
    body: (p: PaymentFailedEmailProps) =>
      `Kumusta, ${p.payerFirstName}! Hindi pumasok ang bayad para sa invoice ni ${p.athleteName}. Wala pang nagbabago — i-update ang iyong card o magbayad sa ibang paraan para manatiling aktibo ang membership.`,
    invoice: "Invoice",
    amount: "Halaga",
    reason: "Dahilan",
    pauses: "Mapa-pause ang membership sa",
    cta: "I-update ang bayad",
  },
  fa: {
    subject: (p: PaymentFailedEmailProps) => `اقدام لازم: پرداخت ${p.invoiceNumber} ناموفق بود`,
    preview: (p: PaymentFailedEmailProps) =>
      `نتوانستیم ${p.amount} را برای ${p.invoiceNumber} دریافت کنیم`,
    mandatory: "اعلان‌های پرداخت ناموفق همیشه ارسال می‌شوند تا هیچ عضویتی بی‌خبر متوقف نشود.",
    eyebrow: "پرداخت ناموفق",
    title: "نتوانستیم پرداخت شما را دریافت کنیم",
    body: (p: PaymentFailedEmailProps) =>
      `سلام ${p.payerFirstName}، پرداخت صورت‌حساب ${p.athleteName} انجام نشد. هنوز چیزی تغییر نکرده است — برای فعال ماندن عضویت، کارت خود را به‌روز کنید یا از راه دیگری پرداخت کنید.`,
    invoice: "صورت‌حساب",
    amount: "مبلغ",
    reason: "دلیل",
    pauses: "تاریخ توقف عضویت",
    cta: "به‌روزرسانی پرداخت",
  },
  "zh-Hans": {
    subject: (p: PaymentFailedEmailProps) => `需要处理：${p.invoiceNumber} 付款失败`,
    preview: (p: PaymentFailedEmailProps) => `我们未能为 ${p.invoiceNumber} 收取 ${p.amount}`,
    mandatory: "付款失败通知始终会发送，确保会员资格不会在没有提醒的情况下暂停。",
    eyebrow: "付款失败",
    title: "我们未能收取你的付款",
    body: (p: PaymentFailedEmailProps) =>
      `${p.payerFirstName}，你好：${p.athleteName} 的账单付款未成功。目前尚无任何变化——请更新银行卡或改用其他方式付款，以保持会员资格有效。`,
    invoice: "账单",
    amount: "金额",
    reason: "原因",
    pauses: "会员资格暂停日期",
    cta: "更新付款方式",
  },
  fr: {
    subject: (p: PaymentFailedEmailProps) =>
      `Action requise : le paiement de ${p.invoiceNumber} a échoué`,
    preview: (p: PaymentFailedEmailProps) =>
      `Nous n’avons pas pu prélever ${p.amount} pour ${p.invoiceNumber}`,
    mandatory:
      "Les avis d’échec de paiement sont toujours envoyés, pour qu’aucune adhésion ne soit suspendue sans prévenir.",
    eyebrow: "Échec du paiement",
    title: "Nous n’avons pas pu encaisser votre paiement",
    body: (p: PaymentFailedEmailProps) =>
      `Bonjour ${p.payerFirstName}, le paiement de la facture de ${p.athleteName} n’a pas abouti. Rien n’a encore changé : mettez à jour votre carte ou payez autrement pour garder l’adhésion active.`,
    invoice: "Facture",
    amount: "Montant",
    reason: "Motif",
    pauses: "Adhésion suspendue le",
    cta: "Mettre à jour le paiement",
  },
  es: {
    subject: (p: PaymentFailedEmailProps) =>
      `Acción necesaria: falló el pago de ${p.invoiceNumber}`,
    preview: (p: PaymentFailedEmailProps) => `No pudimos cobrar ${p.amount} de ${p.invoiceNumber}`,
    mandatory:
      "Los avisos de pago fallido se envían siempre, para que una membresía nunca se pause sin aviso.",
    eyebrow: "Pago fallido",
    title: "No pudimos cobrar tu pago",
    body: (p: PaymentFailedEmailProps) =>
      `Hola, ${p.payerFirstName}: el pago de la factura de ${p.athleteName} no se completó. Aún no ha cambiado nada; actualiza tu tarjeta o paga de otra forma para mantener la membresía activa.`,
    invoice: "Factura",
    amount: "Importe",
    reason: "Motivo",
    pauses: "La membresía se pausa el",
    cta: "Actualizar el pago",
  },
  "pt-BR": {
    subject: (p: PaymentFailedEmailProps) =>
      `Ação necessária: o pagamento de ${p.invoiceNumber} falhou`,
    preview: (p: PaymentFailedEmailProps) =>
      `Não conseguimos cobrar ${p.amount} de ${p.invoiceNumber}`,
    mandatory:
      "Avisos de falha de pagamento são sempre enviados, para que uma assinatura nunca seja suspensa sem aviso.",
    eyebrow: "Falha no pagamento",
    title: "Não conseguimos processar seu pagamento",
    body: (p: PaymentFailedEmailProps) =>
      `Olá, ${p.payerFirstName}! O pagamento da fatura de ${p.athleteName} não foi concluído. Nada mudou ainda — atualize seu cartão ou pague de outra forma para manter a assinatura ativa.`,
    invoice: "Fatura",
    amount: "Valor",
    reason: "Motivo",
    pauses: "Assinatura suspensa em",
    cta: "Atualizar pagamento",
  },
  de: {
    subject: (p: PaymentFailedEmailProps) =>
      `Handlung nötig: Zahlung für ${p.invoiceNumber} fehlgeschlagen`,
    preview: (p: PaymentFailedEmailProps) =>
      `Wir konnten ${p.amount} für ${p.invoiceNumber} nicht einziehen`,
    mandatory:
      "Hinweise zu fehlgeschlagenen Zahlungen werden immer gesendet, damit keine Mitgliedschaft ohne Vorwarnung pausiert.",
    eyebrow: "Zahlung fehlgeschlagen",
    title: "Wir konnten Ihre Zahlung nicht einziehen",
    body: (p: PaymentFailedEmailProps) =>
      `Hallo ${p.payerFirstName}, die Zahlung für die Rechnung von ${p.athleteName} ist nicht durchgegangen. Noch hat sich nichts geändert – aktualisieren Sie Ihre Karte oder zahlen Sie anders, damit die Mitgliedschaft aktiv bleibt.`,
    invoice: "Rechnung",
    amount: "Betrag",
    reason: "Grund",
    pauses: "Mitgliedschaft pausiert am",
    cta: "Zahlung aktualisieren",
  },
  tr: {
    subject: (p: PaymentFailedEmailProps) =>
      `İşlem gerekiyor: ${p.invoiceNumber} ödemesi başarısız oldu`,
    preview: (p: PaymentFailedEmailProps) => `${p.invoiceNumber} için ${p.amount} tahsil edemedik`,
    mandatory:
      "Başarısız ödeme bildirimleri her zaman gönderilir; böylece hiçbir üyelik habersiz durdurulmaz.",
    eyebrow: "Ödeme başarısız",
    title: "Ödemenizi alamadık",
    body: (p: PaymentFailedEmailProps) =>
      `Merhaba ${p.payerFirstName}, ${p.athleteName} faturasının ödemesi gerçekleşmedi. Henüz hiçbir şey değişmedi — üyeliği etkin tutmak için kartınızı güncelleyin veya başka bir yolla ödeyin.`,
    invoice: "Fatura",
    amount: "Tutar",
    reason: "Neden",
    pauses: "Üyeliğin duracağı tarih",
    cta: "Ödemeyi güncelle",
  },
});

export const subject = (p: PaymentFailedEmailProps) => copy(p.locale).subject(p);

export default function PaymentFailedEmail(p: PaymentFailedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "danger" }}
      markup={markupList(
        invoiceMarkupFor(p.academy, p.invoiceNumber, p.invoice, "due", p.updateCardUrl),
      )}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.invoice, p.invoiceNumber],
          [t.amount, p.amount],
          [t.reason, p.reason],
          ...(p.pausesOn ? ([[t.pauses, p.pausesOn]] as const) : []),
        ]}
      />
      <Cta href={p.updateCardUrl}>{t.cta}</Cta>
    </Layout>
  );
}

PaymentFailedEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  invoiceNumber: "INV-2026-0142",
  athleteName: "Adam",
  amount: "AED 450.00",
  invoice: { amountMinor: 45_000, currency: "AED", dueOn: "2026-10-01" },
  reason: "Card declined",
  pausesOn: "8 Oct 2026",
  updateCardUrl: "https://console.academorix.com/pay/inv_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentFailedEmailProps;
