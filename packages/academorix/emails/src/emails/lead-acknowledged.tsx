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
        intro: "وصل طلبك إلى فريق Academorix.",
        next: [
          "يقرأ أحد أعضاء الفريق طلبك.",
          "نراسلك عبر البريد الإلكتروني لتحديد موعد يناسبك.",
          "خلال المكالمة، نعرض لك Academorix مع مراعاة أسئلتك.",
        ],
      },
      dpa: {
        subject: "تلقّينا طلبك لاتفاقية معالجة البيانات",
        title: "وصلنا طلبك لاتفاقية معالجة البيانات",
        intro: "وصل طلبك للحصول على اتفاقية معالجة البيانات إلى فريق Academorix.",
        next: [
          "نُعِدّ الاتفاقية لمؤسستك.",
          "نرسلها إلى هذا العنوان.",
          "نتابع معك إن احتجنا إلى أي معلومات منك.",
        ],
      },
      beta: {
        subject: "أنت الآن على قائمة النسخة التجريبية من Academorix",
        title: "أنت الآن على قائمة النسخة التجريبية",
        intro: "وصل تسجيلك في النسخة التجريبية من تطبيق Academorix إلى الفريق.",
        next: ["نرسل إليك دعوة لتجربة التطبيق.", "افتح الدعوة على هاتفك لتثبيت التطبيق."],
      },
      waitlist: {
        subject: "أنت الآن على قائمة الانتظار في Academorix",
        title: "أنت الآن على قائمة الانتظار",
        intro: "وصل تسجيلك إلى فريق Academorix.",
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
