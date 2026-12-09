import type { SiteDocumentV2, SiteLink, SitePageV2, SiteText } from "@academorix/domain";

/*
 * Elite Sports Academy's website words (the demo world's website step, ./site-seed.ts): the
 * pages, header, footer and news posts as the editor would write them, in English, Arabic and
 * Russian. Drafted from the design boards' copy and the local sample (apps/sites/sites/scripts/dev-api.mjs);
 * Arabic and Russian are drafts for a native read. Fictional academy: phone numbers are
 * placeholders and emails end in `.example`.
 *
 * Pictures are named by their seed asset (`{ asset, alt }`, ./assets/site/<asset>.webp); the step
 * swaps each for the registered website picture. Live sections carry no `items` here: the step
 * adds the academy's chosen records by section id.
 */

/** A picture slot before the step registers it: the asset's file name and its description. */
export interface SeedPicture {
  asset: string;
  alt: SiteText;
}

/** The document as written here: SiteDocumentV2 with pictures as seed assets and no choices. */
export type SeedSiteContent = Omit<SiteDocumentV2, "pages"> & {
  pages: (Omit<SitePageV2, "sections"> & { sections: Record<string, unknown>[] })[];
};

export interface SeedNewsPost {
  slug: string;
  topic: string;
  title: SiteText;
  /** The editor's small markup; a picture inside is `![caption](<asset>)`. */
  body: SiteText;
  cover: string;
  links: SiteLink[];
}

export const ELITE_SITE: SeedSiteContent = {
  schema: 2,
  defaultLocale: "en",
  locales: ["en", "ar", "ru"],
  design: {
    preset: "bold",
    mode: "system",
  },
  announcement: {
    text: {
      en: "Winter camp, 21 to 24 December at Downtown Sports Park.",
      ar: "المخيّم الشتوي من 21 إلى 24 ديسمبر في منتزه داون تاون الرياضي.",
      ru: "Зимний лагерь с 21 по 24 декабря в спортпарке «Даунтаун».",
    },
    link: { label: { en: "See the camp", ar: "تفاصيل المخيّم", ru: "О лагере" }, href: "/camps" },
  },
  header: {
    links: [
      { label: { en: "Programmes", ar: "البرامج", ru: "Программы" }, href: "/programmes" },
      { label: { en: "Timetable", ar: "الجدول", ru: "Расписание" }, href: "/timetable" },
      { label: { en: "Branches", ar: "الفروع", ru: "Филиалы" }, href: "/branches" },
      { label: { en: "Fees", ar: "الرسوم", ru: "Цены" }, href: "/programmes#fees" },
      { label: { en: "Contact", ar: "تواصلوا معنا", ru: "Контакты" }, href: "/contact" },
    ],
    button: {
      label: { en: "Book a free trial", ar: "احجزوا تجربة مجانية", ru: "Бесплатное занятие" },
      href: "/trial",
    },
  },
  footer: {
    links: [
      {
        label: { en: "Camps and events", ar: "المخيّمات والفعاليات", ru: "Лагеря и события" },
        href: "/camps",
      },
      { label: { en: "Coaches", ar: "المدربون", ru: "Тренеры" }, href: "/coaches" },
      { label: { en: "About us", ar: "من نحن", ru: "О нас" }, href: "/about" },
      { label: { en: "News", ar: "الأخبار", ru: "Новости" }, href: "/news" },
      {
        label: { en: "Fixtures and results", ar: "المباريات والنتائج", ru: "Матчи и результаты" },
        href: "/results",
      },
      { label: { en: "Privacy", ar: "الخصوصية", ru: "Конфиденциальность" }, href: "/privacy" },
      { label: { en: "Terms", ar: "الشروط", ru: "Условия" }, href: "/terms" },
    ],
    tagline: {
      en: "Football, swimming, tennis and karate for ages 4 to 16 in Dubai and Riyadh.",
      ar: "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16 في دبي والرياض.",
      ru: "Футбол, плавание, теннис и карате для детей 4–16 лет в Дубае и Эр-Рияде.",
    },
  },
  pages: [
    {
      id: "home",
      path: "/",
      title: {
        en: "Home",
        ar: "الرئيسية",
        ru: "Главная",
      },
      sections: [
        {
          id: "hero",
          kind: "hero",
          eyebrow: {
            en: "Dubai · ages 4 to 16",
            ar: "دبي · من 4 إلى 16 سنة",
            ru: "Дубай · 4–16 лет",
          },
          title: {
            en: "Play more. Grow faster.",
            ar: "العب أكثر. تطوّر أسرع.",
            ru: "Больше игры. Быстрее рост.",
          },
          subtitle: {
            en: "Coached sessions in football, swimming, tennis and karate, four evenings a week and Saturday mornings.",
            ar: "حصص بإشراف مدربين في كرة القدم والسباحة والتنس والكاراتيه، أربع أمسيات في الأسبوع وصباح السبت.",
            ru: "Тренировки по футболу, плаванию, теннису и карате четыре вечера в неделю и по субботам.",
          },
          background: "photo",
          image: {
            asset: "hero-warm-up",
            alt: {
              en: "A boy dribbles a football between cones on a sunlit pitch",
              ar: "صبي يراوغ بالكرة بين الأقماع في ملعب مشمس",
              ru: "Мальчик ведёт мяч между фишками на солнечном поле",
            },
          },
          layout: "start",
          cta: {
            label: {
              en: "Book a free trial",
              ar: "احجزوا تجربة مجانية",
              ru: "Бесплатное занятие",
            },
            href: "/trial",
          },
          secondary: {
            label: {
              en: "See programmes",
              ar: "تصفّح البرامج",
              ru: "Программы",
            },
            href: "/programmes",
          },
        },
        {
          id: "nums",
          kind: "numbers",
          items: [
            {
              value: {
                en: "1:10",
                ar: "1:10",
                ru: "1:10",
              },
              label: {
                en: "Coach to player ratio",
                ar: "مدرب لكل لاعبين",
                ru: "Тренер на игроков",
              },
            },
            {
              value: {
                en: "3",
                ar: "3",
                ru: "3",
              },
              label: {
                en: "Branches in Dubai and Riyadh",
                ar: "فروع في دبي والرياض",
                ru: "Филиала в Дубае и Эр-Рияде",
              },
            },
            {
              value: {
                en: "4",
                ar: "4",
                ru: "4",
              },
              label: {
                en: "Sports",
                ar: "رياضات",
                ru: "Вида спорта",
              },
            },
            {
              value: {
                en: "12",
                ar: "12",
                ru: "12",
              },
              label: {
                en: "Years coaching",
                ar: "عامًا من التدريب",
                ru: "Лет работы",
              },
            },
          ],
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          title: {
            en: "Find the right group",
            ar: "اختاروا المجموعة المناسبة",
            ru: "Выберите группу",
          },
          intro: {
            en: "Groups by age and level. Every new player starts with a free trial.",
            ar: "مجموعات حسب العمر والمستوى. يبدأ كل لاعب جديد بتجربة مجانية.",
            ru: "Группы по возрасту и уровню. Каждый начинает с бесплатного занятия.",
          },
          showFee: true,
          register: {
            label: {
              en: "Register",
              ar: "سجّلوا",
              ru: "Записаться",
            },
            href: "/register",
          },
        },
        {
          id: "why",
          kind: "features",
          title: {
            en: "Why families choose us",
            ar: "لماذا تختارنا العائلات",
            ru: "Почему выбирают нас",
          },
          items: [
            {
              icon: "coach",
              title: {
                en: "Qualified coaches",
                ar: "مدربون مؤهلون",
                ru: "Квалифицированные тренеры",
              },
              body: {
                en: "Every coach holds a current licence, first aid and a background check.",
                ar: "يحمل كل مدرب رخصة سارية وشهادة إسعافات أولية وفحصًا أمنيًا.",
                ru: "У каждого тренера действующая лицензия, первая помощь и проверка.",
              },
            },
            {
              icon: "programme-team",
              title: {
                en: "Small groups",
                ar: "مجموعات صغيرة",
                ru: "Небольшие группы",
              },
              body: {
                en: "Ten players per coach at most, so every child gets attention.",
                ar: "عشرة لاعبين كحد أقصى لكل مدرب، ليحظى كل طفل بالاهتمام.",
                ru: "Не больше десяти игроков на тренера.",
              },
            },
            {
              icon: "report",
              title: {
                en: "Progress you can see",
                ar: "تقدّم واضح",
                ru: "Видимый прогресс",
              },
              body: {
                en: "Families follow attendance and progress in the Academorix app.",
                ar: "تتابع العائلات الحضور والتقدّم في تطبيق أكاديموريكس.",
                ru: "Семьи следят за посещаемостью и прогрессом в приложении Academorix.",
              },
            },
          ],
        },
        {
          id: "sched",
          kind: "schedule",
          anchor: "timetable",
          title: {
            en: "This week",
            ar: "هذا الأسبوع",
            ru: "Эта неделя",
          },
          weekStart: "mon",
        },
        {
          id: "trials",
          kind: "trials",
          title: {
            en: "Upcoming trial sessions",
            ar: "حصص تجريبية قادمة",
            ru: "Ближайшие пробные занятия",
          },
          booking: {
            label: {
              en: "Book a place",
              ar: "احجزوا مكانًا",
              ru: "Записаться",
            },
            href: "https://book.elite.example/trial",
          },
        },
        {
          id: "where",
          kind: "branches",
          title: {
            en: "Where we train",
            ar: "أين نتدرّب",
            ru: "Где мы тренируемся",
          },
        },
        {
          id: "faq",
          kind: "faq",
          title: {
            en: "Questions families ask",
            ar: "أسئلة العائلات",
            ru: "Частые вопросы",
          },
          items: [
            {
              question: {
                en: "What should my child bring?",
                ar: "ماذا يحضر طفلي؟",
                ru: "Что взять с собой?",
              },
              answer: {
                en: "Sports clothes, trainers, a water bottle and a cap for outdoor sessions.",
                ar: "ملابس رياضية وحذاء رياضي وقارورة ماء وقبعة للحصص الخارجية.",
                ru: "Спортивную форму, кроссовки, воду и кепку.",
              },
            },
            {
              question: {
                en: "Can I watch the session?",
                ar: "هل يمكنني مشاهدة الحصة؟",
                ru: "Можно ли смотреть занятие?",
              },
              answer: {
                en: "Yes. Every branch has a seating area for families.",
                ar: "نعم. في كل فرع منطقة جلوس للعائلات.",
                ru: "Да, в каждом филиале есть зона для семей.",
              },
            },
            {
              question: {
                en: "How do I pay?",
                ar: "كيف أدفع؟",
                ru: "Как оплатить?",
              },
              answer: {
                en: "By card in the Academorix app, monthly or by term.",
                ar: "بالبطاقة عبر تطبيق أكاديموريكس، شهريًا أو لكل فصل.",
                ru: "Картой в приложении Academorix, помесячно или за четверть.",
              },
            },
            {
              question: {
                en: "What happens if my child misses a session?",
                ar: "ماذا يحدث إذا تغيّب طفلي عن حصة؟",
                ru: "Что если ребёнок пропустит занятие?",
              },
              answer: {
                en: "Tell the coach in the app before the session. You can make up a missed session in another group of the same level within four weeks, when it has a free place.",
                ar: "أبلغوا المدرب عبر التطبيق قبل الحصة. يمكنكم تعويض الحصة الفائتة في مجموعة أخرى من المستوى نفسه خلال أربعة أسابيع إذا كان فيها مكان شاغر.",
                ru: "Предупредите тренера в приложении до начала занятия. Пропущенное занятие можно отработать в другой группе того же уровня в течение четырёх недель, если там есть свободное место.",
              },
            },
            {
              question: {
                en: "Do you train outdoors in the summer?",
                ar: "هل تتدرّبون في الهواء الطلق صيفًا؟",
                ru: "Тренируетесь ли вы на улице летом?",
              },
              answer: {
                en: "From June to September outdoor sessions move indoors or start after sunset. Coaches call a water break every fifteen minutes all year.",
                ar: "من يونيو إلى سبتمبر تنتقل الحصص الخارجية إلى الداخل أو تبدأ بعد غروب الشمس. ويمنح المدربون استراحة للشرب كل خمس عشرة دقيقة طوال العام.",
                ru: "С июня по сентябрь уличные занятия переходят в помещение или начинаются после заката. Перерыв на воду каждые пятнадцать минут круглый год.",
              },
            },
            {
              question: {
                en: "Can my child move to another group?",
                ar: "هل يمكن لطفلي الانتقال إلى مجموعة أخرى؟",
                ru: "Можно ли перейти в другую группу?",
              },
              answer: {
                en: "Yes. Coaches review every player at the end of each term and suggest a move when a child is ready for the next level.",
                ar: "نعم. يراجع المدربون مستوى كل لاعب في نهاية كل فصل ويقترحون الانتقال عندما يصبح الطفل مستعدًا للمستوى التالي.",
                ru: "Да. В конце каждой четверти тренеры оценивают каждого игрока и предлагают переход, когда ребёнок готов к следующему уровню.",
              },
            },
            {
              question: {
                en: "Is there a discount for brothers and sisters?",
                ar: "هل يوجد خصم للإخوة؟",
                ru: "Есть ли скидка для братьев и сестёр?",
              },
              answer: {
                en: "The second and every further child from one family pays 10% less on monthly and term fees.",
                ar: "يحصل الطفل الثاني وكل طفل بعده من العائلة نفسها على خصم 10% على الرسوم الشهرية والفصلية.",
                ru: "Второй и каждый следующий ребёнок из одной семьи платит на 10% меньше за месяц и за четверть.",
              },
            },
          ],
        },
        {
          id: "gallery",
          kind: "gallery",
          title: {
            en: "A week at the academy",
            ar: "أسبوع في الأكاديمية",
            ru: "Неделя в академии",
          },
          intro: {
            en: "Pictures from our sessions, shared with the families' permission.",
            ar: "صور من حصصنا، تُنشر بإذن العائلات.",
            ru: "Фотографии с наших занятий, опубликованные с согласия семей.",
          },
          items: [
            {
              asset: "hero-warm-up",
              alt: {
                en: "A boy dribbles a football between cones on a sunlit pitch",
                ar: "صبي يراوغ بالكرة بين الأقماع في ملعب مشمس",
                ru: "Мальчик ведёт мяч между фишками на солнечном поле",
              },
            },
            {
              asset: "football-drill",
              alt: {
                en: "A girl runs after the ball during a football drill",
                ar: "فتاة تركض خلف الكرة أثناء تمرين كرة القدم",
                ru: "Девочка бежит за мячом во время футбольного упражнения",
              },
            },
            {
              asset: "tennis-forehand",
              alt: {
                en: "A tennis player stretches for a forehand on the hard court",
                ar: "لاعب تنس يمدّ ذراعه لضربة أمامية على الملعب الصلب",
                ru: "Теннисист тянется к мячу для удара справа на хардовом корте",
              },
            },
            {
              asset: "karate-stance",
              alt: {
                en: "A karate student holds a front stance in the dojo",
                ar: "طالبة كاراتيه تثبت وقفة أمامية في قاعة التدريب",
                ru: "Ученица карате держит переднюю стойку в додзё",
              },
            },
          ],
        },
        {
          id: "reviews",
          kind: "quotes",
          title: {
            en: "What families say",
            ar: "ماذا تقول العائلات",
            ru: "Что говорят семьи",
          },
          items: [
            {
              quote: {
                en: "My son talks about training all week. The coaches know every child by name, and he asks to go even on rainy days.",
                ar: "ابني يتحدّث عن التدريب طوال الأسبوع. يعرف المدربون كل طفل باسمه، وهو يطلب الذهاب حتى في الأيام الممطرة.",
                ru: "Сын целую неделю рассказывает о тренировках. Тренеры знают каждого ребёнка по имени, и он просится на занятия даже в дождь.",
              },
              role: {
                en: "Fatima, parent of an U10 player",
                ar: "فاطمة، والدة لاعب في فئة تحت 10 سنوات",
                ru: "Фатима, мама игрока до 10 лет",
              },
            },
            {
              quote: {
                en: "She was afraid of deep water in September. By December she swam her first length on her own.",
                ar: "كانت تخاف من الماء العميق في سبتمبر، وفي ديسمبر سبحت أول طول للمسبح وحدها.",
                ru: "В сентябре она боялась глубокой воды, а в декабре сама проплыла первую дорожку.",
              },
              role: {
                en: "Parent of a beginner swimmer",
                ar: "وليّة أمر سبّاحة مبتدئة",
                ru: "Мама начинающей пловчихи",
              },
            },
            {
              quote: {
                en: "Booking, payments and the weekly timetable are all in one app, so we never miss a session.",
                ar: "الحجز والدفع والجدول الأسبوعي كلها في تطبيق واحد، فلا تفوتنا أي حصة.",
                ru: "Запись, оплата и расписание в одном приложении, поэтому мы не пропускаем занятия.",
              },
              role: {
                en: "Parent of two tennis players",
                ar: "وليّ أمر لاعبَي تنس",
                ru: "Родитель двух теннисистов",
              },
            },
          ],
        },
        {
          id: "happ",
          kind: "app",
          title: {
            en: "Get the Elite app",
            ar: "حمّلوا تطبيق إيليت",
            ru: "Скачайте приложение Elite",
          },
          intro: {
            en: "Your family's week at Elite Sports Academy, on your phone. Free for families.",
            ar: "أسبوع عائلتكم في أكاديمية إيليت الرياضية على هاتفكم. مجاني للعائلات.",
            ru: "Неделя вашей семьи в Elite Sports Academy в телефоне. Бесплатно для семей.",
          },
        },
        {
          id: "hnews",
          kind: "news",
          title: {
            en: "Latest news",
            ar: "آخر الأخبار",
            ru: "Последние новости",
          },
          show: "latest",
        },
        {
          id: "cta",
          kind: "cta",
          title: {
            en: "Try a session on us",
            ar: "جرّبوا حصة مجانًا",
            ru: "Попробуйте бесплатно",
          },
          body: {
            en: "Pick a day, meet the coach and see if it fits.",
            ar: "اختاروا يومًا، وتعرّفوا على المدرب وجرّبوا.",
            ru: "Выберите день и познакомьтесь с тренером.",
          },
          link: {
            label: {
              en: "Book a free trial",
              ar: "احجزوا تجربة مجانية",
              ru: "Бесплатное занятие",
            },
            href: "/trial",
          },
          secondary: {
            label: {
              en: "Call us",
              ar: "اتصلوا بنا",
              ru: "Позвонить",
            },
            href: "tel:+97145550100",
          },
          tone: "brand",
        },
      ],
      seo: {
        title: {
          en: "Elite Sports Academy, Dubai",
          ar: "أكاديمية إيليت الرياضية، دبي",
          ru: "Elite Sports Academy, Дубай",
        },
        description: {
          en: "Football, swimming, tennis and karate for ages 4 to 16.",
          ar: "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16.",
          ru: "Футбол, плавание, теннис и карате для детей 4–16 лет.",
        },
      },
    },
    {
      id: "programmes",
      path: "/programmes",
      title: {
        en: "Programmes",
        ar: "البرامج",
        ru: "Программы",
      },
      sections: [
        {
          id: "ph",
          kind: "hero",
          title: {
            en: "Programmes",
            ar: "البرامج",
            ru: "Программы",
          },
          subtitle: {
            en: "Groups by age and level, in four sports.",
            ar: "مجموعات حسب العمر والمستوى في أربع رياضات.",
            ru: "Группы по возрасту и уровню.",
          },
          background: "plain",
          layout: "start",
        },
        {
          id: "plist",
          kind: "programmes",
          title: {
            en: "All groups",
            ar: "كل المجموعات",
            ru: "Все группы",
          },
          showFee: true,
          register: {
            label: {
              en: "Register",
              ar: "سجّلوا",
              ru: "Записаться",
            },
            href: "/register",
          },
        },
        {
          id: "fees",
          kind: "fees",
          anchor: "fees",
          title: {
            en: "Fees",
            ar: "الرسوم",
            ru: "Стоимость",
          },
          // No claim about VAT or a discount: those come from Finance's records (the VAT note and
          // the offers), never from words here.
          note: {
            en: "Not sure which group fits? Ask a coach about your child's age and level.",
            ar: "لستم متأكدين من المجموعة المناسبة؟ اسألوا أحد المدربين عن عمر طفلكم ومستواه.",
            ru: "Не уверены, какая группа подойдёт? Спросите тренера о возрасте и уровне вашего ребёнка.",
          },
          offersNote: {
            en: "Offers do not combine. Ask us if you are not sure which one applies to you.",
            ar: "العروض لا تُجمع معًا. اسألونا إن لم تكونوا متأكدين من العرض الذي ينطبق عليكم.",
            ru: "Скидки не суммируются. Спросите нас, если не уверены, какая из них подходит вам.",
          },
        },
        {
          id: "pform",
          kind: "form",
          variant: "trial",
          title: {
            en: "Book a free trial at Downtown",
            ar: "احجزوا تجربة مجانية في داون تاون",
            ru: "Запишитесь на бесплатное занятие в «Даунтаун»",
          },
          intro: {
            en: "Pick one of the football groups at Downtown. A coach will confirm the time.",
            ar: "اختاروا إحدى مجموعات كرة القدم في داون تاون، وسيؤكد لكم أحد المدربين الموعد.",
            ru: "Выберите одну из футбольных групп в «Даунтауне». Тренер подтвердит время.",
          },
          doneText: {
            en: "Thank you. We have your request and a coach will be in touch about the time.",
            ar: "شكرًا لكم. وصلنا طلبكم وسيتواصل معكم أحد المدربين بشأن الموعد.",
            ru: "Спасибо. Мы получили вашу заявку, и тренер свяжется с вами по поводу времени.",
          },
        },
      ],
    },
    {
      id: "timetable",
      path: "/timetable",
      title: {
        en: "Timetable",
        ar: "الجدول",
        ru: "Расписание",
      },
      sections: [
        {
          id: "th",
          kind: "hero",
          title: {
            en: "Timetable",
            ar: "الجدول",
            ru: "Расписание",
          },
          background: "plain",
          layout: "start",
        },
        {
          id: "tt",
          kind: "schedule",
          title: {
            en: "Weekly sessions",
            ar: "الحصص الأسبوعية",
            ru: "Занятия на неделе",
          },
          weekStart: "mon",
        },
      ],
    },
    {
      id: "camps",
      path: "/camps",
      title: {
        en: "Camps",
        ar: "المخيّمات",
        ru: "Лагеря",
      },
      sections: [
        {
          id: "cmh",
          kind: "hero",
          eyebrow: {
            en: "Winter and spring breaks",
            ar: "عطلتا الشتاء والربيع",
            ru: "Зимние и весенние каникулы",
          },
          title: {
            en: "Holiday camps",
            ar: "مخيّمات العطلات",
            ru: "Каникулярные лагеря",
          },
          subtitle: {
            en: "Full mornings of sport for ages 5 to 14 while school is out. Lunch, water and a rest in the shade included.",
            ar: "صباحات كاملة من الرياضة للأعمار من 5 إلى 14 خلال العطلة المدرسية، تشمل الغداء والماء واستراحة في الظل.",
            ru: "Полные утра спорта для детей 5–14 лет на школьных каникулах. Обед, вода и отдых в тени включены.",
          },
          background: "brand",
          layout: "center",
          cta: {
            label: {
              en: "Book a camp week",
              ar: "احجزوا أسبوعًا في المخيّم",
              ru: "Записаться в лагерь",
            },
            href: "/trial",
          },
        },
        {
          id: "cmn",
          kind: "numbers",
          items: [
            {
              value: {
                en: "8:00–13:00",
                ar: "8:00–13:00",
                ru: "8:00–13:00",
              },
              label: {
                en: "Every camp day",
                ar: "كل يوم في المخيّم",
                ru: "Каждый день лагеря",
              },
            },
            {
              value: {
                en: "1:8",
                ar: "1:8",
                ru: "1:8",
              },
              label: {
                en: "Coach to children",
                ar: "مدرب لكل ثمانية أطفال",
                ru: "Тренер на восьмерых детей",
              },
            },
            {
              value: {
                en: "5–14",
                ar: "5–14",
                ru: "5–14",
              },
              label: {
                en: "Ages",
                ar: "الأعمار",
                ru: "Возраст",
              },
            },
          ],
        },
        {
          id: "cmf",
          kind: "features",
          tone: "dark",
          title: {
            en: "A camp day",
            ar: "يوم في المخيّم",
            ru: "День в лагере",
          },
          intro: {
            en: "Every day mixes two sports, a game and a calm hour indoors.",
            ar: "يجمع كل يوم بين رياضتين ولعبة وساعة هادئة في الداخل.",
            ru: "Каждый день: два вида спорта, игра и спокойный час в помещении.",
          },
          items: [
            {
              title: {
                en: "Morning warm-up",
                ar: "الإحماء الصباحي",
                ru: "Утренняя разминка",
              },
              body: {
                en: "Arrival from 7:45, then a coach-led warm-up for every group at 8:00.",
                ar: "الوصول من 7:45، ثم إحماء بقيادة المدرب لكل مجموعة عند 8:00.",
                ru: "Приход с 7:45, в 8:00 разминка с тренером для каждой группы.",
              },
            },
            {
              title: {
                en: "Two sports a day",
                ar: "رياضتان كل يوم",
                ru: "Два вида спорта в день",
              },
              body: {
                en: "Football, swimming, tennis or karate in turn, so every child tries something new.",
                ar: "كرة القدم أو السباحة أو التنس أو الكاراتيه بالتناوب، ليجرّب كل طفل شيئًا جديدًا.",
                ru: "Футбол, плавание, теннис или карате по очереди, чтобы каждый попробовал новое.",
              },
            },
            {
              title: {
                en: "Lunch and rest",
                ar: "الغداء والراحة",
                ru: "Обед и отдых",
              },
              body: {
                en: "A hot lunch at 11:30 and a quiet hour of games and reading in the hall.",
                ar: "غداء ساخن عند 11:30 وساعة هادئة من الألعاب والقراءة في الصالة.",
                ru: "Горячий обед в 11:30 и спокойный час игр и чтения в зале.",
              },
            },
            {
              title: {
                en: "Safe pick-up",
                ar: "استلام آمن",
                ru: "Безопасный выход",
              },
              body: {
                en: "Children leave only with the adults their family has named in the app.",
                ar: "لا يغادر الأطفال إلا مع البالغين الذين سمّتهم عائلاتهم في التطبيق.",
                ru: "Детей отдают только взрослым, которых семья указала в приложении.",
              },
            },
          ],
        },
        {
          id: "open",
          kind: "openday",
          // The step sets the date (the second Saturday from today) and the place (Downtown, its
          // `picks`): the site says the day, the hours and the place itself.
          date: "",
          startTime: "09:00",
          endTime: "13:00",
          title: {
            en: "Try every sport in one morning",
            ar: "جرّبوا كل الرياضات في صباح واحد",
            ru: "Все виды спорта за одно утро",
          },
          cta: {
            label: { en: "Book a place", ar: "احجزوا مكانًا", ru: "Записаться" },
            href: "/trial",
          },
          secondary: {
            label: { en: "Get in touch", ar: "تواصلوا معنا", ru: "Связаться" },
            href: "/contact",
          },
        },
        {
          id: "cme",
          kind: "events",
          title: {
            en: "Camp dates",
            ar: "مواعيد المخيّمات",
            ru: "Даты лагерей",
          },
          items: [
            {
              type: "camp",
              title: {
                en: "Winter camp, week one",
                ar: "مخيّم الشتاء، الأسبوع الأول",
                ru: "Зимний лагерь, первая неделя",
              },
              description: {
                en: "Five mornings of football, swimming and tennis for ages 5 to 14.",
                ar: "خمسة صباحات من كرة القدم والسباحة والتنس للأعمار من 5 إلى 14.",
                ru: "Пять утр футбола, плавания и тенниса для детей 5–14 лет.",
              },
              startsAt: "2026-12-14T08:00",
              endsAt: "2026-12-18T13:00",
              venue: {
                en: "Downtown Sports Park",
                ar: "منتزه داون تاون الرياضي",
                ru: "Спортпарк «Даунтаун»",
              },
              address: {
                en: "Al Wasl Road, Downtown Dubai",
                ar: "شارع الوصل، وسط مدينة دبي",
                ru: "Аль-Васл-роуд, Даунтаун Дубай",
              },
              price: {
                amountMinor: 95000,
                currency: "AED",
              },
              bookingUrl: "/trial",
            },
            {
              type: "camp",
              title: {
                en: "Winter camp, week two",
                ar: "مخيّم الشتاء، الأسبوع الثاني",
                ru: "Зимний лагерь, вторая неделя",
              },
              description: {
                en: "The same mornings at the pool and the sports hall at Dubai Marina.",
                ar: "الصباحات نفسها في المسبح والصالة الرياضية في دبي مارينا.",
                ru: "Те же утра в бассейне и спортзале в Дубай Марине.",
              },
              startsAt: "2026-12-21T08:00",
              endsAt: "2026-12-25T13:00",
              venue: {
                en: "Marina Aquatics Centre",
                ar: "مركز مارينا للرياضات المائية",
                ru: "Водный центр «Марина»",
              },
              address: {
                en: "Marina Walk, Dubai Marina",
                ar: "ممشى المارينا، دبي مارينا",
                ru: "Марина-уок, Дубай Марина",
              },
              price: {
                amountMinor: 95000,
                currency: "AED",
              },
              bookingUrl: "/trial",
            },
            {
              type: "camp",
              title: {
                en: "Spring camp: competition preparation in tennis and swimming for the older age groups",
                ar: "مخيّم الربيع: الاستعداد للمنافسات في التنس والسباحة للفئات العمرية الأكبر",
                ru: "Весенний лагерь: соревновательная подготовка по теннису и плаванию для старших возрастных групп",
              },
              startsAt: "2027-03-22T08:00",
              endsAt: "2027-03-26T13:00",
              venue: {
                en: "Downtown tennis courts",
                ar: "ملاعب التنس في داون تاون",
                ru: "Теннисные корты «Даунтаун»",
              },
              address: {
                en: "Al Wasl Road, Downtown Dubai",
                ar: "شارع الوصل، وسط مدينة دبي",
                ru: "Аль-Васл-роуд, Даунтаун Дубай",
              },
              price: {
                amountMinor: 110000,
                currency: "AED",
              },
              bookingUrl: "/trial",
            },
          ],
        },
        {
          id: "cmv",
          kind: "video",
          title: {
            en: "Winter camp 2025 in two minutes",
            ar: "المخيّم الشتوي 2025 في دقيقتين",
            ru: "Зимний лагерь 2025 за две минуты",
          },
          // A demo link (no real video): the block shows the copied picture with the play mark.
          url: "https://www.youtube.com/watch?v=aXmDemoClip",
          image: {
            asset: "football-drill",
            alt: {
              en: "Camp relay race on the Downtown pitch, frame from the video",
              ar: "سباق تتابع في المخيّم على ملعب داون تاون، لقطة من الفيديو",
              ru: "Эстафета в лагере на поле «Даунтаун», кадр из видео",
            },
          },
        },
        {
          id: "cmd",
          kind: "download",
          title: {
            en: "Winter camp timetable",
            ar: "جدول المخيّم الشتوي",
            ru: "Расписание зимнего лагеря",
          },
          body: {
            en: "Each day's sports, times and what to bring, on one page to print.",
            ar: "رياضات كل يوم ومواعيدها وما يجب إحضاره، في صفحة واحدة للطباعة.",
            ru: "Виды спорта, время и что взять с собой на каждый день, на одной странице для печати.",
          },
          // The step uploads ./assets/site/<download>.pdf and puts the site's key here.
          file: { download: "winter-camp-timetable", name: "winter-camp-timetable.pdf" },
        },
        {
          id: "cmm",
          kind: "map",
          title: {
            en: "Getting to the camp",
            ar: "الوصول إلى المخيّم",
            ru: "Как добраться до лагеря",
          },
          body: {
            en: "Drop-off and pick-up are at the north gate, next to the car park.",
            ar: "التوصيل والاستلام عند البوابة الشمالية بجانب موقف السيارات.",
            ru: "Детей приводят и забирают у северных ворот, рядом с парковкой.",
          },
          place: {
            en: "Downtown Sports Park, north gate",
            ar: "منتزه داون تاون الرياضي، البوابة الشمالية",
            ru: "Спортпарк «Даунтаун», северные ворота",
          },
          url: "https://www.openstreetmap.org/?mlat=25.1950&mlon=55.2790#map=17/25.1950/55.2790",
        },
        {
          id: "cmq",
          kind: "faq",
          title: {
            en: "About the camps",
            ar: "عن المخيّمات",
            ru: "О лагерях",
          },
          items: [
            {
              question: {
                en: "Does my child need to be a member?",
                ar: "هل يجب أن يكون طفلي مشتركًا في الأكاديمية؟",
                ru: "Нужно ли заниматься в академии?",
              },
              answer: {
                en: "No. Camps are open to every child aged 5 to 14, members or not.",
                ar: "لا. المخيّمات مفتوحة لكل طفل من 5 إلى 14 سنة، مشتركًا كان أم لا.",
                ru: "Нет. Лагеря открыты для всех детей 5–14 лет.",
              },
            },
            {
              question: {
                en: "Can I book single days?",
                ar: "هل يمكنني حجز أيام منفردة؟",
                ru: "Можно ли записаться на отдельные дни?",
              },
              answer: {
                en: "Yes, when places are left after the weekly bookings. Ask us for the day rate.",
                ar: "نعم، عندما تتبقى أماكن بعد الحجوزات الأسبوعية. اسألنا عن سعر اليوم الواحد.",
                ru: "Да, если после записи на неделю остаются места. Уточните у нас цену одного дня.",
              },
            },
            {
              question: {
                en: "What should my child bring?",
                ar: "ماذا يحضر طفلي؟",
                ru: "Что взять с собой?",
              },
              answer: {
                en: "Sports clothes, a swimsuit and towel, a cap, sun cream and a refillable water bottle.",
                ar: "ملابس رياضية وملابس سباحة ومنشفة وقبعة وواقي شمس وقارورة ماء قابلة لإعادة التعبئة.",
                ru: "Спортивную форму, купальник и полотенце, кепку, солнцезащитный крем и бутылку для воды.",
              },
            },
          ],
        },
        {
          id: "cmc",
          kind: "cta",
          tone: "plain",
          title: {
            en: "Places go quickly in December",
            ar: "تنفد الأماكن بسرعة في ديسمبر",
            ru: "В декабре места быстро заканчиваются",
          },
          body: {
            en: "Book the week now and add a brother or sister later.",
            ar: "احجزوا الأسبوع الآن وأضيفوا أخًا أو أختًا لاحقًا.",
            ru: "Забронируйте неделю сейчас, брата или сестру можно добавить позже.",
          },
          link: {
            label: {
              en: "Book a camp week",
              ar: "احجزوا أسبوعًا في المخيّم",
              ru: "Записаться в лагерь",
            },
            href: "/trial",
          },
          secondary: {
            label: {
              en: "Ask a question",
              ar: "اطرحوا سؤالًا",
              ru: "Задать вопрос",
            },
            href: "/contact",
          },
        },
      ],
    },
    {
      id: "coaches",
      path: "/coaches",
      title: {
        en: "Coaches",
        ar: "المدربون",
        ru: "Тренеры",
      },
      sections: [
        {
          id: "chh",
          kind: "hero",
          title: {
            en: "Our coaches",
            ar: "مدربونا",
            ru: "Наши тренеры",
          },
          subtitle: {
            en: "Licensed, first-aid trained and background checked.",
            ar: "مرخّصون ومدرّبون على الإسعافات الأولية ومفحوصون أمنيًا.",
            ru: "С лицензией, первой помощью и проверкой.",
          },
          background: "plain",
        },
        {
          id: "cht",
          kind: "text",
          title: {
            en: "How we pick coaches",
            ar: "كيف نختار المدربين",
            ru: "Как мы выбираем тренеров",
          },
          body: {
            en: "Every coach holds a current licence for their sport and first aid.\n\nNew coaches shadow a senior coach for a month before they lead a group.",
            ar: "يحمل كل مدرب رخصة سارية في رياضته وشهادة إسعافات أولية.\n\nيرافق المدربون الجدد مدربًا أقدم لمدة شهر قبل قيادة مجموعة.",
            ru: "У каждого тренера действующая лицензия и первая помощь.\n\nНовые тренеры месяц работают рядом со старшим тренером.",
          },
          image: {
            asset: "coach-omar",
            alt: {
              en: "Omar, the head football coach, on the pitch in his coach's jacket",
              ar: "عمر، مدرب كرة القدم الأول، في الملعب بسترة المدرب",
              ru: "Омар, главный тренер по футболу, на поле в тренерской куртке",
            },
          },
          imageSide: "end",
        },
        {
          id: "team",
          kind: "coaches",
          title: {
            en: "Meet the coaches",
            ar: "تعرّفوا على المدربين",
            ru: "Познакомьтесь с тренерами",
          },
          intro: {
            en: "Six coaches across four sports, each with a current licence and first aid.",
            ar: "ستة مدربين في أربع رياضات، يحمل كل منهم رخصة سارية وشهادة إسعافات أولية.",
            ru: "Шесть тренеров по четырём видам спорта, у каждого действующая лицензия и первая помощь.",
          },
        },
      ],
    },
    {
      id: "about",
      path: "/about",
      title: {
        en: "About",
        ar: "من نحن",
        ru: "О нас",
      },
      sections: [
        {
          id: "ah",
          kind: "hero",
          title: {
            en: "About the academy",
            ar: "عن الأكاديمية",
            ru: "Об академии",
          },
          background: "pattern",
          layout: "start",
        },
        {
          id: "at",
          kind: "text",
          title: {
            en: "Our story",
            ar: "قصتنا",
            ru: "Наша история",
          },
          body: {
            en: "We started with one pitch and twenty players in 2014.\n\nToday three branches in Dubai and Riyadh coach football, swimming, tennis and karate for children aged 4 to 16.\n\nWe keep groups small, train coaches every term and tell families plainly how their child is doing. Many of our first players now help coach the youngest groups.",
            ar: "بدأنا بملعب واحد وعشرين لاعبًا عام 2014.\n\nاليوم ثلاثة فروع في دبي والرياض تدرّب كرة القدم والسباحة والتنس والكاراتيه للأطفال من 4 إلى 16 سنة.\n\nنحافظ على مجموعات صغيرة وندرّب مدربينا كل فصل ونخبر العائلات بوضوح عن تقدّم أطفالهم. ويساعد كثير من لاعبينا الأوائل اليوم في تدريب أصغر المجموعات.",
            ru: "Мы начали с одного поля и двадцати игроков в 2014 году.\n\nСегодня три филиала в Дубае и Эр-Рияде учат футболу, плаванию, теннису и карате детей от 4 до 16 лет.\n\nМы держим группы небольшими, каждую четверть обучаем тренеров и честно рассказываем семьям об успехах ребёнка. Многие наши первые игроки теперь помогают тренировать самых младших.",
          },
        },
        {
          id: "anum",
          kind: "numbers",
          items: [
            {
              value: {
                en: "2014",
                ar: "2014",
                ru: "2014",
              },
              label: {
                en: "Founded",
                ar: "تأسست",
                ru: "Основана",
              },
            },
            {
              value: {
                en: "300+",
                ar: "300+",
                ru: "300+",
              },
              label: {
                en: "Players each week",
                ar: "لاعب أسبوعيًا",
                ru: "Игроков в неделю",
              },
            },
          ],
        },
        {
          id: "aev",
          kind: "events",
          title: {
            en: "Events",
            ar: "الفعاليات",
            ru: "События",
          },
          items: [
            {
              type: "session",
              title: {
                en: "Winter cup",
                ar: "كأس الشتاء",
                ru: "Зимний кубок",
              },
              description: {
                en: "A friendly tournament for all under-10 groups.",
                ar: "بطولة ودية لكل مجموعات تحت 10 سنوات.",
                ru: "Товарищеский турнир для групп до 10 лет.",
              },
              startsAt: "2026-12-12T09:00",
              endsAt: "2026-12-12T13:00",
              venue: {
                en: "Downtown Sports Park",
                ar: "منتزه داون تاون الرياضي",
                ru: "Спортпарк «Даунтаун»",
              },
              address: {
                en: "Al Wasl Road, Downtown Dubai",
                ar: "شارع الوصل، وسط مدينة دبي",
                ru: "Аль-Васл-роуд, Даунтаун Дубай",
              },
            },
          ],
        },
        {
          id: "apart",
          kind: "partners",
          title: {
            en: "Accredited and connected",
            ar: "اعتمادات وشراكات",
            ru: "Аккредитации и партнёры",
          },
          items: [
            {
              name: {
                en: "Harbour Coaching Standards",
                ar: "معايير هاربر للتدريب",
                ru: "Стандарты тренерской работы «Харбор»",
              },
              group: "accreditation",
            },
            {
              name: {
                en: "Safe Play Water Safety Scheme",
                ar: "برنامج سيف بلاي للسلامة المائية",
                ru: "Программа безопасности на воде «Сейф Плей»",
              },
              group: "accreditation",
            },
            {
              name: {
                en: "Creekside Youth League",
                ar: "دوري كريكسايد للشباب",
                ru: "Молодёжная лига «Криксайд»",
              },
              group: "partner",
            },
            {
              name: {
                en: "Palm Coast Swim Network",
                ar: "شبكة بالم كوست للسباحة",
                ru: "Плавательная сеть «Палм Кост»",
              },
              group: "partner",
            },
          ],
        },
        {
          id: "aquotes",
          kind: "quotes",
          title: { en: "In families' words", ar: "بكلمات العائلات", ru: "Словами семей" },
          items: [
            {
              quote: {
                en: "The coaches tell us plainly how she is doing, and what to practise at home.",
                ar: "يخبرنا المدربون بوضوح عن تقدّمها وما يمكنها التدرّب عليه في البيت.",
                ru: "Тренеры прямо говорят, как у неё дела и что можно потренировать дома.",
              },
              role: {
                en: "Parent of a U12 footballer",
                ar: "وليّة أمر لاعبة كرة قدم تحت 12 سنة",
                ru: "Мама футболистки до 12 лет",
              },
            },
            {
              quote: {
                en: "He started karate shy and quiet. Now he greets everyone at the door.",
                ar: "بدأ الكاراتيه خجولًا وهادئًا، والآن يحيّي الجميع عند الباب.",
                ru: "Он пришёл на карате застенчивым, а теперь здоровается со всеми у двери.",
              },
              role: {
                en: "Parent of a karate junior",
                ar: "وليّ أمر لاعب كاراتيه ناشئ",
                ru: "Родитель юного каратиста",
              },
            },
          ],
        },
      ],
    },
    {
      id: "contact",
      path: "/contact",
      title: {
        en: "Contact",
        ar: "تواصلوا معنا",
        ru: "Контакты",
      },
      sections: [
        {
          id: "cth",
          kind: "hero",
          title: {
            en: "Talk to us",
            ar: "تحدّثوا إلينا",
            ru: "Свяжитесь с нами",
          },
          background: "plain",
        },
        {
          id: "ct",
          kind: "contact",
          title: {
            en: "Visit or call",
            ar: "زورونا أو اتصلوا",
            ru: "Приходите или звоните",
          },
          email: "hello@elite.example",
          phone: "+971 4 555 0100",
          address: {
            en: "Al Wasl Road, Downtown Dubai",
            ar: "شارع الوصل، وسط مدينة دبي",
            ru: "Аль-Васл-роуд, Даунтаун Дубай",
          },
          city: {
            en: "Dubai",
            ar: "دبي",
            ru: "Дубай",
          },
          country: "AE",
          social: ["https://instagram.example/elite"],
        },
        {
          id: "cform",
          kind: "form",
          variant: "enquiry",
          title: { en: "Ask a question", ar: "اطرحوا سؤالًا", ru: "Задать вопрос" },
          intro: {
            en: "Tell us which branch and group you are thinking of. We reply within one working day.",
            ar: "أخبرونا بالفرع والمجموعة التي تفكرون فيها. نردّ خلال يوم عمل واحد.",
            ru: "Напишите, какой филиал и какую группу вы выбираете. Мы ответим в течение рабочего дня.",
          },
        },
        {
          id: "cbr",
          kind: "branches",
          title: {
            en: "Branches",
            ar: "الفروع",
            ru: "Филиалы",
          },
        },
      ],
    },
    {
      id: "branches",
      path: "/branches",
      title: { en: "Branches", ar: "الفروع", ru: "Филиалы" },
      sections: [
        {
          id: "bh",
          kind: "hero",
          background: "brand",
          layout: "start",
          eyebrow: { en: "Branches", ar: "الفروع", ru: "Филиалы" },
          title: { en: "Where we train", ar: "أين نتدرّب", ru: "Где мы тренируемся" },
          subtitle: {
            en: "Three branches in Dubai and Riyadh. Open one to see its programmes, times and next free trials.",
            ar: "ثلاثة فروع في دبي والرياض. افتحوا أي فرع لتروا برامجه وأوقاته وأقرب حصصه التجريبية المجانية.",
            ru: "Три филиала в Дубае и Эр-Рияде. Откройте любой, чтобы увидеть его программы, время и ближайшие бесплатные пробные занятия.",
          },
        },
        {
          id: "blist",
          kind: "branches",
          title: { en: "Our branches", ar: "فروعنا", ru: "Наши филиалы" },
        },
        {
          id: "bcta",
          kind: "cta",
          tone: "brand",
          title: {
            en: "Not sure which branch suits you?",
            ar: "لستم متأكدين أي فرع يناسبكم؟",
            ru: "Не знаете, какой филиал подойдёт?",
          },
          body: {
            en: "Book a free trial at the one nearest you. The coach will help you choose a group.",
            ar: "احجزوا تجربة مجانية في أقرب فرع إليكم، وسيساعدكم المدرب على اختيار المجموعة.",
            ru: "Запишитесь на бесплатное занятие в ближайшем филиале. Тренер поможет выбрать группу.",
          },
          link: {
            label: { en: "Book a free trial", ar: "احجزوا تجربة مجانية", ru: "Бесплатное занятие" },
            href: "/trial",
          },
          secondary: {
            label: { en: "Register", ar: "سجّلوا", ru: "Записаться" },
            href: "/register",
          },
        },
      ],
    },
    {
      id: "privacy",
      path: "/privacy",
      title: {
        en: "Privacy",
        ar: "الخصوصية",
        ru: "Конфиденциальность",
      },
      sections: [
        {
          id: "pv",
          kind: "text",
          title: {
            en: "Privacy notice",
            ar: "إشعار الخصوصية",
            ru: "Политика конфиденциальности",
          },
          body: {
            en: "This website sets no cookies and runs no advertising or tracking scripts.\n\nWhen you book a trial or register, your details go to the academy through Academorix and are stored in Finland (Helsinki), for now.",
            ar: "لا يضع هذا الموقع ملفات تعريف ارتباط ولا يشغّل إعلانات أو أدوات تتبّع.\n\nعند حجز تجربة أو التسجيل، تصل بياناتكم إلى الأكاديمية عبر أكاديموريكس وتُحفظ حالياً في فنلندا (هلسنكي).",
            ru: "Сайт не использует cookie и не запускает рекламу или трекеры.\n\nДанные пока хранятся в Финляндии (Хельсинки).",
          },
        },
      ],
    },
    {
      id: "terms",
      path: "/terms",
      title: {
        en: "Terms",
        ar: "الشروط",
        ru: "Условия",
      },
      sections: [
        {
          id: "tm1",
          kind: "text",
          title: {
            en: "Terms of membership",
            ar: "شروط العضوية",
            ru: "Условия членства",
          },
          body: {
            en: "These terms apply to every group, camp and trial session at Elite Sports Academy. By registering a child you agree to them on the child's behalf.\n\nThey were last changed on 1 September 2026.",
            ar: "تسري هذه الشروط على كل مجموعة ومخيّم وحصة تجريبية في أكاديمية إيليت الرياضية. بتسجيل طفلكم فإنكم توافقون عليها نيابةً عنه.\n\nآخر تعديل لها كان في 1 سبتمبر 2026.",
            ru: "Эти условия действуют для всех групп, лагерей и пробных занятий Elite Sports Academy. Записывая ребёнка, вы принимаете их от его имени.\n\nПоследнее изменение: 1 сентября 2026 года.",
          },
        },
        {
          id: "tm2",
          kind: "text",
          title: {
            en: "Fees and payment",
            ar: "الرسوم والدفع",
            ru: "Стоимость и оплата",
          },
          body: {
            en: "Monthly fees are taken on the first day of each month; term fees before the first session of the term. Prices include VAT.\n\nIf a payment fails we tell you in the app and keep the place for seven days.",
            ar: "تُحصَّل الرسوم الشهرية في اليوم الأول من كل شهر، ورسوم الفصل قبل أول حصة فيه. الأسعار شاملة ضريبة القيمة المضافة.\n\nإذا تعذّر الدفع نبلغكم في التطبيق ونحتفظ بالمكان لمدة سبعة أيام.",
            ru: "Ежемесячная оплата списывается первого числа каждого месяца, оплата за четверть — до первого занятия. Цены включают НДС.\n\nЕсли платёж не прошёл, мы сообщим в приложении и сохраним место на семь дней.",
          },
        },
        {
          id: "tm3",
          kind: "text",
          title: {
            en: "Missed sessions and refunds",
            ar: "الحصص الفائتة والاسترداد",
            ru: "Пропуски и возвраты",
          },
          body: {
            en: "A missed session can be made up within four weeks in a group of the same level that has a free place. Sessions we cancel are made up or refunded.\n\nYou can leave at the end of any month with fourteen days' notice in the app.",
            ar: "يمكن تعويض الحصة الفائتة خلال أربعة أسابيع في مجموعة من المستوى نفسه فيها مكان شاغر. أما الحصص التي نلغيها فنعوّضها أو نردّ رسومها.\n\nيمكنكم المغادرة في نهاية أي شهر بإشعار قبل أربعة عشر يومًا عبر التطبيق.",
            ru: "Пропущенное занятие можно отработать в течение четырёх недель в группе того же уровня, где есть свободное место. Отменённые нами занятия мы переносим или возвращаем за них деньги.\n\nВыйти можно в конце любого месяца, предупредив за четырнадцать дней в приложении.",
          },
        },
        {
          id: "tm4",
          kind: "text",
          title: {
            en: "Photos and filming",
            ar: "الصور والتصوير",
            ru: "Фото и видео",
          },
          body: {
            en: "We only take photos of a child whose family has said yes in the app, and we never name a child in a caption. You can change your answer at any time.",
            ar: "لا نلتقط صورًا إلا للطفل الذي وافقت عائلته على ذلك في التطبيق، ولا نذكر اسم أي طفل في تعليق. يمكنكم تغيير موافقتكم في أي وقت.",
            ru: "Мы фотографируем ребёнка, только если семья разрешила это в приложении, и никогда не подписываем фото именем ребёнка. Ответ можно изменить в любой момент.",
          },
        },
        {
          id: "tm5",
          kind: "text",
          title: {
            en: "Changes to these terms",
            ar: "التغييرات على هذه الشروط",
            ru: "Изменения условий",
          },
          body: {
            en: "We tell families in the app at least thirty days before a change takes effect.",
            ar: "نبلغ العائلات في التطبيق قبل ثلاثين يومًا على الأقل من سريان أي تغيير.",
            ru: "Мы сообщаем семьям в приложении не позднее чем за тридцать дней до вступления изменений в силу.",
          },
        },
      ],
    },
    {
      id: "news",
      path: "/news",
      title: {
        en: "News",
        ar: "الأخبار",
        ru: "Новости",
      },
      sections: [
        {
          id: "nlist",
          kind: "news",
          title: {
            en: "News from the academy",
            ar: "أخبار الأكاديمية",
            ru: "Новости академии",
          },
          show: "all",
        },
        {
          id: "nsocial",
          kind: "social",
          title: {
            en: "From our Instagram",
            ar: "من حسابنا على إنستغرام",
            ru: "Из нашего Instagram",
          },
          caption: {
            en: "Saturday's tennis groups on Court 3 at Downtown Sports Park.",
            ar: "مجموعات التنس يوم السبت على الملعب 3 في منتزه داون تاون الرياضي.",
            ru: "Субботние теннисные группы на корте 3 в спортпарке «Даунтаун».",
          },
          // A demo link (no real post): the card shows the copied picture and opens the post.
          url: "https://www.instagram.com/p/EliteDemoPost1/",
          image: {
            asset: "tennis-forehand",
            alt: {
              en: "A young player hits a forehand on a hard court",
              ar: "لاعب صغير يضرب ضربة أمامية على ملعب صلب",
              ru: "Юный игрок бьёт удар справа на хардовом корте",
            },
          },
        },
      ],
    },
    {
      id: "results",
      path: "/results",
      title: {
        en: "Fixtures and results",
        ar: "المباريات والنتائج",
        ru: "Матчи и результаты",
      },
      sections: [
        {
          id: "res",
          kind: "results",
          title: {
            en: "Fixtures and results",
            ar: "المباريات والنتائج",
            ru: "Матчи и результаты",
          },
          intro: {
            en: "Our teams' next matches and recent scores. Scores are not shown for groups under 9.",
            ar: "المباريات القادمة لفرقنا ونتائجها الأخيرة. لا تظهر النتائج للمجموعات دون 9 سنوات.",
            ru: "Ближайшие матчи наших команд и последние результаты. Для групп до 9 лет счёт не показывается.",
          },
          show: "both",
          weeks: 4,
        },
      ],
    },
  ],
  seo: {
    title: {
      en: "Elite Sports Academy",
      ar: "أكاديمية إيليت الرياضية",
      ru: "Elite Sports Academy",
    },
    description: {
      en: "Youth sports academy in Dubai.",
      ar: "أكاديمية رياضية للناشئين في دبي.",
      ru: "Детская спортивная академия в Дубае.",
    },
  },
};

export const ELITE_NEWS: SeedNewsPost[] = [
  {
    slug: "winter-camp-2026",
    topic: "camps",
    title: {
      en: "Winter camp: four days of every sport",
      ar: "المخيّم الشتوي: أربعة أيام لكل الرياضات",
      ru: "Зимний лагерь: четыре дня всех видов спорта",
    },
    body: {
      en: "Our winter camp runs from 21 to 24 December at Downtown Sports Park, from 08:00 to 13:00 each day.\n\n## What a day looks like\n\nEach morning starts with a warm-up together, then children rotate between football, swimming, tennis and karate in small groups.\n\n![Players run a passing drill](football-drill)\n\nPlaces are limited to 60 children, so **book early** if you can. [See the camp page](/camps).",
      ar: "يقام مخيّمنا الشتوي من 21 إلى 24 ديسمبر في منتزه داون تاون الرياضي، من 08:00 إلى 13:00 كل يوم.\n\n## كيف يبدو اليوم\n\nيبدأ كل صباح بإحماء جماعي، ثم يتنقّل الأطفال في مجموعات صغيرة بين كرة القدم والسباحة والتنس والكاراتيه.\n\n![لاعبون يتدربون على التمرير](football-drill)\n\nالأماكن محدودة بستين طفلًا، لذلك **احجزوا مبكرًا** إن أمكن. [صفحة المخيّم](/camps).",
      ru: "Зимний лагерь проходит с 21 по 24 декабря в спортпарке «Даунтаун», каждый день с 08:00 до 13:00.\n\n## Как проходит день\n\nКаждое утро начинается с общей разминки, затем дети в небольших группах переходят между футболом, плаванием, теннисом и карате.\n\n![Игроки отрабатывают передачи](football-drill)\n\nМест всего 60, поэтому **записывайтесь заранее**. [Страница лагеря](/camps).",
    },
    cover: "hero-warm-up",
    links: [
      {
        label: {
          en: "Book the winter camp",
          ar: "احجزوا المخيّم الشتوي",
          ru: "Записаться в лагерь",
        },
        href: "/trial",
      },
    ],
  },
  {
    slug: "under-10s-win-the-league-cup",
    topic: "results",
    title: {
      en: "Under 10s reach the league cup final",
      ar: "فريق تحت 10 سنوات يبلغ نهائي كأس الدوري",
      ru: "Команда до 10 лет вышла в финал кубка лиги",
    },
    body: {
      en: "Our boys under 10 beat Creek Juniors 3 to 1 on Saturday and play the final on 29 November.\n\nThank you to every family who came to cheer.",
      ar: "فاز فريق الأولاد تحت 10 سنوات على كريك جونيورز 3 مقابل 1 يوم السبت، ويلعب النهائي في 29 نوفمبر.\n\nشكرًا لكل العائلات التي حضرت للتشجيع.",
      ru: "Наши мальчики до 10 лет обыграли «Крик Джуниорс» со счётом 3:1 в субботу и сыграют в финале 29 ноября.\n\nСпасибо всем семьям, которые пришли поддержать.",
    },
    cover: "football-drill",
    links: [],
  },
  {
    slug: "new-learn-to-swim-groups",
    topic: "swimming",
    title: {
      en: "New learn to swim groups on Saturdays",
      ar: "مجموعات جديدة لتعلّم السباحة أيام السبت",
      ru: "Новые группы обучения плаванию по субботам",
    },
    body: {
      en: "From 21 November we add two learn to swim groups at the Marina Aquatics Centre on Saturday mornings, for ages 4 to 7.\n\nGoggles and floats are provided.",
      ar: "ابتداءً من 21 نوفمبر نضيف مجموعتين لتعلّم السباحة في مركز مارينا للرياضات المائية صباح كل سبت، للأعمار من 4 إلى 7.\n\nنوفّر النظارات وأدوات الطفو.",
      ru: "С 21 ноября мы открываем две группы обучения плаванию в водном центре «Марина» по субботам утром, для детей 4–7 лет.\n\nОчки и доски для плавания выдаём.",
    },
    cover: "coach-lina",
    links: [
      {
        label: {
          en: "See the timetable",
          ar: "اطّلع على الجدول",
          ru: "Расписание",
        },
        href: "/timetable",
      },
    ],
  },
  {
    slug: "meet-our-new-karate-coach",
    topic: "academy",
    title: {
      en: "Meet Yusuf, our new karate coach",
      ar: "تعرّفوا على يوسف، مدرب الكاراتيه الجديد",
      ru: "Знакомьтесь: Юсуф, наш новый тренер по карате",
    },
    body: {
      en: "Yusuf has taught karate to children for fifteen years and leads the karate juniors at Downtown Sports Park from this week.\n\nHis first term starts with the basics: stances, blocks and respect for your partner.",
      ar: "يدرّس يوسف الكاراتيه للأطفال منذ خمسة عشر عامًا، ويقود مجموعة الكاراتيه للناشئين في منتزه داون تاون الرياضي ابتداءً من هذا الأسبوع.\n\nيبدأ فصله الأول بالأساسيات: الوقفات والصدّ واحترام الزميل.",
      ru: "Юсуф пятнадцать лет учит детей карате и с этой недели ведёт группу юных каратистов в спортпарке «Даунтаун».\n\nПервая четверть начинается с основ: стойки, блоки и уважение к партнёру.",
    },
    cover: "karate-stance",
    links: [],
  },
];
