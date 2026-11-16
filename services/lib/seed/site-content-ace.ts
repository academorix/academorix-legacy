import type { SiteText } from "@academorix/domain";

import type { SeedNewsPost, SeedSiteContent } from "./site-content-elite";

/*
 * Ace Tennis Club's website words (the demo world's website step, ./site-seed.ts): English first,
 * then Arabic, on the Night preset with the club's purple. Arabic is a draft for a native read.
 * Fictional club: the phone number is a placeholder and the email ends in `.example`.
 */

const t = (en: string, ar: string): SiteText => ({ en, ar });
const link = (en: string, ar: string, href: string) => ({ label: t(en, ar), href });

const TRIAL = link("Book a taster", "احجزوا حصة تجريبية", "/trial");

export const ACE_SITE: SeedSiteContent = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar"],
  design: { preset: "night", mode: "dark" },
  announcement: {
    text: t(
      "Squad assessments for the spring term are open.",
      "باب التقييم لفريق فصل الربيع مفتوح الآن.",
    ),
    link: link("Book an assessment", "احجزوا تقييمًا", "/trial"),
  },
  header: {
    links: [
      link("Programmes", "البرامج", "/programmes"),
      link("Coaches", "المدربون", "/#coaches"),
      link("Contact", "تواصلوا معنا", "/contact"),
    ],
    button: TRIAL,
  },
  footer: {
    links: [link("Privacy", "الخصوصية", "/privacy"), link("Terms", "الشروط", "/terms")],
    tagline: t("Tennis for children and adults in Dubai.", "التنس للأطفال والكبار في دبي."),
  },
  seo: {
    title: t("Ace Tennis Club", "نادي إيس للتنس"),
    description: t(
      "Mini tennis, a performance squad and adult cardio tennis in Dubai.",
      "التنس المصغّر وفريق الأداء وتنس اللياقة للكبار في دبي.",
    ),
  },
  pages: [
    {
      id: "home",
      path: "/",
      title: t("Home", "الرئيسية"),
      sections: [
        {
          id: "hero",
          kind: "hero",
          background: "pattern",
          layout: "center",
          eyebrow: t("Dubai", "دبي"),
          title: t("Play your best tennis", "العبوا أفضل تنس لديكم"),
          subtitle: t(
            "From the first rally to tournament play, coached on four courts.",
            "من أول تبادل للكرة إلى البطولات، بإشراف مدربين على أربعة ملاعب.",
          ),
          cta: TRIAL,
          secondary: link("See the programmes", "شاهدوا البرامج", "/programmes"),
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          title: t("Programmes", "البرامج"),
          showFee: true,
          register: link("Register", "سجّلوا", "/register"),
        },
        {
          id: "sched",
          kind: "schedule",
          anchor: "timetable",
          title: t("This week", "هذا الأسبوع"),
          weekStart: "mon",
        },
        {
          id: "trials",
          kind: "trials",
          title: t("Tasters and assessments", "الحصص التجريبية والتقييم"),
          booking: link("Book a place", "احجزوا مكانًا", "/trial"),
        },
        {
          id: "cht",
          kind: "text",
          title: t("Coached by players", "مدربون لاعبون"),
          body: t(
            "Faisal played on the tour for eight years before he started coaching. He runs the performance squad and the adult evenings.",
            "لعب فيصل في البطولات ثماني سنوات قبل أن يبدأ التدريب. يقود فريق الأداء وأمسيات الكبار.",
          ),
          image: {
            asset: "coach-faisal",
            alt: t(
              "Faisal, the head coach, on court in a club polo",
              "فيصل، المدرب الأول، في الملعب بقميص النادي",
            ),
          },
          imageSide: "end",
        },
        {
          id: "team",
          kind: "coaches",
          anchor: "coaches",
          title: t("Coaches", "المدربون"),
        },
        {
          id: "faq",
          kind: "faq",
          title: t("Questions", "أسئلة"),
          items: [
            {
              question: t("Do I need my own racket?", "هل أحتاج إلى مضرب خاص بي؟"),
              answer: t(
                "No. We lend rackets for tasters and the first month.",
                "لا. نعير المضارب في الحصص التجريبية والشهر الأول.",
              ),
            },
            {
              question: t("How do I join the squad?", "كيف أنضم إلى الفريق؟"),
              answer: t(
                "Book an assessment. The coach will suggest the right group.",
                "احجزوا تقييمًا، وسيقترح المدرب المجموعة المناسبة.",
              ),
            },
          ],
        },
        {
          id: "cta",
          kind: "cta",
          tone: "brand",
          title: t("Try a session", "جرّبوا حصة"),
          body: t("Pick a squad and book a trial session.", "اختاروا فريقًا واحجزوا حصة تجريبية."),
          link: TRIAL,
        },
      ],
    },
    {
      id: "programmes",
      path: "/programmes",
      title: t("Programmes", "البرامج"),
      sections: [
        {
          id: "ph",
          kind: "hero",
          background: "pattern",
          layout: "start",
          title: t("Programmes", "البرامج"),
          subtitle: t(
            "Mini tennis from 5, the squad from 11 and cardio tennis for adults.",
            "التنس المصغّر من 5 سنوات والفريق من 11 وتنس اللياقة للكبار.",
          ),
        },
        {
          id: "plist",
          kind: "programmes",
          title: t("Every group", "كل المجموعات"),
          showFee: true,
          register: link("Register", "سجّلوا", "/register"),
        },
        {
          id: "fees",
          kind: "fees",
          anchor: "fees",
          title: t("Fees", "الرسوم"),
          note: t(
            "Ask us which squad fits your player's level.",
            "اسألونا عن الفريق المناسب لمستوى لاعبكم.",
          ),
        },
      ],
    },
    {
      id: "contact",
      path: "/contact",
      title: t("Contact", "تواصلوا معنا"),
      sections: [
        {
          id: "cth",
          kind: "hero",
          background: "pattern",
          layout: "start",
          title: t("Contact us", "تواصلوا معنا"),
        },
        {
          id: "ct",
          kind: "contact",
          title: t("Visit or call", "زورونا أو اتصلوا"),
          email: "hello@ace-tennis.example",
          phone: "+971 4 555 0120",
          address: t("Club Road, Al Barsha South", "شارع النادي، البرشاء جنوب"),
          city: t("Dubai", "دبي"),
          country: "AE",
        },
      ],
    },
    {
      id: "privacy",
      path: "/privacy",
      title: t("Privacy", "الخصوصية"),
      sections: [
        {
          id: "pv",
          kind: "text",
          title: t("Privacy", "الخصوصية"),
          body: t(
            "We use your details only to book sessions and contact you. Data is kept in the United Arab Emirates and never sold. Write to hello@ace-tennis.example to see or delete it.",
            "نستخدم بياناتكم فقط لحجز الحصص والتواصل معكم. تُحفظ البيانات في الإمارات العربية المتحدة ولا نبيعها. راسلونا على hello@ace-tennis.example للاطلاع عليها أو حذفها.",
          ),
        },
      ],
    },
    {
      id: "terms",
      path: "/terms",
      title: t("Terms", "الشروط"),
      sections: [
        {
          id: "tm1",
          kind: "text",
          title: t("Terms", "الشروط"),
          body: t(
            "Fees are due at the start of each month or term. Cancel with two weeks' notice. Sessions lost to weather are made up within the term.",
            "تُدفع الرسوم في بداية كل شهر أو فصل. يمكن الإلغاء بإشعار قبل أسبوعين. تُعوَّض الحصص التي يلغيها الطقس خلال الفصل.",
          ),
        },
      ],
    },
  ],
};

export const ACE_NEWS: SeedNewsPost[] = [];
