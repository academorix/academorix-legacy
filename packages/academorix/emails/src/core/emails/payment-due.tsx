import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { emailMarkup, invoiceMarkupFor, markupList, type InvoiceFacts } from "../components/markup";
import { bilingual, type EmailLocale } from "../i18n";

export interface PaymentDueEmailProps {
  academy: Academy;
  payerFirstName: string;
  invoiceNumber: string;
  athleteName: string;
  /** Pre-formatted with `formatMoney` (integer minor units upstream — never floats). */
  amount: string;
  dueOn: string;
  /**
   * The same amount as integer minor units plus the ISO currency, and the ISO due date, for the
   * Gmail Invoice markup (ACA-2874). Omitted: the email goes out without that markup.
   */
  invoice?: InvoiceFacts | null;
  payUrl: string;
  preferencesUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: PaymentDueEmailProps) => `Invoice ${p.invoiceNumber} is due on ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} due on ${p.dueOn}`,
    eyebrow: "Payment due",
    title: (n: string) => `Invoice ${n} is due soon`,
    body: (p: PaymentDueEmailProps) =>
      `Hi ${p.payerFirstName}, a friendly reminder that this invoice is due on ${p.dueOn}.`,
    athlete: "Athlete",
    invoice: "Invoice",
    amount: "Amount due",
    due: "Due",
    cta: (amount: string) => `Pay ${amount}`,
  },
  ar: {
    subject: (p: PaymentDueEmailProps) => `تستحق الفاتورة ${p.invoiceNumber} في ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} مستحقة في ${p.dueOn}`,
    eyebrow: "دفعة مستحقة",
    title: (n: string) => `اقترب موعد استحقاق الفاتورة ${n}`,
    body: (p: PaymentDueEmailProps) =>
      `مرحباً ${p.payerFirstName}، نذكّرك بأن موعد استحقاق هذه الفاتورة هو ${p.dueOn}.`,
    athlete: "الرياضي",
    invoice: "الفاتورة",
    amount: "المبلغ المستحق",
    due: "تاريخ الاستحقاق",
    cta: (amount: string) => `ادفع ${amount}`,
  },
  ru: {
    subject: (p: PaymentDueEmailProps) => `Счёт ${p.invoiceNumber} должен быть оплачен ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} к оплате ${p.dueOn}`,
    eyebrow: "К оплате",
    title: (n: string) => `Счёт ${n} скоро должен быть оплачен`,
    body: (p: PaymentDueEmailProps) =>
      `Привет, ${p.payerFirstName}! Напоминаем, что этот счёт должен быть оплачен ${p.dueOn}.`,
    athlete: "Спортсмен",
    invoice: "Счёт",
    amount: "Сумма к оплате",
    due: "Срок оплаты",
    cta: (amount: string) => `Оплатить ${amount}`,
  },
  hi: {
    subject: (p: PaymentDueEmailProps) => `इनवॉइस ${p.invoiceNumber} का भुगतान ${p.dueOn} तक देय है`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} देय: ${p.dueOn}`,
    eyebrow: "भुगतान देय",
    title: (n: string) => `इनवॉइस ${n} जल्द देय है`,
    body: (p: PaymentDueEmailProps) =>
      `नमस्ते ${p.payerFirstName}, याद दिला दें कि इस इनवॉइस का भुगतान ${p.dueOn} तक देय है।`,
    athlete: "खिलाड़ी",
    invoice: "इनवॉइस",
    amount: "देय राशि",
    due: "देय तिथि",
    cta: (amount: string) => `${amount} का भुगतान करें`,
  },
  ur: {
    subject: (p: PaymentDueEmailProps) =>
      `انوائس ${p.invoiceNumber} کی ادائیگی ${p.dueOn} تک واجب ہے`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} واجب الادا: ${p.dueOn}`,
    eyebrow: "ادائیگی واجب",
    title: (n: string) => `انوائس ${n} کی ادائیگی جلد واجب ہے`,
    body: (p: PaymentDueEmailProps) =>
      `السلام علیکم ${p.payerFirstName}، یاد دہانی کے لیے: اس انوائس کی ادائیگی ${p.dueOn} تک واجب ہے۔`,
    athlete: "کھلاڑی",
    invoice: "انوائس",
    amount: "واجب الادا رقم",
    due: "آخری تاریخ",
    cta: (amount: string) => `${amount} ادا کریں`,
  },
  bn: {
    subject: (p: PaymentDueEmailProps) =>
      `ইনভয়েস ${p.invoiceNumber}-এর পেমেন্টের শেষ তারিখ ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} দিতে হবে ${p.dueOn}-এর মধ্যে`,
    eyebrow: "পেমেন্ট বাকি",
    title: (n: string) => `ইনভয়েস ${n}-এর পেমেন্টের সময় ঘনিয়ে এসেছে`,
    body: (p: PaymentDueEmailProps) =>
      `নমস্কার ${p.payerFirstName}, মনে করিয়ে দিচ্ছি যে এই ইনভয়েসের পেমেন্টের শেষ তারিখ ${p.dueOn}।`,
    athlete: "খেলোয়াড়",
    invoice: "ইনভয়েস",
    amount: "পরিশোধযোগ্য পরিমাণ",
    due: "শেষ তারিখ",
    cta: (amount: string) => `${amount} পরিশোধ করুন`,
  },
  ml: {
    subject: (p: PaymentDueEmailProps) => `ഇൻവോയ്സ് ${p.invoiceNumber} അടയ്ക്കേണ്ട തീയതി ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} അടയ്ക്കേണ്ടത് ${p.dueOn}-ന്`,
    eyebrow: "പേയ്മെന്റ് അടയ്ക്കാനുണ്ട്",
    title: (n: string) => `ഇൻവോയ്സ് ${n} ഉടൻ അടയ്ക്കണം`,
    body: (p: PaymentDueEmailProps) =>
      `നമസ്കാരം ${p.payerFirstName}, ഈ ഇൻവോയ്സ് ${p.dueOn}-നകം അടയ്ക്കണമെന്ന് ഓർമ്മിപ്പിക്കുന്നു.`,
    athlete: "കായികതാരം",
    invoice: "ഇൻവോയ്സ്",
    amount: "അടയ്ക്കേണ്ട തുക",
    due: "അവസാന തീയതി",
    cta: (amount: string) => `${amount} അടയ്ക്കുക`,
  },
  fil: {
    subject: (p: PaymentDueEmailProps) =>
      `Dapat bayaran ang invoice ${p.invoiceNumber} sa ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} na babayaran sa ${p.dueOn}`,
    eyebrow: "Bayaring malapit nang due",
    title: (n: string) => `Malapit nang due ang invoice ${n}`,
    body: (p: PaymentDueEmailProps) =>
      `Kumusta, ${p.payerFirstName}! Paalala lang na dapat bayaran ang invoice na ito sa ${p.dueOn}.`,
    athlete: "Atleta",
    invoice: "Invoice",
    amount: "Halagang babayaran",
    due: "Due",
    cta: (amount: string) => `Magbayad ng ${amount}`,
  },
  fa: {
    subject: (p: PaymentDueEmailProps) => `سررسید صورت‌حساب ${p.invoiceNumber} در ${p.dueOn} است`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} با سررسید ${p.dueOn}`,
    eyebrow: "سررسید پرداخت",
    title: (n: string) => `سررسید صورت‌حساب ${n} نزدیک است`,
    body: (p: PaymentDueEmailProps) =>
      `سلام ${p.payerFirstName}، یادآوری دوستانه: سررسید این صورت‌حساب ${p.dueOn} است.`,
    athlete: "ورزشکار",
    invoice: "صورت‌حساب",
    amount: "مبلغ قابل پرداخت",
    due: "سررسید",
    cta: (amount: string) => `پرداخت ${amount}`,
  },
  "zh-Hans": {
    subject: (p: PaymentDueEmailProps) => `账单 ${p.invoiceNumber} 将于 ${p.dueOn} 到期`,
    preview: (p: PaymentDueEmailProps) => `${p.amount}，${p.dueOn} 到期`,
    eyebrow: "待付款",
    title: (n: string) => `账单 ${n} 即将到期`,
    body: (p: PaymentDueEmailProps) =>
      `${p.payerFirstName}，你好：温馨提醒，此账单将于 ${p.dueOn} 到期。`,
    athlete: "运动员",
    invoice: "账单",
    amount: "应付金额",
    due: "到期日",
    cta: (amount: string) => `支付 ${amount}`,
  },
  fr: {
    subject: (p: PaymentDueEmailProps) =>
      `La facture ${p.invoiceNumber} est à régler le ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} à régler le ${p.dueOn}`,
    eyebrow: "Paiement à venir",
    title: (n: string) => `La facture ${n} arrive à échéance`,
    body: (p: PaymentDueEmailProps) =>
      `Bonjour ${p.payerFirstName}, petit rappel : cette facture est à régler le ${p.dueOn}.`,
    athlete: "Athlète",
    invoice: "Facture",
    amount: "Montant dû",
    due: "Échéance",
    cta: (amount: string) => `Payer ${amount}`,
  },
  es: {
    subject: (p: PaymentDueEmailProps) => `La factura ${p.invoiceNumber} vence el ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} con vencimiento el ${p.dueOn}`,
    eyebrow: "Pago pendiente",
    title: (n: string) => `La factura ${n} vence pronto`,
    body: (p: PaymentDueEmailProps) =>
      `Hola, ${p.payerFirstName}: te recordamos que esta factura vence el ${p.dueOn}.`,
    athlete: "Deportista",
    invoice: "Factura",
    amount: "Importe a pagar",
    due: "Vence",
    cta: (amount: string) => `Pagar ${amount}`,
  },
  "pt-BR": {
    subject: (p: PaymentDueEmailProps) => `A fatura ${p.invoiceNumber} vence em ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} com vencimento em ${p.dueOn}`,
    eyebrow: "Pagamento a vencer",
    title: (n: string) => `A fatura ${n} vence em breve`,
    body: (p: PaymentDueEmailProps) =>
      `Olá, ${p.payerFirstName}! Um lembrete: esta fatura vence em ${p.dueOn}.`,
    athlete: "Atleta",
    invoice: "Fatura",
    amount: "Valor a pagar",
    due: "Vencimento",
    cta: (amount: string) => `Pagar ${amount}`,
  },
  de: {
    subject: (p: PaymentDueEmailProps) => `Rechnung ${p.invoiceNumber} ist am ${p.dueOn} fällig`,
    preview: (p: PaymentDueEmailProps) => `${p.amount} fällig am ${p.dueOn}`,
    eyebrow: "Zahlung fällig",
    title: (n: string) => `Rechnung ${n} ist bald fällig`,
    body: (p: PaymentDueEmailProps) =>
      `Hallo ${p.payerFirstName}, eine freundliche Erinnerung: Diese Rechnung ist am ${p.dueOn} fällig.`,
    athlete: "Athlet",
    invoice: "Rechnung",
    amount: "Fälliger Betrag",
    due: "Fällig am",
    cta: (amount: string) => `${amount} bezahlen`,
  },
  tr: {
    subject: (p: PaymentDueEmailProps) =>
      `${p.invoiceNumber} numaralı faturanın son ödeme tarihi ${p.dueOn}`,
    preview: (p: PaymentDueEmailProps) => `${p.amount}, son ödeme ${p.dueOn}`,
    eyebrow: "Ödeme zamanı",
    title: (n: string) => `${n} numaralı faturanın ödeme tarihi yaklaşıyor`,
    body: (p: PaymentDueEmailProps) =>
      `Merhaba ${p.payerFirstName}, bu faturanın son ödeme tarihinin ${p.dueOn} olduğunu hatırlatırız.`,
    athlete: "Sporcu",
    invoice: "Fatura",
    amount: "Ödenecek tutar",
    due: "Son ödeme",
    cta: (amount: string) => `${amount} öde`,
  },
});

export const subject = (p: PaymentDueEmailProps) => copy(p.locale).subject(p);

export default function PaymentDueEmail(p: PaymentDueEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview(p)}
      locale={p.locale}
      preferencesUrl={p.preferencesUrl}
      eyebrow={{ label: t.eyebrow, tone: "neutral" }}
      markup={markupList(
        emailMarkup(t.preview(p), { type: "ViewAction", name: t.cta(p.amount), url: p.payUrl }),
        invoiceMarkupFor(p.academy, p.invoiceNumber, p.invoice, "due", p.payUrl),
      )}
    >
      <Title>{t.title(p.invoiceNumber)}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      <Facts
        locale={p.locale}
        rows={[
          [t.athlete, p.athleteName],
          [t.invoice, p.invoiceNumber],
          [t.amount, p.amount],
          [t.due, p.dueOn],
        ]}
      />
      <Cta href={p.payUrl}>{t.cta(p.amount)}</Cta>
    </Layout>
  );
}

PaymentDueEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  invoiceNumber: "INV-2026-0142",
  athleteName: "Adam Al Mansoori",
  amount: "AED 450.00",
  dueOn: "1 Oct 2026",
  invoice: { amountMinor: 45_000, currency: "AED", dueOn: "2026-10-01" },
  payUrl: "https://console.academorix.com/pay/inv_1",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies PaymentDueEmailProps;
