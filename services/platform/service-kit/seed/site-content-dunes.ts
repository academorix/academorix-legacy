import type { SiteText } from "@academorix/domain";

import type { SeedNewsPost, SeedSiteContent } from "./site-content-elite";

/*
 * Dunes Swim and Tennis's website words (the demo world's website step, ./site-seed.ts): Arabic
 * first, then English, as the local sample shows it (apps/sites/renderer/scripts/dev-api.mjs "dunes").
 * Clean preset, the academy's deep blue. Arabic is a draft for a native read. Fictional
 * academy: the phone number is a placeholder and the email ends in `.example`.
 */

const t = (ar: string, en: string): SiteText => ({ ar, en });
const link = (ar: string, en: string, href: string) => ({ label: t(ar, en), href });

const TRIAL = link("احجزوا تجربة مجانية", "Book a free trial", "/trial");

export const DUNES_SITE: SeedSiteContent = {
  schema: 2,
  defaultLocale: "ar",
  locales: ["ar", "en"],
  design: { preset: "clean", mode: "light" },
  announcement: null,
  header: {
    links: [
      link("البرامج", "Programmes", "/programmes"),
      link("الجدول", "Timetable", "/timetable"),
      link("المدربون", "Coaches", "/coaches"),
      link("من نحن", "About", "/about"),
      link("تواصلوا معنا", "Contact", "/contact"),
    ],
    button: TRIAL,
  },
  footer: {
    links: [link("الخصوصية", "Privacy", "/privacy"), link("الشروط", "Terms", "/terms")],
    tagline: t(
      "السباحة والتنس للأعمار من 4 إلى 15 في أبوظبي.",
      "Swimming and tennis for ages 4 to 15 in Abu Dhabi.",
    ),
  },
  seo: {
    title: t("الكثبان للسباحة والتنس", "Dunes Swim and Tennis"),
    description: t(
      "حصص سباحة وتنس للأطفال في السعديات، أبوظبي.",
      "Swimming and tennis lessons for children on Saadiyat, Abu Dhabi.",
    ),
  },
  pages: [
    {
      id: "home",
      path: "/",
      title: t("الرئيسية", "Home"),
      sections: [
        {
          id: "hero",
          kind: "hero",
          background: "brand",
          layout: "split",
          eyebrow: t("أبوظبي", "Abu Dhabi"),
          title: t("سباحة وتنس لكل الأعمار", "Swim and tennis for every age"),
          subtitle: t(
            "حصص سباحة وتنس بإشراف مدربين في السعديات، بعد المدرسة وصباح السبت.",
            "Coached swimming and tennis on Saadiyat, after school and on Saturday mornings.",
          ),
          cta: TRIAL,
          secondary: link("شاهدوا البرامج", "See the programmes", "/programmes"),
        },
        {
          id: "nums",
          kind: "numbers",
          items: [
            { value: t("1:6", "1:6"), label: t("مدرب لكل ستة سبّاحين", "Coach to swimmers") },
            { value: t("2", "2"), label: t("رياضتان", "Sports") },
            { value: t("25 م", "25 m"), label: t("مسبح داخلي", "Indoor pool") },
            { value: t("9", "9"), label: t("سنوات من التدريب", "Years coaching") },
          ],
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          title: t("اختاروا المجموعة المناسبة", "Find the right group"),
          intro: t(
            "مجموعات حسب العمر والمستوى. تبدأ كل مجموعة بحصة تجريبية مجانية.",
            "Groups by age and level. Every group starts with a free trial session.",
          ),
          showFee: false,
          register: link("سجّلوا", "Register", "/register"),
        },
        {
          id: "why",
          kind: "features",
          title: t("لماذا تختارنا العائلات", "Why families choose us"),
          items: [
            {
              icon: "coach",
              title: t("مدربون معتمدون", "Qualified coaches"),
              body: t(
                "كل مدرب يحمل شهادة إنقاذ وإسعافات أولية سارية.",
                "Every coach holds a current lifeguard and first aid certificate.",
              ),
            },
            {
              icon: "programme-team",
              title: t("مجموعات صغيرة", "Small groups"),
              body: t(
                "ستة سبّاحين كحد أقصى لكل مدرب في المسبح.",
                "Six swimmers per coach at most in the pool.",
              ),
            },
            {
              icon: "report",
              title: t("تقدّم واضح", "Progress you can see"),
              body: t(
                "تتابع العائلات الحضور والتقدّم في تطبيق Academorix.",
                "Families follow attendance and progress in the Academorix app.",
              ),
            },
          ],
        },
        {
          id: "sched",
          kind: "schedule",
          anchor: "timetable",
          title: t("هذا الأسبوع", "This week"),
          weekStart: "sat",
        },
        {
          id: "trials",
          kind: "trials",
          title: t("حصص تجريبية قادمة", "Upcoming trial sessions"),
          booking: link("احجزوا مكانًا", "Book a place", "https://book.dunes.example/trial"),
        },
        { id: "where", kind: "branches", title: t("أين نتدرّب", "Where we train") },
        {
          id: "faq",
          kind: "faq",
          title: t("أسئلة العائلات", "Questions families ask"),
          items: [
            {
              question: t(
                "ماذا يحضر طفلي إلى حصة السباحة؟",
                "What should my child bring to swimming?",
              ),
              answer: t(
                "ملابس سباحة ومنشفة وقبعة سباحة. نوفّر النظارات وأدوات الطفو.",
                "A swimsuit, a towel and a swim cap. We provide goggles and floats.",
              ),
            },
            {
              question: t("هل يمكنني مشاهدة الحصة؟", "Can I watch the session?"),
              answer: t(
                "نعم، هناك منطقة جلوس للعائلات بجانب المسبح والملاعب.",
                "Yes. There is a seating area for families beside the pool and the courts.",
              ),
            },
            {
              question: t("ماذا لو فاتت طفلي حصة؟", "What if my child misses a session?"),
              answer: t(
                "أخبرونا قبل يوم وسنقترح حصة تعويضية في الأسبوع نفسه إن توفّر مكان.",
                "Tell us a day before and we will offer a catch-up session the same week when there is a place.",
              ),
            },
          ],
        },
        {
          id: "app",
          kind: "app",
          title: t(
            "حمّلوا تطبيق Academorix، ثم ابحثوا عن الكثبان للسباحة والتنس",
            "Get the Academorix app, then find Dunes Swim and Tennis",
          ),
          intro: t(
            "تستخدم الكثبان للسباحة والتنس تطبيق Academorix للعائلات. يفتح هذا الرابط التطبيق وأكاديميتنا مختارة، فلا تحتاجون إلى كتابة أي عنوان.",
            "Dunes Swim and Tennis uses the Academorix app for families. This link opens it with Dunes Swim and Tennis already chosen, so there is no address to type.",
          ),
        },
        {
          id: "cta",
          kind: "cta",
          tone: "brand",
          title: t("جاهزون للبدء؟", "Ready to start?"),
          body: t(
            "احجزوا حصة تجريبية مجانية في دقيقتين.",
            "Book a free trial session in two minutes.",
          ),
          link: TRIAL,
          secondary: link("اتصلوا بنا", "Call us", "tel:+97125550130"),
        },
      ],
    },
    {
      id: "programmes",
      path: "/programmes",
      title: t("البرامج", "Programmes"),
      sections: [
        {
          id: "ph",
          kind: "hero",
          background: "brand",
          layout: "start",
          title: t("البرامج", "Programmes"),
          subtitle: t(
            "السباحة للأعمار من 4 إلى 11 والتنس من 6 إلى 15.",
            "Swimming for ages 4 to 11 and tennis for ages 6 to 15.",
          ),
        },
        {
          id: "plist",
          kind: "programmes",
          title: t("كل المجموعات", "Every group"),
          showFee: false,
          register: link("سجّلوا", "Register", "/register"),
        },
        {
          id: "fees",
          kind: "fees",
          anchor: "fees",
          title: t("الرسوم", "Fees"),
          note: t(
            "اسألونا عن المجموعة المناسبة لعمر طفلكم ومستواه.",
            "Ask us which group fits your child's age and level.",
          ),
        },
      ],
    },
    {
      id: "timetable",
      path: "/timetable",
      title: t("الجدول", "Timetable"),
      sections: [
        {
          id: "th",
          kind: "hero",
          background: "brand",
          layout: "start",
          title: t("الجدول الأسبوعي", "Weekly timetable"),
          subtitle: t(
            "الأوقات بتوقيت أبوظبي. قد تتغيّر في العطل المدرسية.",
            "Times are Abu Dhabi time. They can change in school holidays.",
          ),
        },
        { id: "tt", kind: "schedule", title: t("هذا الأسبوع", "This week"), weekStart: "sat" },
      ],
    },
    {
      id: "coaches",
      path: "/coaches",
      title: t("المدربون", "Coaches"),
      sections: [
        {
          id: "chh",
          kind: "hero",
          background: "brand",
          layout: "start",
          title: t("مدربونا", "Our coaches"),
          subtitle: t(
            "مدربون معتمدون يعرفون كل طفل باسمه.",
            "Qualified coaches who know every child by name.",
          ),
        },
        {
          id: "cht",
          kind: "text",
          title: t("تدريب بهدوء وثقة", "Calm, confident coaching"),
          body: t(
            "تقود هناء فريق السباحة منذ افتتاح الأكاديمية، ومايا تدرّب التنس للأعمار من 6 إلى 15.\n\nيتدرّب مدربونا كل فصل على السلامة في الماء والإسعافات الأولية.",
            "Hana has led our swimming since the academy opened, and Maya coaches tennis for ages 6 to 15.\n\nOur coaches train in water safety and first aid every term.",
          ),
          image: {
            asset: "coach-hana",
            alt: t(
              "هناء، مدربة السباحة الأولى، بقميص الأكاديمية",
              "Hana, the head swimming coach, in her academy polo",
            ),
          },
          imageSide: "end",
        },
        {
          id: "team",
          kind: "coaches",
          title: t("فريق التدريب", "The coaching team"),
        },
      ],
    },
    {
      id: "about",
      path: "/about",
      title: t("من نحن", "About"),
      sections: [
        {
          id: "ah",
          kind: "hero",
          background: "brand",
          layout: "start",
          title: t("عن الكثبان", "About Dunes"),
        },
        {
          id: "at",
          kind: "text",
          title: t("قصتنا", "Our story"),
          body: t(
            "بدأنا عام 2017 بمسبح واحد وأربع مجموعات سباحة.\n\nاليوم ندرّب السباحة والتنس في السعديات، ونحافظ على مجموعات صغيرة ليتعلّم كل طفل بأمان وثقة.",
            "We started in 2017 with one pool and four swimming groups.\n\nToday we coach swimming and tennis on Saadiyat, and keep groups small so every child learns safely and with confidence.",
          ),
        },
        {
          id: "anum",
          kind: "numbers",
          items: [
            { value: t("2017", "2017"), label: t("سنة التأسيس", "Founded") },
            { value: t("4", "4"), label: t("مجموعات", "Groups") },
            { value: t("1:6", "1:6"), label: t("مدرب لكل ستة سبّاحين", "Coach to swimmers") },
          ],
        },
      ],
    },
    {
      id: "contact",
      path: "/contact",
      title: t("تواصلوا معنا", "Contact"),
      sections: [
        {
          id: "cth",
          kind: "hero",
          background: "brand",
          layout: "start",
          title: t("تواصلوا معنا", "Contact us"),
          subtitle: t("زورونا أو اتصلوا بنا", "Visit or call"),
        },
        {
          id: "ct",
          kind: "contact",
          title: t("زورونا أو اتصلوا", "Visit or call"),
          email: "hello@dunes-swim.example",
          phone: "+971 2 555 0130",
          address: t("المنطقة الثقافية في السعديات", "Saadiyat Cultural District"),
          city: t("أبوظبي", "Abu Dhabi"),
          country: "AE",
        },
        {
          id: "cform",
          kind: "form",
          variant: "enquiry",
          title: t("اطرحوا سؤالًا", "Ask a question"),
          intro: t("نردّ خلال يوم عمل واحد.", "We reply within one working day."),
        },
        { id: "cbr", kind: "branches", title: t("الفروع", "Branches") },
      ],
    },
    {
      id: "privacy",
      path: "/privacy",
      title: t("الخصوصية", "Privacy"),
      sections: [
        {
          id: "pv",
          kind: "text",
          title: t("الخصوصية", "Privacy"),
          body: t(
            "نستخدم بياناتكم لتسجيل طفلكم وتنظيم الحصص والتواصل معكم فقط. تُحفظ البيانات في الإمارات العربية المتحدة ولا نبيعها لأي جهة.\n\nلطلب نسخة من بياناتكم أو حذفها، راسلونا على hello@dunes-swim.example.",
            "We use your details only to register your child, run sessions and contact you. Data is kept in the United Arab Emirates and never sold.\n\nTo ask for a copy of your data or to delete it, write to hello@dunes-swim.example.",
          ),
        },
      ],
    },
    {
      id: "terms",
      path: "/terms",
      title: t("الشروط", "Terms"),
      sections: [
        {
          id: "tm1",
          kind: "text",
          title: t("الشروط", "Terms"),
          body: t(
            "تُدفع الرسوم الشهرية في أول كل شهر، ورسوم الفصل في بدايته. يمكن إلغاء الاشتراك بإشعار قبل أسبوعين.\n\nيجب أن يرافق ولي الأمر الأطفال دون 8 سنوات حتى بداية الحصة.",
            "Monthly fees are due on the 1st, term fees at the start of each term. You can cancel with two weeks' notice.\n\nChildren under 8 stay with a parent until the session starts.",
          ),
        },
      ],
    },
  ],
};

export const DUNES_NEWS: SeedNewsPost[] = [];
