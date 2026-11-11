import { Layout, type Academy } from "../components/layout";
import { Cta, Facts, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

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
      <Cta href={p.payUrl} tone="danger">
        {t.cta}
      </Cta>
    </Layout>
  );
}

MembershipSuspendedEmail.PreviewProps = {
  academy: { name: "Elite Sports Academy" },
  payerFirstName: "Sara",
  bookingsCancelled: 3,
  payUrl: "https://academorix.com/pay/inv_preview",
} satisfies MembershipSuspendedEmailProps;
