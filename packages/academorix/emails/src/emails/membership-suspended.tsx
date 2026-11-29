import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../core/i18n";

/**
 * Academy → the payer: a membership was suspended for an unpaid invoice and the sessions it had
 * reserved were cancelled. Mandatory. No child name (the app shows whose membership it is).
 */
export interface MembershipSuspendedEmailProps {
  academy: Academy;
  payerFirstName: string;
  /** Booked sessions cancelled by the suspension (0 = none were booked). */
  bookingsCancelled: number;
  /** Memberships on hold for this one invoice (omitted or 1 = one). */
  membershipCount?: number;
  /** The unpaid invoice's pay screen, else the app's inbox. */
  payUrl: string;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `A membership at ${p.academy.name} is on hold: payment overdue`,
    preview: "Pay the overdue invoice to restore it.",
    eyebrow: "Payment overdue",
    title: "A membership is on hold",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Hi ${p.payerFirstName}, ${p.membershipCount} memberships at ${p.academy.name} have been put on hold because one invoice is overdue.`
        : `Hi ${p.payerFirstName}, a membership at ${p.academy.name} has been put on hold because an invoice is overdue.`,
    cancelled:
      "The sessions booked with that membership were cancelled, and their places are free again. Your allowance is kept, not lost.",
    how: "Pay the overdue invoice to restore the membership, then book your sessions again.",
    cancelledLabel: "Booked sessions cancelled",
    cta: "Pay the invoice",
    mandatory:
      "Notices that a membership is on hold are always sent, so it never pauses without warning.",
  },
  ar: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `عضوية في ${p.academy.name} معلّقة: الدفعة متأخرة`,
    preview: "ادفع الفاتورة المتأخرة لاستعادتها.",
    eyebrow: "دفعة متأخرة",
    title: "عضوية معلّقة",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `مرحباً ${p.payerFirstName}، عُلّقت ${p.membershipCount} عضويات في ${p.academy.name} بسبب فاتورة واحدة متأخرة.`
        : `مرحباً ${p.payerFirstName}، عُلّقت عضوية في ${p.academy.name} بسبب فاتورة متأخرة.`,
    cancelled:
      "أُلغيت الحصص المحجوزة بهذه العضوية وأصبحت أماكنها متاحة من جديد. رصيدك محفوظ ولم يُفقد.",
    how: "ادفع الفاتورة المتأخرة لاستعادة العضوية، ثم احجز حصصك من جديد.",
    cancelledLabel: "الحصص المحجوزة الملغاة",
    cta: "دفع الفاتورة",
    mandatory: "إشعارات تعليق العضوية تُرسَل دائماً حتى لا تتوقف العضوية دون إنذار.",
  },
  ru: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Абонемент в ${p.academy.name} приостановлен: просрочен платёж`,
    preview: "Оплатите просроченный счёт, чтобы восстановить его.",
    eyebrow: "Просроченный платёж",
    title: "Абонемент приостановлен",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Привет, ${p.payerFirstName}! Абонементы (${p.membershipCount}) в ${p.academy.name} приостановлены из-за одного просроченного счёта.`
        : `Привет, ${p.payerFirstName}! Абонемент в ${p.academy.name} приостановлен из-за просроченного счёта.`,
    cancelled:
      "Занятия, забронированные по этому абонементу, отменены, места снова свободны. Ваш лимит сохранён, он не потерян.",
    how: "Оплатите просроченный счёт, чтобы восстановить абонемент, и снова запишитесь на занятия.",
    cancelledLabel: "Отменено забронированных занятий",
    cta: "Оплатить счёт",
    mandatory:
      "Уведомления о приостановке абонемента отправляются всегда, чтобы он не останавливался без предупреждения.",
  },
  hi: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name} में एक सदस्यता रोकी गई है: भुगतान बकाया`,
    preview: "इसे बहाल करने के लिए बकाया इनवॉइस का भुगतान करें।",
    eyebrow: "भुगतान बकाया",
    title: "एक सदस्यता रोकी गई है",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `नमस्ते ${p.payerFirstName}, एक इनवॉइस बकाया होने के कारण ${p.academy.name} में ${p.membershipCount} सदस्यताएँ रोक दी गई हैं।`
        : `नमस्ते ${p.payerFirstName}, एक इनवॉइस बकाया होने के कारण ${p.academy.name} में एक सदस्यता रोक दी गई है।`,
    cancelled:
      "उस सदस्यता से बुक किए गए सत्र रद्द कर दिए गए हैं और उनकी जगहें फिर से खाली हैं। आपका कोटा सुरक्षित है, खोया नहीं गया।",
    how: "सदस्यता बहाल करने के लिए बकाया इनवॉइस का भुगतान करें, फिर अपने सत्र दोबारा बुक करें।",
    cancelledLabel: "रद्द किए गए बुक सत्र",
    cta: "इनवॉइस का भुगतान करें",
    mandatory: "सदस्यता रोके जाने की सूचनाएँ हमेशा भेजी जाती हैं, ताकि वह कभी बिना चेतावनी के न रुके।",
  },
  ur: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name} میں ایک رکنیت روک دی گئی ہے: ادائیگی واجب الادا`,
    preview: "بحال کرنے کے لیے واجب الادا انوائس ادا کریں۔",
    eyebrow: "ادائیگی واجب الادا",
    title: "ایک رکنیت روک دی گئی ہے",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `السلام علیکم ${p.payerFirstName}، ایک انوائس واجب الادا ہونے کی وجہ سے ${p.academy.name} میں ${p.membershipCount} رکنیتیں روک دی گئی ہیں۔`
        : `السلام علیکم ${p.payerFirstName}، ایک انوائس واجب الادا ہونے کی وجہ سے ${p.academy.name} میں ایک رکنیت روک دی گئی ہے۔`,
    cancelled:
      "اس رکنیت سے بک کیے گئے سیشن منسوخ کر دیے گئے ہیں اور ان کی جگہیں دوبارہ خالی ہیں۔ آپ کا کوٹہ محفوظ ہے، ضائع نہیں ہوا۔",
    how: "رکنیت بحال کرنے کے لیے واجب الادا انوائس ادا کریں، پھر اپنے سیشن دوبارہ بک کریں۔",
    cancelledLabel: "منسوخ شدہ بک سیشن",
    cta: "انوائس ادا کریں",
    mandatory: "رکنیت روکے جانے کی اطلاعات ہمیشہ بھیجی جاتی ہیں، تاکہ یہ کبھی بغیر اطلاع کے نہ رکے۔",
  },
  bn: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name}-এ একটি সদস্যপদ স্থগিত: পেমেন্ট বকেয়া`,
    preview: "পুনরায় চালু করতে বকেয়া ইনভয়েস পরিশোধ করুন।",
    eyebrow: "পেমেন্ট বকেয়া",
    title: "একটি সদস্যপদ স্থগিত",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `নমস্কার ${p.payerFirstName}, একটি ইনভয়েস বকেয়া থাকায় ${p.academy.name}-এ ${p.membershipCount}টি সদস্যপদ স্থগিত করা হয়েছে।`
        : `নমস্কার ${p.payerFirstName}, একটি ইনভয়েস বকেয়া থাকায় ${p.academy.name}-এ একটি সদস্যপদ স্থগিত করা হয়েছে।`,
    cancelled:
      "ওই সদস্যপদে বুক করা সেশনগুলো বাতিল হয়েছে এবং সেগুলোর জায়গা আবার খালি। আপনার বরাদ্দ সংরক্ষিত আছে, হারায়নি।",
    how: "সদস্যপদ পুনরায় চালু করতে বকেয়া ইনভয়েস পরিশোধ করুন, তারপর আবার সেশন বুক করুন।",
    cancelledLabel: "বাতিল হওয়া বুক করা সেশন",
    cta: "ইনভয়েস পরিশোধ করুন",
    mandatory: "সদস্যপদ স্থগিত হওয়ার নোটিশ সবসময় পাঠানো হয়, যাতে এটি কখনো সতর্কতা ছাড়া থেমে না যায়।",
  },
  ml: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name}-ലെ ഒരു അംഗത്വം താൽക്കാലികമായി നിർത്തി: പേയ്മെന്റ് കുടിശ്ശിക`,
    preview: "പുനഃസ്ഥാപിക്കാൻ കുടിശ്ശികയുള്ള ഇൻവോയ്സ് അടയ്ക്കുക.",
    eyebrow: "പേയ്മെന്റ് കുടിശ്ശിക",
    title: "ഒരു അംഗത്വം താൽക്കാലികമായി നിർത്തി",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `നമസ്കാരം ${p.payerFirstName}, ഒരു ഇൻവോയ്സ് കുടിശ്ശികയായതിനാൽ ${p.academy.name}-ലെ ${p.membershipCount} അംഗത്വങ്ങൾ താൽക്കാലികമായി നിർത്തി.`
        : `നമസ്കാരം ${p.payerFirstName}, ഒരു ഇൻവോയ്സ് കുടിശ്ശികയായതിനാൽ ${p.academy.name}-ലെ ഒരു അംഗത്വം താൽക്കാലികമായി നിർത്തി.`,
    cancelled:
      "ആ അംഗത്വത്തിൽ ബുക്ക് ചെയ്ത സെഷനുകൾ റദ്ദാക്കി, അവയിലെ സ്ഥലങ്ങൾ വീണ്ടും ലഭ്യമാണ്. നിങ്ങളുടെ ക്വോട്ട സൂക്ഷിച്ചിട്ടുണ്ട്, നഷ്ടപ്പെട്ടിട്ടില്ല.",
    how: "അംഗത്വം പുനഃസ്ഥാപിക്കാൻ കുടിശ്ശികയുള്ള ഇൻവോയ്സ് അടയ്ക്കുക, തുടർന്ന് സെഷനുകൾ വീണ്ടും ബുക്ക് ചെയ്യുക.",
    cancelledLabel: "റദ്ദാക്കിയ ബുക്കിംഗുകൾ",
    cta: "ഇൻവോയ്സ് അടയ്ക്കുക",
    mandatory:
      "അംഗത്വം നിർത്തിവെച്ചതിന്റെ അറിയിപ്പുകൾ എപ്പോഴും അയയ്ക്കും, അതിനാൽ മുന്നറിയിപ്പില്ലാതെ അത് ഒരിക്കലും നിൽക്കില്ല.",
  },
  fil: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Naka-hold ang isang membership sa ${p.academy.name}: overdue ang bayad`,
    preview: "Bayaran ang overdue na invoice para maibalik ito.",
    eyebrow: "Overdue ang bayad",
    title: "Naka-hold ang isang membership",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Kumusta, ${p.payerFirstName}! Naka-hold ang ${p.membershipCount} membership sa ${p.academy.name} dahil overdue ang isang invoice.`
        : `Kumusta, ${p.payerFirstName}! Naka-hold ang isang membership sa ${p.academy.name} dahil overdue ang isang invoice.`,
    cancelled:
      "Kinansela ang mga session na na-book gamit ang membership na iyon, at bakante na ulit ang mga puwesto. Hindi nawala ang iyong allowance.",
    how: "Bayaran ang overdue na invoice para maibalik ang membership, saka i-book muli ang iyong mga session.",
    cancelledLabel: "Mga na-book na session na kinansela",
    cta: "Bayaran ang invoice",
    mandatory:
      "Laging ipinapadala ang abiso kapag naka-hold ang isang membership, para hindi ito huminto nang walang babala.",
  },
  fa: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `یک عضویت در ${p.academy.name} متوقف شد: پرداخت معوق`,
    preview: "برای فعال‌سازی دوباره، صورت‌حساب معوق را پرداخت کنید.",
    eyebrow: "پرداخت معوق",
    title: "یک عضویت متوقف شد",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `سلام ${p.payerFirstName}، به دلیل معوق ماندن یک صورت‌حساب، ${p.membershipCount} عضویت در ${p.academy.name} متوقف شده است.`
        : `سلام ${p.payerFirstName}، به دلیل معوق ماندن یک صورت‌حساب، یک عضویت در ${p.academy.name} متوقف شده است.`,
    cancelled:
      "جلسه‌هایی که با آن عضویت رزرو شده بود لغو شد و جایشان دوباره آزاد است. سهمیه شما حفظ شده و از بین نرفته است.",
    how: "برای فعال‌سازی دوباره عضویت، صورت‌حساب معوق را پرداخت کنید و سپس جلسه‌هایتان را دوباره رزرو کنید.",
    cancelledLabel: "جلسه‌های رزروشده لغو شد",
    cta: "پرداخت صورت‌حساب",
    mandatory: "اعلان توقف عضویت همیشه ارسال می‌شود تا هیچ عضویتی بی‌خبر متوقف نشود.",
  },
  "zh-Hans": {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name} 的一项会员资格已暂停：付款逾期`,
    preview: "支付逾期账单即可恢复。",
    eyebrow: "付款逾期",
    title: "一项会员资格已暂停",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `${p.payerFirstName}，你好：由于一张账单逾期，${p.academy.name} 的 ${p.membershipCount} 项会员资格已暂停。`
        : `${p.payerFirstName}，你好：由于一张账单逾期，${p.academy.name} 的一项会员资格已暂停。`,
    cancelled: "用该会员资格预订的课程已取消，名额已重新开放。你的额度会保留，不会失效。",
    how: "支付逾期账单以恢复会员资格，然后重新预订课程。",
    cancelledLabel: "已取消的预订课程",
    cta: "支付账单",
    mandatory: "会员资格暂停通知始终会发送，确保不会在没有提醒的情况下暂停。",
  },
  fr: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Une adhésion chez ${p.academy.name} est suspendue : paiement en retard`,
    preview: "Réglez la facture en retard pour la rétablir.",
    eyebrow: "Paiement en retard",
    title: "Une adhésion est suspendue",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Bonjour ${p.payerFirstName}, ${p.membershipCount} adhésions chez ${p.academy.name} ont été suspendues car une facture est en retard.`
        : `Bonjour ${p.payerFirstName}, une adhésion chez ${p.academy.name} a été suspendue car une facture est en retard.`,
    cancelled:
      "Les séances réservées avec cette adhésion ont été annulées et leurs places sont de nouveau libres. Votre crédit est conservé, pas perdu.",
    how: "Réglez la facture en retard pour rétablir l’adhésion, puis réservez à nouveau vos séances.",
    cancelledLabel: "Séances réservées annulées",
    cta: "Régler la facture",
    mandatory:
      "Les avis de suspension d’adhésion sont toujours envoyés, pour qu’aucune adhésion ne soit suspendue sans prévenir.",
  },
  es: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Una membresía en ${p.academy.name} está en pausa: pago vencido`,
    preview: "Paga la factura vencida para reactivarla.",
    eyebrow: "Pago vencido",
    title: "Una membresía está en pausa",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Hola, ${p.payerFirstName}: ${p.membershipCount} membresías en ${p.academy.name} se han pausado porque hay una factura vencida.`
        : `Hola, ${p.payerFirstName}: una membresía en ${p.academy.name} se ha pausado porque hay una factura vencida.`,
    cancelled:
      "Las sesiones reservadas con esa membresía se cancelaron y sus plazas vuelven a estar libres. Tu saldo se conserva, no se pierde.",
    how: "Paga la factura vencida para reactivar la membresía y vuelve a reservar tus sesiones.",
    cancelledLabel: "Sesiones reservadas canceladas",
    cta: "Pagar la factura",
    mandatory:
      "Los avisos de membresía en pausa se envían siempre, para que nunca se pause sin aviso.",
  },
  "pt-BR": {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Uma assinatura em ${p.academy.name} foi suspensa: pagamento em atraso`,
    preview: "Pague a fatura em atraso para reativá-la.",
    eyebrow: "Pagamento em atraso",
    title: "Uma assinatura foi suspensa",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Olá, ${p.payerFirstName}! ${p.membershipCount} assinaturas em ${p.academy.name} foram suspensas porque uma fatura está em atraso.`
        : `Olá, ${p.payerFirstName}! Uma assinatura em ${p.academy.name} foi suspensa porque uma fatura está em atraso.`,
    cancelled:
      "As sessões reservadas com essa assinatura foram canceladas e as vagas estão livres de novo. Seu saldo continua guardado, não foi perdido.",
    how: "Pague a fatura em atraso para reativar a assinatura e depois reserve suas sessões de novo.",
    cancelledLabel: "Sessões reservadas canceladas",
    cta: "Pagar a fatura",
    mandatory:
      "Avisos de assinatura suspensa são sempre enviados, para que ela nunca pare sem aviso.",
  },
  de: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `Eine Mitgliedschaft bei ${p.academy.name} ist pausiert: Zahlung überfällig`,
    preview: "Begleichen Sie die überfällige Rechnung, um sie wieder freizuschalten.",
    eyebrow: "Zahlung überfällig",
    title: "Eine Mitgliedschaft ist pausiert",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Hallo ${p.payerFirstName}, ${p.membershipCount} Mitgliedschaften bei ${p.academy.name} wurden pausiert, weil eine Rechnung überfällig ist.`
        : `Hallo ${p.payerFirstName}, eine Mitgliedschaft bei ${p.academy.name} wurde pausiert, weil eine Rechnung überfällig ist.`,
    cancelled:
      "Die mit dieser Mitgliedschaft gebuchten Einheiten wurden storniert, ihre Plätze sind wieder frei. Ihr Guthaben bleibt erhalten.",
    how: "Begleichen Sie die überfällige Rechnung, um die Mitgliedschaft wieder freizuschalten, und buchen Sie Ihre Einheiten dann neu.",
    cancelledLabel: "Stornierte gebuchte Einheiten",
    cta: "Rechnung bezahlen",
    mandatory:
      "Hinweise zu pausierten Mitgliedschaften werden immer gesendet, damit keine ohne Vorwarnung pausiert.",
  },
  tr: {
    subject: (p: MembershipSuspendedEmailProps) =>
      `${p.academy.name} bünyesindeki bir üyelik askıya alındı: ödeme gecikti`,
    preview: "Yeniden etkinleştirmek için gecikmiş faturayı ödeyin.",
    eyebrow: "Ödeme gecikti",
    title: "Bir üyelik askıya alındı",
    body: (p: MembershipSuspendedEmailProps) =>
      p.membershipCount && p.membershipCount > 1
        ? `Merhaba ${p.payerFirstName}, bir fatura geciktiği için ${p.academy.name} bünyesindeki ${p.membershipCount} üyelik askıya alındı.`
        : `Merhaba ${p.payerFirstName}, bir fatura geciktiği için ${p.academy.name} bünyesindeki bir üyelik askıya alındı.`,
    cancelled:
      "Bu üyelikle rezerve edilen seanslar iptal edildi ve yerleri yeniden boşaldı. Hakkınız korunur, kaybolmaz.",
    how: "Üyeliği yeniden etkinleştirmek için gecikmiş faturayı ödeyin, ardından seanslarınızı yeniden rezerve edin.",
    cancelledLabel: "İptal edilen rezervasyonlar",
    cta: "Faturayı öde",
    mandatory:
      "Üyelik askıya alma bildirimleri her zaman gönderilir; böylece hiçbir üyelik habersiz durmaz.",
  },
});

export const subject = (p: MembershipSuspendedEmailProps) => copy(p.locale).subject(p);

export default function MembershipSuspendedEmail(p: MembershipSuspendedEmailProps) {
  const t = copy(p.locale);
  return (
    <Layout
      academy={p.academy}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.mandatory}
      eyebrow={{ label: t.eyebrow, tone: "danger" }}
    >
      <Title>{t.title}</Title>
      <Paragraph>{t.body(p)}</Paragraph>
      {p.bookingsCancelled > 0 ? (
        <>
          <Paragraph>{t.cancelled}</Paragraph>
          <Facts locale={p.locale} rows={[[t.cancelledLabel, String(p.bookingsCancelled)]]} />
        </>
      ) : null}
      <Paragraph>{t.how}</Paragraph>
      <Cta href={p.payUrl}>{t.cta}</Cta>
    </Layout>
  );
}

MembershipSuspendedEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  bookingsCancelled: 3,
  payUrl: "https://academorix.com/pay/inv_preview",
} satisfies MembershipSuspendedEmailProps;
