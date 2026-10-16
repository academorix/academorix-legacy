import { Layout } from "../components/layout";
import { Cta, InlineLink, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academorix → the academy's billing managers: the trial nurture sequence (copy:
 * apps/reels/content/email-trial.md, signed by the team). One activation step per email; `final`
 * is the day-14 trial reminder (mandatory, so it explains instead of offering an opt-out). The
 * tips carry `preferencesUrl` (category `tips`, which the recipient can turn off). Links arrive
 * UTM-tagged from the sender. Russian reuses the English copy (the sequence is written EN + AR).
 */
export type TrialEmailStep = "structure" | "athletes" | "session" | "coach" | "invoice" | "final";

export interface TrialNurtureEmailProps {
  step: TrialEmailStep;
  recipientFirstName: string;
  academyName: string;
  /** `final`: whole days left and the pre-formatted end date. */
  daysLeft?: number;
  endsOn?: string;
  /** The button. */
  ctaUrl: string;
  /** `athletes`: "Book the session". */
  secondaryUrl?: string | null;
  /** Where "Manage notifications" goes (tips); omitted for `final`. */
  preferencesUrl?: string | null;
  locale?: EmailLocale;
}

interface StepCopy {
  subject: string;
  preview: string;
  paragraphs: string[];
  cta: string;
  secondary?: string;
}

type Copy = {
  hi: (name: string) => string;
  signOff: string;
  reason: string;
  steps: Record<Exclude<TrialEmailStep, "final">, StepCopy>;
  final: (
    p: TrialNurtureEmailProps,
  ) => StepCopy & { offerLabel: string; offer: string; ask: string };
};

const enEnds = (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`);
const arEnds = (n: number) => (n <= 1 ? "غدًا" : n === 2 ? "خلال يومين" : `خلال ${n} أيام`);

const en: Copy = {
  hi: (name) => `Hi ${name},`,
  signOff: "The Academorix team",
  reason: "Account notices about your academy's plan are always sent to its billing managers.",
  steps: {
    structure: {
      subject: "Your academy, set up in 10 minutes",
      preview: "Branches, divisions and squads first. Everything else hangs off them.",
      paragraphs: [
        "Welcome to Academorix. Your 15-day trial of every Pro feature has started, and there's no card on file.",
        "One thing to do today: set up your academy's structure. Add your branches, then your divisions and squads. Ten minutes now saves you an hour later, because schedules, registers and fees all hang off that tree.",
        "If you'd rather do it together, reply to this email and we'll book a 60-minute working session.",
      ],
      cta: "Set up your academy",
    },
    athletes: {
      subject: "Bring your spreadsheet",
      preview: "Import your athletes and families in one go, or let us do it with you.",
      paragraphs: [
        "Today's step: add your athletes. You don't need to type them in one by one. Go to Athletes → Import, upload the spreadsheet you already use, and Academorix links each athlete to their family and guardians.",
        "Messy file, three versions of the roster? That's normal. Book a 60-minute session and we'll import it with you and build your season and squads while we're at it.",
      ],
      cta: "Import athletes",
      secondary: "Book the session",
    },
    session: {
      subject: "Take your first register",
      preview:
        "Schedule one session, take attendance in two taps, and watch it land on your overview.",
      paragraphs: [
        "Your squads are in. Now let's see them train.",
        "Schedule one real session this week. When it starts, open the register (from the console, or the coach app on a phone) and mark who's there in two taps. Then look at your owner overview: today's sessions and attendance are already there.",
      ],
      cta: "Schedule a session",
    },
    coach: {
      subject: "Give one coach their time back",
      preview: "Invite a coach. They'll never need a laptop for a register again.",
      paragraphs: [
        "You're a week in. The fastest way to know whether Academorix fits your academy is to hand it to a coach.",
        "Invite one coach from Staff → Invite. They'll get the coach app: today's sessions, who's in, who's out, who's new, the register in two taps, and player cards and goals after the whistle.",
        "Ask them on Friday what they think. That answer matters more than ours.",
      ],
      cta: "Invite a coach",
    },
    invoice: {
      subject: "Send one invoice, and let it do the chasing",
      preview:
        "Invoices and reminders by email and in the app. Cash and transfer marked paid in seconds.",
      paragraphs: [
        "Three days left in your trial, and one step that changes the most: fees.",
        "Send one real invoice to one family. They'll get it by email and in the family app, and reminders follow on their own. If they pay at the desk by cash or transfer, mark it paid in seconds. Every refund and credit keeps an audit trail.",
        "Online card payments in the app aren't switched on yet. Until they are, families pay the way they do today.",
      ],
      cta: "Create an invoice",
    },
  },
  final: (p) => ({
    subject: `Your trial ends ${enEnds(p.daysLeft ?? 1)}. Nothing will be deleted.`,
    preview: "Pick a plan to keep working. Founding Academies: Pro at AED 249/month for 12 months.",
    paragraphs: [
      `Your trial of every Pro feature ends ${enEnds(p.daysLeft ?? 1)}${p.endsOn ? `, on ${p.endsOn}` : ""}.`,
      `If you choose a plan, nothing changes: your academy keeps running. If you don't, ${p.academyName} goes read-only. Every record is kept, you can still read it all, and nothing is deleted. You can choose a plan whenever you're ready.`,
      "Plans, monthly in AED, excluding VAT: Starter 249 · Pro 449 · Business 799. Pay yearly and you pay 10 months for 12.",
    ],
    offerLabel: "Founding Academy offer:",
    offer:
      "the first 10 academies get Pro at AED 249 a month for 12 months, with an import session done with you, a named onboarding contact and a monthly founders' call.",
    cta: "Choose a plan",
    ask: "Questions? Reply here and a person will answer.",
  }),
};

const ar: Copy = {
  hi: (name) => `مرحبًا ${name}،`,
  signOff: "فريق Academorix",
  reason: "تُرسَل إشعارات خطة الأكاديمية دائماً إلى مسؤولي الفوترة فيها.",
  steps: {
    structure: {
      subject: "أكاديميتك جاهزة في 10 دقائق",
      preview: "الفروع والأقسام والفرق أولًا، وكل شيء بعدها يُبنى عليها.",
      paragraphs: [
        "أهلًا بك في Academorix. بدأت تجربتك المجانية لمدة 15 يومًا بكل مزايا Pro، ودون أي بطاقة.",
        "خطوة واحدة اليوم: جهّز هيكل أكاديميتك. أضف فروعك، ثم الأقسام والفرق. عشر دقائق الآن توفّر عليك ساعة لاحقًا، لأن الجداول وسجلات الحضور والرسوم كلها تُبنى على هذا الهيكل.",
        "وإن كنت تفضّل أن نعمل عليها معًا، ردّ على هذه الرسالة ونحجز لك جلسة عمل مدتها ساعة.",
      ],
      cta: "جهّز أكاديميتك",
    },
    athletes: {
      subject: "أحضر ملف الإكسل",
      preview: "استورد اللاعبين والعائلات دفعة واحدة، أو دعنا نستوردهم معك.",
      paragraphs: [
        "خطوة اليوم: أضف لاعبيك. لا حاجة لإدخالهم واحدًا واحدًا. افتح «الرياضيون ← استيراد»، وارفع الملف الذي تستخدمه اليوم، وسيربط Academorix كل لاعب بعائلته وأولياء أمره.",
        "ملفك غير مرتّب، وفيه ثلاث نسخ من القائمة؟ هذا طبيعي. احجز جلسة مدتها ساعة، ونستورده معك ونبني الموسم والفرق في الجلسة نفسها.",
      ],
      cta: "استورد اللاعبين",
      secondary: "احجز الجلسة",
    },
    session: {
      subject: "سجّل أول حضور",
      preview: "جدول حصة واحدة، وسجّل الحضور بلمستين، وشاهده في لوحة المالك.",
      paragraphs: [
        "فرقك جاهزة، فلنرها تتدرّب.",
        "جدول حصة حقيقية واحدة هذا الأسبوع. وعند بدايتها افتح سجل الحضور (من لوحة التحكم، أو من تطبيق المدرّب على الهاتف) وسجّل الحاضرين بلمستين. ثم افتح لوحة المالك: ستجد حصص اليوم والحضور أمامك.",
      ],
      cta: "جدول حصة",
    },
    coach: {
      subject: "أعِد لمدرّب واحد وقته",
      preview: "ادعُ مدرّبًا، ولن يحتاج حاسوبًا لتسجيل الحضور بعد اليوم.",
      paragraphs: [
        "مضى أسبوع. وأسرع طريقة لتعرف إن كان Academorix يناسب أكاديميتك أن تضعه في يد مدرّب.",
        "ادعُ مدرّبًا واحدًا من «الطاقم ← دعوة». سيحصل على تطبيق المدرّب: حصص اليوم، ومن حضر ومن غاب ومن هو جديد، والحضور بلمستين، وبطاقة اللاعب وأهدافه بعد الصافرة.",
        "اسأله يوم الجمعة عن رأيه. جوابه أهم من جوابنا.",
      ],
      cta: "ادعُ مدرّبًا",
    },
    invoice: {
      subject: "أرسل فاتورة واحدة، ودعها تتابع عنك",
      preview: "فواتير وتذكيرات بالبريد وفي التطبيق، والدفع النقدي أو بالتحويل يُسجَّل في ثوانٍ.",
      paragraphs: [
        "بقيت ثلاثة أيام في تجربتك، وبقيت الخطوة التي تغيّر أكثر شيء: الرسوم.",
        "أرسل فاتورة حقيقية واحدة لعائلة واحدة. ستصلهم بالبريد وفي تطبيق العائلة، وتتبعها التذكيرات تلقائيًا. وإن دفعوا عند الاستقبال نقدًا أو بالتحويل، سجّلها مدفوعة في ثوانٍ. وكل استرجاع أو رصيد يبقى في سجل التدقيق.",
        "الدفع بالبطاقة داخل التطبيق لم يُفعَّل بعد. وحتى يُفعَّل، تدفع العائلات كما تدفع اليوم.",
      ],
      cta: "أنشئ فاتورة",
    },
  },
  final: (p) => ({
    subject: `تجربتك تنتهي ${arEnds(p.daysLeft ?? 1)}، ولن يُحذف شيء`,
    preview: "اختر خطة لتواصل العمل. الأكاديميات المؤسِّسة: Pro بـ 249 درهمًا شهريًا لمدة 12 شهرًا.",
    paragraphs: [
      `تنتهي ${arEnds(p.daysLeft ?? 1)} تجربتك لكل مزايا Pro${p.endsOn ? `، في ${p.endsOn}` : ""}.`,
      `إن اخترت خطة، لا يتغيّر شيء وتستمر أكاديميتك كما هي. وإن لم تختر، يصبح حساب ${p.academyName} للقراءة فقط: كل البيانات محفوظة، ويمكنك الاطلاع عليها كلها، ولا يُحذف شيء. واختر خطتك متى شئت.`,
      "الخطط شهريًا بالدرهم، غير شاملة ضريبة القيمة المضافة: Starter 249 · Pro 449 · Business 799. وفي الاشتراك السنوي تدفع 10 أشهر مقابل 12.",
    ],
    offerLabel: "عرض الأكاديميات المؤسِّسة:",
    offer:
      "أول 10 أكاديميات تحصل على Pro بـ 249 درهمًا شهريًا لمدة 12 شهرًا، مع جلسة استيراد معك، وجهة اتصال مخصّصة للتأهيل، واجتماع شهري للمؤسِّسين.",
    cta: "اختر خطة",
    ask: "لديك سؤال؟ ردّ على هذه الرسالة، وسيجيبك شخص من فريقنا.",
  }),
};

const copy = bilingual<Copy>({ en, ar, ru: en });

function stepCopy(p: TrialNurtureEmailProps) {
  const t = copy(p.locale);
  return p.step === "final" ? t.final(p) : t.steps[p.step];
}

export const subject = (p: TrialNurtureEmailProps) => stepCopy(p).subject;

export default function TrialNurtureEmail(p: TrialNurtureEmailProps) {
  const t = copy(p.locale);
  const s = stepCopy(p);
  const final = p.step === "final" ? t.final(p) : null;
  return (
    <Layout
      academy={null}
      preview={s.preview}
      locale={p.locale}
      preferencesUrl={final ? null : (p.preferencesUrl ?? null)}
      mandatoryReason={final ? t.reason : null}
    >
      <Title>{s.subject}</Title>
      <Paragraph>{t.hi(p.recipientFirstName)}</Paragraph>
      {s.paragraphs.map((text, i) => (
        <Paragraph key={i}>{text}</Paragraph>
      ))}
      {final && (
        <Paragraph>
          <strong>{final.offerLabel}</strong> {final.offer}
        </Paragraph>
      )}
      <Cta href={p.ctaUrl}>{s.cta}</Cta>
      {s.secondary && p.secondaryUrl && (
        <Paragraph>
          <InlineLink href={p.secondaryUrl}>{s.secondary}</InlineLink>
        </Paragraph>
      )}
      {final && <Paragraph>{final.ask}</Paragraph>}
      <Paragraph>{t.signOff}</Paragraph>
    </Layout>
  );
}

TrialNurtureEmail.PreviewProps = {
  step: "athletes",
  recipientFirstName: "Reem",
  academyName: "Elite Sports Academy",
  ctaUrl:
    "https://console.academorix.com/people/athletes/import?utm_source=email&utm_medium=lifecycle&utm_campaign=trial&utm_content=d1-en",
  secondaryUrl:
    "https://academorix.com/demo?utm_source=email&utm_medium=lifecycle&utm_campaign=trial&utm_content=d1-en",
  preferencesUrl: "https://console.academorix.com/notifications/preferences",
} satisfies TrialNurtureEmailProps;
