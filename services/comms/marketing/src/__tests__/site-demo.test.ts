import { writeFileSync } from "node:fs";

import type { SiteDocumentV2 } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { commerce, marketing, scheduling, tenancy } from "~encore/clients";

import { idem } from "../../../../lib/testing";
import {
  dayFromNow,
  opsWorld,
  weekdayOf,
} from "../../../../academy/scheduling/src/__tests__/test-world";
import { publishSiteV2 } from "./test-fixtures";

/*
 * Not a check: the demo academy for the Stage 1 screenshots (plan sites-builder §14). Skipped
 * unless SITES_DEMO_DUMP names a file. It builds an academy through the services' own endpoints,
 * publishes a full redesigned site and writes the REAL public answers (`/sites/resolve` with
 * accept=v2, `/sites/data`) to that file, so the screenshots show what the backend serves.
 */

const DUMP = process.env.SITES_DEMO_DUMP;
const RSVP = { required: false, opensDaysBefore: 7, closesHoursBefore: 2, reminderHoursBefore: 24 };

describe.skipIf(!DUMP)("demo site for screenshots", () => {
  it("publishes a demo academy and dumps its public answers", async () => {
    const w = // A properly cased name for the screenshots; the slug ("falcons" + random suffix) keeps the
      // academy unique per run.
      await opsWorld("falcons", { name: "Falcons Football Academy" });
    const { academy } = await tenancy.academyProfile({ tenantId: w.tenantId });
    const host = `${academy!.slug}.sites.academorix.test`;
    const plan = async (name: string, minor: number) =>
      (
        await commerce.upsertPlan(
          {
            idempotencyKey: idem(),
            name,
            cadence: "monthly",
            priceMinor: minor,
            currency: "AED",
            description: "staff note",
            active: true,
          },
          { authData: w.owner },
        )
      ).id;
    const juniorPlan = await plan("Juniors monthly (staff)", 85_000);
    const youthPlan = await plan("Youth monthly (staff)", 110_000);
    for (const [t, cap, min, max, p, price] of [
      [w.u10, 14, 8, 11, juniorPlan, 85_000],
      [w.u12, 16, 12, 16, youthPlan, 110_000],
    ] as const)
      await tenancy.saveTeam(
        {
          teamId: t.id,
          name: `internal ${t.id}`,
          sportKey: "football",
          ageGroup: "U",
          level: "development",
          capacity: cap,
          status: "active",
          seasonId: null,
          ageRule: { cutoff: "2026-09-01", minAge: min, maxAge: max },
          registrationWindow: {
            id: `win_${t.id.slice(4)}`,
            name: "Autumn",
            capacity: cap,
            registered: cap === 16 ? 14 : 6,
            closesAt: new Date(Date.now() + 40 * 86_400_000).toISOString(),
          },
          plan: { id: p, name: "internal", price: { amountMinor: price, currency: "AED" } },
          coaches: [],
        },
        { authData: w.owner },
      );
    const series = async (
      teamId: string,
      days: number[],
      hhmm: string,
      minutes: number,
      coach: string,
    ) =>
      scheduling.createSessions(
        {
          idempotencyKey: idem(),
          teamId,
          kind: "training",
          title: "internal",
          startLocal: `${dayFromNow(days[0]!)}T${hhmm}`,
          durationMinutes: minutes,
          resourceIds: [w.resources.pitch1],
          coachStaffIds: [coach],
          recurrence: {
            frequency: "weekly",
            interval: 1,
            weekdays: days.map(weekdayOf),
            until: null,
            count: null,
          },
          skipBreaks: true,
          rsvp: RSVP,
          acknowledgeWarnings: true,
        },
        { authData: w.owner },
      );
    await series(w.u10.id, [2, 4], "17:00", 75, w.staff.head);
    await series(w.u12.id, [3, 5], "18:30", 90, w.staff.u12);
    const trial = async (days: number, hhmm: string) => {
      const id = (
        await scheduling.createSessions(
          {
            idempotencyKey: idem(),
            teamId: w.u10.id,
            kind: "trial",
            title: "internal",
            startLocal: `${dayFromNow(days)}T${hhmm}`,
            durationMinutes: 60,
            resourceIds: [w.resources.pitch2],
            coachStaffIds: [w.staff.head],
            recurrence: null,
            skipBreaks: true,
            rsvp: RSVP,
            acknowledgeWarnings: true,
          },
          { authData: w.owner },
        )
      ).eventIds[0]!;
      await scheduling.setSessionBooking(
        { idempotencyKey: idem(), id, bookable: true, capacity: 12 },
        { authData: w.owner },
      );
      return id;
    };
    const t1 = await trial(9, "09:00");
    const t2 = await trial(10, "16:00");

    const book = {
      label: { en: "Book a free trial", ar: "احجز حصة مجانية", ru: "Записаться на пробное" },
      href: "/#trials",
    };
    const doc: SiteDocumentV2 = {
      schema: 2,
      defaultLocale: "en",
      locales: ["en", "ar", "ru"],
      design: { preset: "bold", mode: "system" },
      announcement: {
        text: {
          en: "Free trial week for new players.",
          ar: "أسبوع التجربة المجانية للاعبين الجدد.",
          ru: "Неделя бесплатных пробных занятий.",
        },
        link: {
          label: { en: "Book a place", ar: "احجز مكانًا", ru: "Записаться" },
          href: "/#trials",
        },
      },
      header: {
        links: [
          { label: { en: "Programmes", ar: "البرامج", ru: "Программы" }, href: "/#programmes" },
          { label: { en: "Schedule", ar: "الجدول", ru: "Расписание" }, href: "/#schedule" },
          { label: { en: "Trials", ar: "الحصص التجريبية", ru: "Пробные" }, href: "/#trials" },
          { label: { en: "Fees", ar: "الرسوم", ru: "Цены" }, href: "/#fees" },
        ],
        button: book,
      },
      footer: {
        links: [],
        tagline: {
          en: "Football for ages 8 to 16.",
          ar: "كرة القدم للأعمار من 8 إلى 16.",
          ru: "Футбол для детей 8–16 лет.",
        },
      },
      pages: [
        {
          id: "home",
          path: "/",
          title: { en: "Home", ar: "الرئيسية", ru: "Главная" },
          sections: [
            {
              id: "hero",
              kind: "hero",
              background: "pattern",
              layout: "split",
              eyebrow: { en: "Ages 8 to 16", ar: "الأعمار من 8 إلى 16", ru: "Возраст 8–16 лет" },
              title: { en: "Train like a falcon", ar: "تدرّب كالصقر", ru: "Тренируйся как сокол" },
              subtitle: {
                en: "Small groups, licensed coaches and a clear path from first touch to match day.",
                ar: "مجموعات صغيرة ومدربون مرخّصون وطريق واضح من أول لمسة إلى يوم المباراة.",
                ru: "Небольшие группы, лицензированные тренеры и понятный путь от первого касания до матча.",
              },
              cta: book,
              secondary: {
                label: { en: "See programmes", ar: "شاهد البرامج", ru: "Программы" },
                href: "/#programmes",
              },
            },
            {
              id: "nums",
              kind: "numbers",
              items: [
                {
                  value: { en: "1:10" },
                  label: {
                    en: "coach to player ratio, at most",
                    ar: "مدرب لكل 10 لاعبين كحد أقصى",
                    ru: "тренер на 10 игроков, не больше",
                  },
                },
                {
                  value: { en: "6" },
                  label: { en: "sessions a week", ar: "حصص أسبوعيًا", ru: "тренировок в неделю" },
                },
                {
                  value: { en: "2" },
                  label: { en: "age groups", ar: "فئتان عمريتان", ru: "возрастные группы" },
                },
              ],
            },
            {
              id: "progs",
              kind: "programmes",
              anchor: "programmes",
              title: {
                en: "A group for every age",
                ar: "مجموعة لكل عمر",
                ru: "Группа для любого возраста",
              },
              showFee: true,
              register: {
                label: { en: "Register", ar: "سجّل", ru: "Записаться" },
                href: "/#trials",
              },
              items: [
                {
                  ref: w.u10.id,
                  label: { en: "Juniors", ar: "الناشئون", ru: "Юниоры" },
                  description: {
                    en: "Passing, positioning and small-sided matches.",
                    ar: "التمرير والتمركز ومباريات المجموعات الصغيرة.",
                    ru: "Передачи, позиционная игра и игры в малых составах.",
                  },
                },
                {
                  ref: w.u12.id,
                  label: { en: "Youth", ar: "الشباب", ru: "Молодёжь" },
                  description: {
                    en: "Tactical training and league matches at the weekend.",
                    ar: "تدريب تكتيكي ومباريات الدوري في عطلة نهاية الأسبوع.",
                    ru: "Тактика и матчи лиги по выходным.",
                  },
                },
              ],
            },
            {
              id: "week",
              kind: "schedule",
              anchor: "schedule",
              title: { en: "Weekly schedule", ar: "الجدول الأسبوعي", ru: "Расписание на неделю" },
              weekStart: "sun",
              items: [
                { ref: w.u10.id, label: { en: "Juniors", ar: "الناشئون", ru: "Юниоры" } },
                { ref: w.u12.id, label: { en: "Youth", ar: "الشباب", ru: "Молодёжь" } },
              ],
            },
            {
              id: "trials",
              kind: "trials",
              anchor: "trials",
              title: {
                en: "Trials and open days",
                ar: "الحصص التجريبية والأيام المفتوحة",
                ru: "Пробные занятия",
              },
              booking: {
                label: { en: "Book a place", ar: "احجز مكانًا", ru: "Записаться" },
                href: "mailto:hello@falcons.example",
              },
              items: [
                {
                  ref: t1,
                  label: {
                    en: "Free trial, ages 8 to 11",
                    ar: "حصة مجانية للأعمار من 8 إلى 11",
                    ru: "Бесплатное пробное, 8–11 лет",
                  },
                  place: { en: "Main pitch", ar: "الملعب الرئيسي", ru: "Главное поле" },
                },
                {
                  ref: t2,
                  label: {
                    en: "Open evening for parents",
                    ar: "أمسية مفتوحة للأهالي",
                    ru: "День открытых дверей для родителей",
                  },
                  place: { en: "Main pitch", ar: "الملعب الرئيسي", ru: "Главное поле" },
                },
              ],
            },
            {
              id: "fees",
              kind: "fees",
              anchor: "fees",
              title: { en: "Fees", ar: "الرسوم", ru: "Стоимость" },
              note: {
                en: "Prices exclude VAT.",
                ar: "الأسعار لا تشمل ضريبة القيمة المضافة.",
                ru: "Цены без НДС.",
              },
              items: [
                {
                  ref: juniorPlan,
                  label: {
                    en: "Juniors membership",
                    ar: "عضوية الناشئين",
                    ru: "Абонемент «Юниоры»",
                  },
                },
                {
                  ref: youthPlan,
                  label: { en: "Youth membership", ar: "عضوية الشباب", ru: "Абонемент «Молодёжь»" },
                },
              ],
            },
            {
              id: "why",
              kind: "features",
              tone: "dark",
              title: {
                en: "Safe, clear and well run",
                ar: "آمن وواضح ومنظّم",
                ru: "Безопасно, понятно, организованно",
              },
              items: [
                {
                  title: { en: "Safe pick-up", ar: "استلام آمن", ru: "Безопасный забор" },
                  body: {
                    en: "Only people you name can collect your child.",
                    ar: "لا يستلم طفلك إلا من تحددهم.",
                    ru: "Ребёнка заберут только те, кого вы указали.",
                  },
                },
                {
                  title: { en: "Progress you can see", ar: "تقدّم تراه", ru: "Видимый прогресс" },
                  body: {
                    en: "A player card each term.",
                    ar: "بطاقة لاعب كل فصل.",
                    ru: "Карточка игрока каждую четверть.",
                  },
                },
                {
                  title: {
                    en: "Everything in one app",
                    ar: "كل شيء في تطبيق واحد",
                    ru: "Всё в одном приложении",
                  },
                  body: {
                    en: "Schedule, messages and invoices.",
                    ar: "الجدول والرسائل والفواتير.",
                    ru: "Расписание, сообщения и счета.",
                  },
                },
              ],
            },
            {
              id: "faq",
              kind: "faq",
              title: {
                en: "Questions parents ask",
                ar: "أسئلة يطرحها الأهالي",
                ru: "Вопросы родителей",
              },
              items: [
                {
                  question: {
                    en: "Can my child try a session first?",
                    ar: "هل يمكن لطفلي تجربة حصة أولًا؟",
                    ru: "Можно сначала прийти на пробное?",
                  },
                  answer: {
                    en: "Yes. The first session is free.",
                    ar: "نعم، الحصة الأولى مجانية.",
                    ru: "Да, первое занятие бесплатно.",
                  },
                },
                {
                  question: {
                    en: "What should they bring?",
                    ar: "ماذا يحضر طفلي؟",
                    ru: "Что взять с собой?",
                  },
                  answer: {
                    en: "Boots, shin pads and water.",
                    ar: "حذاء رياضي وواقيات الساق وماء.",
                    ru: "Бутсы, щитки и воду.",
                  },
                },
              ],
            },
            {
              id: "cta",
              kind: "cta",
              tone: "brand",
              title: { en: "Ready to join?", ar: "مستعد للانضمام؟", ru: "Готовы присоединиться?" },
              body: {
                en: "Book a free trial. It takes two minutes.",
                ar: "احجز حصة مجانية في دقيقتين.",
                ru: "Запишитесь на пробное за две минуты.",
              },
              link: book,
            },
            {
              id: "contact",
              kind: "contact",
              title: { en: "Find us", ar: "موقعنا", ru: "Как нас найти" },
              email: "hello@falcons.example",
              phone: "+971 4 555 0142",
              address: {
                en: "Street 12, Al Barsha",
                ar: "شارع 12، البرشاء",
                ru: "Улица 12, Аль-Барша",
              },
              city: { en: "Dubai", ar: "دبي", ru: "Дубай" },
            },
          ],
        },
      ],
      seo: {
        title: {
          en: "Falcons Football Academy",
          ar: "أكاديمية الصقور لكرة القدم",
          ru: "Футбольная академия «Соколы»",
        },
      },
    };
    const saved = await marketing.saveSiteV2(
      { idempotencyKey: idem(), version: 0, draft: doc },
      { authData: w.owner },
    );
    await publishSiteV2({ idempotencyKey: idem(), version: saved.version }, { authData: w.owner });
    const resolve = await marketing.resolveSite({ host, accept: "v2" });
    const data = await marketing.siteData({ host });
    expect(resolve.renderer).toBe("v2");
    writeFileSync(DUMP!, JSON.stringify({ host, resolve, data }, null, 2));
  });
});
