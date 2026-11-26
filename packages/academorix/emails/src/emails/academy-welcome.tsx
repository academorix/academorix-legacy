import { Layout } from "../components/layout";
import { Cta, InlineLink, Paragraph, Title } from "../components/parts";
import { bilingual, type EmailLocale } from "../i18n";

/**
 * Academorix → the founder, once their academy is created: what to do next. Academorix's own
 * mail (no academy frame): the academy doesn't exist for its members yet. Links come from server
 * config (the console origin), never from the request.
 */
export interface AcademyWelcomeEmailProps {
  academyName: string;
  founderFirstName: string;
  /** The console home for this academy. */
  consoleUrl: string;
  /** Finish the setup checklist and go live. */
  setupUrl: string;
  /** Import athletes and families. */
  importUrl: string;
  /** Invite the coaches and front desk. */
  inviteStaffUrl: string;
  /**
   * ACA-2135: a founding academy's free months end on this day (pre-formatted). Set, the intro
   * says the academy is a founding academy free until then; absent, the standard 15-day trial.
   */
  foundingEndsOn?: string | null;
  locale?: EmailLocale;
}

const copy = bilingual({
  en: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} is ready on Academorix`,
    preview: "Three steps to get your academy running.",
    eyebrow: "Welcome",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} is ready`,
    greeting: (n: string) => (n ? `Hi ${n},` : "Hi,"),
    intro:
      "Your academy is created and your 15-day trial has started. Families see nothing until you mark it live, so take your time. Three steps to start:",
    introFounding: (date: string) =>
      `Your academy is created as a founding academy: free until ${date}, no card needed. Families see nothing until you mark it live, so take your time. Three steps to start:`,
    steps: {
      setup: "Finish setup and go live",
      import: "Import your athletes and families",
      invite: "Invite your coaches and front desk",
    },
    cta: "Open your console",
    reason: "You're getting this because you created an academy on Academorix.",
  },
  ar: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} جاهزة على Academorix`,
    preview: "ثلاث خطوات لتشغيل أكاديميتك.",
    eyebrow: "أهلاً بك",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} جاهزة`,
    greeting: (n: string) => (n ? `مرحباً ${n}،` : "مرحباً،"),
    intro:
      "تم إنشاء أكاديميتك وبدأت فترتك التجريبية (١٥ يوماً). لن تظهر الأكاديمية للعائلات حتى تُفعّلها، فخذ وقتك. ثلاث خطوات للبدء:",
    introFounding: (date: string) =>
      `تم إنشاء أكاديميتك كأكاديمية مؤسِّسة: مجاناً حتى ${date}، دون حاجة إلى بطاقة. لن تظهر الأكاديمية للعائلات حتى تُفعّلها، فخذ وقتك. ثلاث خطوات للبدء:`,
    steps: {
      setup: "أكمل الإعداد وابدأ التشغيل",
      import: "استورد اللاعبين والعائلات",
      invite: "ادعُ المدرّبين وموظفي الاستقبال",
    },
    cta: "فتح لوحة التحكم",
    reason: "تصلك هذه الرسالة لأنك أنشأت أكاديمية على Academorix.",
  },
  ru: {
    subject: (p: AcademyWelcomeEmailProps) => `${p.academyName} готова в Academorix`,
    preview: "Три шага, чтобы запустить вашу академию.",
    eyebrow: "Добро пожаловать",
    title: (p: AcademyWelcomeEmailProps) => `${p.academyName} готова`,
    greeting: (n: string) => (n ? `Привет, ${n}!` : "Здравствуйте!"),
    intro:
      "Ваша академия создана, 15-дневный пробный период начался. Семьи ничего не увидят, пока вы не запустите академию, так что не торопитесь. Три шага для начала:",
    introFounding: (date: string) =>
      `Ваша академия создана как академия-основатель: бесплатно до ${date}, без карты. Семьи ничего не увидят, пока вы не запустите академию, так что не торопитесь. Три шага для начала:`,
    steps: {
      setup: "Завершите настройку и запустите академию",
      import: "Импортируйте спортсменов и семьи",
      invite: "Пригласите тренеров и администраторов",
    },
    cta: "Открыть консоль",
    reason: "Вы получили это письмо, потому что создали академию в Academorix.",
  },
});

export const subject = (p: AcademyWelcomeEmailProps) => copy(p.locale).subject(p);

export default function AcademyWelcomeEmail(p: AcademyWelcomeEmailProps) {
  const t = copy(p.locale);
  const numerals = p.locale === "ar" ? ["١", "٢", "٣"] : ["1", "2", "3"];
  return (
    <Layout
      academy={null}
      preview={t.preview}
      locale={p.locale}
      mandatoryReason={t.reason}
      eyebrow={{ label: t.eyebrow, tone: "success" }}
    >
      <Title>{t.title(p)}</Title>
      <Paragraph>{t.greeting(p.founderFirstName)}</Paragraph>
      <Paragraph>{p.foundingEndsOn ? t.introFounding(p.foundingEndsOn) : t.intro}</Paragraph>
      <Paragraph>
        {numerals[0]}. <InlineLink href={p.setupUrl}>{t.steps.setup}</InlineLink>
      </Paragraph>
      <Paragraph>
        {numerals[1]}. <InlineLink href={p.importUrl}>{t.steps.import}</InlineLink>
      </Paragraph>
      <Paragraph>
        {numerals[2]}. <InlineLink href={p.inviteStaffUrl}>{t.steps.invite}</InlineLink>
      </Paragraph>
      <Cta href={p.consoleUrl}>{t.cta}</Cta>
    </Layout>
  );
}

AcademyWelcomeEmail.PreviewProps = {
  academyName: "Elite Sports Academy",
  founderFirstName: "Reem",
  consoleUrl: "https://console.academorix.com",
  setupUrl: "https://console.academorix.com/setup/go-live",
  importUrl: "https://console.academorix.com/people/athletes/import",
  inviteStaffUrl: "https://console.academorix.com/people/staff/invite",
} satisfies AcademyWelcomeEmailProps;
