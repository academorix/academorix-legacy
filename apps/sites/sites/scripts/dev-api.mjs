// A local stand-in for the three public endpoints the sites app reads (`/sites/resolve`,
// `/sites/data`, `/sites/preview`), so `next dev` shows an academy site without Encore.
// Development only: never imported by the app, never deployed. Two fictional academies and a hub:
//   elite.localhost:<port>    Elite Sports Academy (Bold, green, English first, en/ar/ru), with
//                             news (/news), fixtures and results (/results)
//   dunes.localhost:<port>    Dunes Swim and Tennis (Clean, deep blue, Arabic first, ar/en)
//   horizon.localhost:<port>  Horizon Sports Group, the organisation hub listing both
// It also answers the website's forms (`/sites/forms/*`, the code is always 123456) and the
// widget keys (`/sites/widget-access`: any well-formed key on the local test page).
// Any other host is a 404 (the site's not-found page). Names, numbers and addresses are made up;
// phone numbers are placeholders and emails end in `.example`.
//
// With DEV_API_UPSTREAM set (a local `encore run`, e.g. http://127.0.0.1:4160), a request is first
// passed on to it with `<slug>.localhost` mapped to `<slug>.sites.academorix.test` (the local apex):
// the editor's preview (`/sites/preview`) always goes there, and a site the local academy has
// published wins over the sample. Only the host and the preview token header are passed on.
//
// Languages (16 Nov 2026): the word catalogue is served in all fifteen (`LOCALE_CODES`) as the API
// serves it: a phrase the seed holds in a language is sent in it, a phrase it lacks is simply absent
// (the app reads English there). Elite offers all fifteen, Dunes ar / en / ur / fa, Ace en / de / fr / tr.
// With DEV_SAMPLE_TEXT=on, the twelve languages the seed has no text for get plain sample sentences in
// their own script (scripts/fixtures/sample-text.mjs) for every platform phrase and every text of the
// sample documents, so a page can be looked at in Hindi or Malayalam before the translations land.
//
//   node apps/sites/sites/scripts/dev-api.mjs [port]   (default 3161)
//   ACADEMORIX_API_URL=http://127.0.0.1:3161 next dev --port 3160
import { readFileSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { LOCALE_CODES } from "../src/constants/locale-codes.constant.mjs";
import { sampleText, withSampleText } from "./fixtures/sample-text.mjs";

const PORT = Number(process.argv[2] ?? process.env.DEV_API_PORT ?? 3161);

const t = (en, ar, ru) => ({ en, ...(ar ? { ar } : {}), ...(ru ? { ru } : {}) });

// The platform word catalogue, as the API serves it (`words` of /sites/resolve and /sites/data):
// every phrase of the seed file (services/academorix/marketing/src/database/seeders/site-words.json, the backend's own
// first content) per language, the neutral form of a claim-bearing phrase unless the academy's trial
// is free (`resolveWordsFor` in @academorix/domain does the same; the `.free` keys are never sent).
const SEED_FILE = join(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "services",
  "academorix",
  "marketing",
  "src",
  "database",
  "seeders",
  "site-words.json",
);
// Read again whenever the file changes: the seed grows with the frame's code, and a stand-in that
// kept the catalogue it started with answered a page with a phrase the code reads but the stand-in
// lacked (`fill(undefined)`, HTTP 500 on every page of a priced-trial academy).
let seedAt = 0;
let seedWords = [];
const wordsCache = new Map();
function seedEntries() {
  const at = statSync(SEED_FILE).mtimeMs;
  if (at !== seedAt) {
    const seed = JSON.parse(readFileSync(SEED_FILE, "utf8"));
    seedWords = Array.isArray(seed) ? seed : seed.words;
    seedAt = at;
    wordsCache.clear();
  }
  return seedWords;
}
const SAMPLE_TEXT = process.env.DEV_SAMPLE_TEXT === "on";
export function wordsFor({ free }) {
  const entries = seedEntries();
  const hit = wordsCache.get(!!free);
  if (hit) return hit;
  const by = new Map(entries.map((e) => [e.key, e]));
  const words = Object.fromEntries(LOCALE_CODES.map((l) => [l, {}]));
  for (const e of entries) {
    if (e.key.endsWith(".free")) continue;
    const f = free ? by.get(`${e.key}.free`) : undefined;
    const en = f?.en ?? e.en;
    for (const l of LOCALE_CODES) {
      let v = f?.[l] ?? e[l];
      if (SAMPLE_TEXT && l !== "en" && typeof v !== "string") v = sampleText(l, en);
      if (typeof v === "string" && v !== "") words[l][e.key] = v;
    }
  }
  const out = {
    version: `sample.${free ? "free" : "plain"}${SAMPLE_TEXT ? ".text" : ""}.${seedAt}`,
    words,
  };
  wordsCache.set(!!free, out);
  return out;
}
/** What each sample academy tells visitors about money (from its records: here, made up). */
const TERMS = {
  elite: { trial: { kind: "free" }, vat: { note: "included", rateBps: 500 } },
  dunes: { trial: { kind: "priced", priceMinor: 5000, currency: "AED" }, vat: { note: "none" } },
  horizon: { trial: null, vat: null },
};
/** The policies the sample academies published (their text is the sample's own, made up). */
const POLICIES = {
  elite: {
    refunds: {
      kind: "refunds",
      version: 2,
      publishedAt: "2026-11-02T08:00:00.000Z",
      title: t(
        "Refund and cancellation policy",
        "سياسة الاسترداد والإلغاء",
        "Политика возврата и отмены",
      ),
      sections: [
        {
          id: "cancel",
          heading: t("Cancelling a place", "إلغاء المكان", "Отмена места"),
          paragraphs: {
            en: [
              "Tell the academy in writing before the term starts and the place is released.",
              "Fees for a term already started are not returned.",
            ],
            ar: [
              "أبلغوا الأكاديمية كتابةً قبل بداية الفصل ويُلغى المكان.",
              "لا تُردّ رسوم فصل بدأ بالفعل.",
            ],
            ru: [
              "Сообщите академии письменно до начала семестра, и место освободится.",
              "Оплата за начавшийся семестр не возвращается.",
            ],
          },
        },
        {
          id: "refunds",
          heading: t("Refunds", "الاسترداد", "Возвраты"),
          paragraphs: {
            en: [
              "A refund goes back to the card that paid, within **14 days** of the academy agreeing to it.",
              "### What we ask for\n- The name of the child\n- The group and the term\n- Why you are cancelling",
              "Questions? Read the [terms](/terms) or write to [the front desk](mailto:hello@elite.example).",
            ],
            ar: [
              "يعود المبلغ إلى البطاقة التي دُفع بها خلال **14 يومًا** من موافقة الأكاديمية.",
              "### ما نطلبه\n- اسم الطفل\n- المجموعة والفصل\n- سبب الإلغاء",
              "أسئلة؟ اقرؤوا [الشروط](/terms) أو راسلوا [مكتب الاستقبال](mailto:hello@elite.example).",
            ],
            ru: [
              "Возврат поступает на карту, с которой платили, в течение **14 дней** после согласия академии.",
              "### Что мы просим указать\n- Имя ребёнка\n- Группу и семестр\n- Причину отмены",
              "Вопросы? Прочитайте [условия](/terms) или напишите [на ресепшен](mailto:hello@elite.example).",
            ],
          },
        },
      ],
    },
  },
};
/** The extras `/sites/resolve` and `/sites/data` add: words, money terms, published policies. */
const extras = (slug) => {
  const terms = TERMS[slug] ?? { trial: null, vat: null };
  return {
    words: wordsFor({ free: terms.trial?.kind === "free" }),
    terms,
    policies: POLICIES[slug] ?? {},
  };
};

// The sample's pictures (content contract §6): the fictional cast from the design's photo set,
// resized into ./fixtures/photos/<key>.webp (each under 60 KB, dev only, never deployed). Served
// by `/sites/image` below as the API would: a 302 to a short-lived URL (here, this server's own
// `/~photos/<key>.webp`). Sizes are the files' own; alt text describes the scene, never a child's name.
const PHOTOS = {
  img_elitehero004: [1200, 798],
  img_elitegal008: [960, 638],
  img_elitegal016: [960, 638],
  img_elitegal020: [960, 638],
  img_elitegal024: [960, 638],
  img_elitegal028: [960, 638],
  img_elitegal032: [960, 638],
  img_elitetext065: [720, 900],
  stf_elitecoach064: [480, 600],
  stf_elitecoach065: [480, 600],
  stf_elitecoach066: [480, 600],
  stf_elitecoach067: [480, 600],
  stf_elitecoach068: [480, 600],
  stf_elitecoach069: [480, 600],
};
/** A picture as the public document carries it (`PublicSiteImage`). */
const photo = (key, alt) => ({ key, alt, width: PHOTOS[key][0], height: PHOTOS[key][1] });
/** A coach's official photo as the live data carries it (`SiteLivePhoto`). */
const staffPhoto = (key) => ({ key, width: PHOTOS[key][0], height: PHOTOS[key][1] });

const ELITE_DOC = {
  schema: 2,
  defaultLocale: "en",
  locales: [...LOCALE_CODES],
  design: { preset: "bold", mode: "system" },
  announcement: {
    text: t(
      "Winter camp early bird: register by 30 November",
      "عرض التسجيل المبكر للمخيم الشتوي: سجّل قبل 30 نوفمبر",
      "Ранняя запись в зимний лагерь: до 30 ноября",
    ),
    // The offers sit on Programmes (its fees section); /fees is not a page of the sample.
    link: { label: t("See the offer", "اطّلع على العرض", "Смотреть"), href: "/programmes" },
    startsAt: null,
    endsAt: "2026-11-30T20:00:00.000Z",
    offer: "o3",
  },
  header: {
    links: [
      { label: t("Programmes", "البرامج", "Программы"), href: "/programmes" },
      { label: t("Timetable", "الجدول", "Расписание"), href: "/timetable" },
      { label: t("Camps", "المخيّمات", "Лагеря"), href: "/camps" },
      { label: t("Coaches", "المدربون", "Тренеры"), href: "/coaches" },
      { label: t("About", "من نحن", "О нас"), href: "/about" },
      { label: t("Contact", "تواصل معنا", "Контакты"), href: "/contact" },
    ],
    button: {
      label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
      href: "/trial",
    },
  },
  footer: {
    links: [
      { label: t("Privacy", "الخصوصية", "Конфиденциальность"), href: "/privacy" },
      { label: t("Terms", "الشروط", "Условия"), href: "/terms" },
    ],
    tagline: t(
      "Football, swimming, tennis and karate for ages 4 to 16 in Dubai.",
      "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16 في دبي.",
      "Футбол, плавание, теннис и карате для детей 4–16 лет в Дубае.",
    ),
  },
  pages: [
    {
      id: "home",
      path: "/",
      title: t("Home", "الرئيسية", "Главная"),
      sections: [
        {
          id: "hero",
          kind: "hero",
          eyebrow: t("Dubai · ages 4 to 16", "دبي · من 4 إلى 16 سنة", "Дубай · 4–16 лет"),
          title: t(
            "Play more. Grow faster.",
            "العب أكثر. تطوّر أسرع.",
            "Больше игры. Быстрее рост.",
          ),
          subtitle: t(
            "Coached sessions in football, swimming, tennis and karate, four evenings a week and Saturday mornings.",
            "حصص بإشراف مدربين في كرة القدم والسباحة والتنس والكاراتيه، أربع أمسيات في الأسبوع وصباح السبت.",
            "Тренировки по футболу, плаванию, теннису и карате четыре вечера в неделю и по субботам.",
          ),
          background: "photo",
          image: photo(
            "img_elitehero004",
            t(
              "A young player dribbles the ball across the pitch at evening training",
              "لاعب صغير يراوغ بالكرة في الملعب خلال تدريب المساء",
              "Юный игрок ведёт мяч по полю на вечерней тренировке",
            ),
          ),
          layout: "start",
          cta: {
            label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
            href: "/trial",
          },
          secondary: {
            label: t("See programmes", "تصفّح البرامج", "Программы"),
            href: "/programmes",
          },
        },
        {
          id: "nums",
          kind: "numbers",
          items: [
            {
              value: t("1:10", "1:10", "1:10"),
              label: t("Coach to player ratio", "مدرب لكل لاعبين", "Тренер на игроков"),
            },
            {
              value: t("3", "3", "3"),
              label: t("Branches in Dubai", "فروع في دبي", "Филиала в Дубае"),
            },
            { value: t("4", "4", "4"), label: t("Sports", "رياضات", "Вида спорта") },
            {
              value: t("12", "12", "12"),
              label: t("Years coaching", "عاماً من التدريب", "Лет работы"),
            },
          ],
        },
        {
          id: "progs",
          kind: "programmes",
          anchor: "programmes",
          title: t("Find the right group", "اختر المجموعة المناسبة", "Выберите группу"),
          intro: t(
            "Groups by age and level. Every new player starts with a free trial.",
            "مجموعات حسب العمر والمستوى. يبدأ كل لاعب جديد بتجربة مجانية.",
            "Группы по возрасту и уровню. Каждый начинает с бесплатного занятия.",
          ),
          showFee: true,
          register: { label: t("Register", "سجّل", "Записаться"), href: "/register" },
        },
        {
          id: "why",
          kind: "features",
          title: t("Why families choose us", "لماذا تختارنا العائلات", "Почему выбирают нас"),
          items: [
            {
              icon: "coach",
              title: t("Qualified coaches", "مدربون مؤهلون", "Квалифицированные тренеры"),
              body: t(
                "Every coach holds a current licence, first aid and a background check.",
                "يحمل كل مدرب رخصة سارية وشهادة إسعافات أولية وفحصاً أمنياً.",
                "У каждого тренера действующая лицензия, первая помощь и проверка.",
              ),
            },
            {
              icon: "programme-team",
              title: t("Small groups", "مجموعات صغيرة", "Небольшие группы"),
              body: t(
                "Ten players per coach at most, so every child gets attention.",
                "عشرة لاعبين كحد أقصى لكل مدرب، ليحظى كل طفل بالاهتمام.",
                "Не больше десяти игроков на тренера.",
              ),
            },
            {
              icon: "report",
              title: t("Progress you can see", "تقدّم واضح", "Видимый прогресс"),
              body: t(
                "Families follow attendance and progress in the Academorix app.",
                "تتابع العائلات الحضور والتقدّم في تطبيق Academorix.",
                "Семьи следят за посещаемостью и прогрессом в приложении Academorix.",
              ),
            },
          ],
        },
        {
          id: "sched",
          kind: "schedule",
          anchor: "timetable",
          title: t("This week", "هذا الأسبوع", "Эта неделя"),
          weekStart: "mon",
        },
        {
          id: "trials",
          kind: "trials",
          title: t("Upcoming trial sessions", "حصص تجريبية قادمة", "Ближайшие пробные занятия"),
          booking: { label: t("Book a place", "احجز مكاناً", "Записаться"), href: "/trial" },
        },
        {
          id: "where",
          kind: "branches",
          title: t("Where we train", "أين نتدرّب", "Где мы тренируемся"),
        },
        {
          id: "faq",
          kind: "faq",
          title: t("Questions families ask", "أسئلة العائلات", "Частые вопросы"),
          items: [
            {
              question: t("What should my child bring?", "ماذا يحضر طفلي؟", "Что взять с собой?"),
              answer: t(
                "Sports clothes, trainers, a water bottle and a cap for outdoor sessions.",
                "ملابس رياضية وحذاء رياضي وقارورة ماء وقبعة للحصص الخارجية.",
                "Спортивную форму, кроссовки, воду и кепку.",
              ),
            },
            {
              question: t(
                "Can I watch the session?",
                "هل يمكنني مشاهدة الحصة؟",
                "Можно ли смотреть занятие?",
              ),
              answer: t(
                "Yes. Every branch has a seating area for families.",
                "نعم. في كل فرع منطقة جلوس للعائلات.",
                "Да, в каждом филиале есть зона для семей.",
              ),
            },
            {
              question: t("How do I pay?", "كيف أدفع؟", "Как оплатить?"),
              answer: t(
                "By card in the Academorix app, monthly or by term.",
                "بالبطاقة عبر تطبيق Academorix، شهرياً أو لكل فصل.",
                "Картой в приложении Academorix, помесячно или за четверть.",
              ),
            },
            {
              question: t(
                "What happens if my child misses a session?",
                "ماذا يحدث إذا تغيّب طفلي عن حصة؟",
                "Что если ребёнок пропустит занятие?",
              ),
              answer: t(
                "Tell the coach in the app before the session. You can make up a missed session in another group of the same level within four weeks, when it has a free place.",
                "أبلغ المدرب عبر التطبيق قبل الحصة. يمكنك تعويض الحصة الفائتة في مجموعة أخرى من المستوى نفسه خلال أربعة أسابيع إذا كان فيها مكان شاغر.",
                "Предупредите тренера в приложении до начала занятия. Пропущенное занятие можно отработать в другой группе того же уровня в течение четырёх недель, если там есть свободное место.",
              ),
            },
            {
              question: t(
                "Do you train outdoors in the summer?",
                "هل تتدرّبون في الهواء الطلق صيفاً؟",
                "Тренируетесь ли вы на улице летом?",
              ),
              answer: t(
                "From June to September outdoor sessions move indoors or start after sunset. Coaches call a water break every fifteen minutes all year.",
                "من يونيو إلى سبتمبر تنتقل الحصص الخارجية إلى الداخل أو تبدأ بعد غروب الشمس. ويمنح المدربون استراحة للشرب كل خمس عشرة دقيقة طوال العام.",
                "С июня по сентябрь уличные занятия переходят в помещение или начинаются после заката. Перерыв на воду каждые пятнадцать минут круглый год.",
              ),
            },
            {
              question: t(
                "Can my child move to another group?",
                "هل يمكن لطفلي الانتقال إلى مجموعة أخرى؟",
                "Можно ли перейти в другую группу?",
              ),
              answer: t(
                "Yes. Coaches review every player at the end of each term and suggest a move when a child is ready for the next level.",
                "نعم. يراجع المدربون مستوى كل لاعب في نهاية كل فصل ويقترحون الانتقال عندما يصبح الطفل مستعداً للمستوى التالي.",
                "Да. В конце каждой четверти тренеры оценивают каждого игрока и предлагают переход, когда ребёнок готов к следующему уровню.",
              ),
            },
            {
              question: t(
                "Is there a discount for brothers and sisters?",
                "هل يوجد خصم للإخوة؟",
                "Есть ли скидка для братьев и сестёр?",
              ),
              answer: t(
                "The second and every further child from one family pays 10% less on monthly and term fees.",
                "يحصل الطفل الثاني وكل طفل بعده من العائلة نفسها على خصم 10% على الرسوم الشهرية والفصلية.",
                "Второй и каждый следующий ребёнок из одной семьи платит на 10% меньше за месяц и за четверть.",
              ),
            },
          ],
        },
        {
          id: "gallery",
          kind: "gallery",
          title: t("A week at the academy", "أسبوع في الأكاديمية", "Неделя в академии"),
          intro: t(
            "Pictures from our sessions, shared with the families' permission.",
            "صور من حصصنا، تُنشر بإذن العائلات.",
            "Фотографии с наших занятий, опубликованные с согласия семей.",
          ),
          items: [
            photo(
              "img_elitegal008",
              t(
                "A girl runs after the ball during a football drill",
                "فتاة تركض خلف الكرة أثناء تمرين كرة القدم",
                "Девочка бежит за мячом во время футбольного упражнения",
              ),
            ),
            photo(
              "img_elitegal016",
              t(
                "A tennis player stretches for a forehand on the hard court",
                "لاعب تنس يمدّ ذراعه لضربة أمامية على الملعب الصلب",
                "Теннисист тянется к мячу для удара справа на хардовом корте",
              ),
            ),
            photo(
              "img_elitegal020",
              t(
                "A karate student holds a front stance in the dojo",
                "طالبة كاراتيه تثبت وقفة أمامية في قاعة التدريب",
                "Ученица карате держит переднюю стойку в додзё",
              ),
            ),
            photo(
              "img_elitegal024",
              t(
                "A gymnast balances on the beam during practice",
                "لاعبة جمباز تحافظ على توازنها فوق العارضة أثناء التمرين",
                "Гимнастка держит равновесие на бревне во время тренировки",
              ),
            ),
            photo(
              "img_elitegal028",
              t(
                "A runner pushes off the start line on the track",
                "عدّاء ينطلق من خط البداية على المضمار",
                "Бегун стартует с линии на беговой дорожке",
              ),
            ),
            photo(
              "img_elitegal032",
              t(
                "A volleyball player jumps to serve in the sports hall",
                "لاعبة كرة طائرة تقفز لأداء الإرسال في الصالة الرياضية",
                "Волейболистка в прыжке подаёт мяч в спортивном зале",
              ),
            ),
          ],
        },
        {
          id: "reviews",
          kind: "quotes",
          title: t("What families say", "ماذا تقول العائلات", "Что говорят семьи"),
          items: [
            {
              quote: t(
                "The coaches know every child by name. My son asks to go to training even on rainy days.",
                "يعرف المدربون كل طفل باسمه. ابني يطلب الذهاب إلى التدريب حتى في الأيام الممطرة.",
                "Тренеры знают каждого ребёнка по имени. Сын просится на тренировку даже в дождь.",
              ),
              role: t(
                "Parent of a U10 footballer",
                "وليّ أمر لاعب كرة قدم تحت 10 سنوات",
                "Родитель футболиста до 10 лет",
              ),
            },
            {
              quote: t(
                "She was afraid of deep water in September. By December she swam her first length on her own.",
                "كانت تخاف من الماء العميق في سبتمبر، وفي ديسمبر سبحت أول طول للمسبح وحدها.",
                "В сентябре она боялась глубокой воды, а в декабре сама проплыла первую дорожку.",
              ),
              role: t(
                "Parent of a beginner swimmer",
                "وليّة أمر سبّاحة مبتدئة",
                "Мама начинающей пловчихи",
              ),
            },
            {
              quote: t(
                "Booking, payments and the weekly timetable are all in one app, so we never miss a session.",
                "الحجز والدفع والجدول الأسبوعي كلها في تطبيق واحد، فلا تفوتنا أي حصة.",
                "Запись, оплата и расписание в одном приложении, поэтому мы не пропускаем занятия.",
              ),
              role: t(
                "Parent of two tennis players",
                "وليّ أمر لاعبَي تنس",
                "Родитель двух теннисистов",
              ),
            },
          ],
        },
        {
          id: "cta",
          kind: "cta",
          title: t("Try a session on us", "جرّب حصة مجاناً", "Попробуйте бесплатно"),
          body: t(
            "Pick a day, meet the coach and see if it fits.",
            "اختر يوماً، تعرّف على المدرب وجرّب.",
            "Выберите день и познакомьтесь с тренером.",
          ),
          link: {
            label: t("Book a free trial", "احجز تجربة مجانية", "Бесплатное занятие"),
            href: "/trial",
          },
          secondary: { label: t("Call us", "اتصل بنا", "Позвонить"), href: "tel:+97145550100" },
          tone: "brand",
        },
      ],
      seo: {
        title: t(
          "Elite Sports Academy, Dubai",
          "أكاديمية إيليت الرياضية، دبي",
          "Elite Sports Academy, Дубай",
        ),
        description: t(
          "Football, swimming, tennis and karate for ages 4 to 16.",
          "كرة القدم والسباحة والتنس والكاراتيه للأعمار من 4 إلى 16.",
          "Футбол, плавание, теннис и карате для детей 4–16 лет.",
        ),
      },
    },
    {
      id: "programmes",
      path: "/programmes",
      title: t("Programmes", "البرامج", "Программы"),
      sections: [
        {
          id: "ph",
          kind: "hero",
          title: t("Programmes", "البرامج", "Программы"),
          subtitle: t(
            "Groups by age and level, in four sports.",
            "مجموعات حسب العمر والمستوى في أربع رياضات.",
            "Группы по возрасту и уровню.",
          ),
          background: "plain",
          layout: "start",
        },
        {
          id: "plist",
          kind: "programmes",
          title: t("All groups", "كل المجموعات", "Все группы"),
          showFee: true,
          register: { label: t("Register", "سجّل", "Записаться"), href: "/register" },
        },
        {
          id: "fees",
          kind: "fees",
          title: t("Fees", "الرسوم", "Стоимость"),
          note: t(
            "Prices include VAT. Siblings get 10% off.",
            "الأسعار شاملة الضريبة. خصم 10% للإخوة.",
            "Цены с НДС. Скидка 10% для братьев и сестёр.",
          ),
          // The academy's own words about its offers (SiteFeesSection.offersNote).
          offersNote: t(
            "Offers don't combine. We apply the best one to your invoice.",
            "العروض لا تُجمع معًا. نطبّق الأفضل منها على فاتورتك.",
            "Скидки не суммируются. В счёте мы применяем самую выгодную.",
          ),
        },
      ],
    },
    {
      id: "timetable",
      path: "/timetable",
      title: t("Timetable", "الجدول", "Расписание"),
      sections: [
        {
          id: "th",
          kind: "hero",
          title: t("Timetable", "الجدول", "Расписание"),
          background: "plain",
          layout: "start",
        },
        {
          id: "tt",
          kind: "schedule",
          title: t("Weekly sessions", "الحصص الأسبوعية", "Занятия на неделе"),
          weekStart: "mon",
        },
      ],
    },
    {
      // A second landing page: a centred brand hero, numbers, features on the ink band, dated
      // camps with prices, questions and a plain call to action.
      id: "camps",
      path: "/camps",
      title: t("Camps", "المخيّمات", "Лагеря"),
      sections: [
        {
          id: "cmh",
          kind: "hero",
          eyebrow: t(
            "Winter and spring breaks",
            "عطلتا الشتاء والربيع",
            "Зимние и весенние каникулы",
          ),
          title: t("Holiday camps", "مخيّمات العطلات", "Каникулярные лагеря"),
          subtitle: t(
            "Full mornings of sport for ages 5 to 14 while school is out. Lunch, water and a rest in the shade included.",
            "صباحات كاملة من الرياضة للأعمار من 5 إلى 14 خلال العطلة المدرسية، تشمل الغداء والماء واستراحة في الظل.",
            "Полные утра спорта для детей 5–14 лет на школьных каникулах. Обед, вода и отдых в тени включены.",
          ),
          background: "brand",
          layout: "center",
          cta: {
            label: t("Book a camp week", "احجز أسبوعاً في المخيّم", "Записаться в лагерь"),
            href: "/trial",
          },
        },
        {
          id: "cmn",
          kind: "numbers",
          items: [
            {
              value: t("8:00–13:00", "8:00–13:00", "8:00–13:00"),
              label: t("Every camp day", "كل يوم في المخيّم", "Каждый день лагеря"),
            },
            {
              value: t("1:8", "1:8", "1:8"),
              label: t("Coach to children", "مدرب لكل ثمانية أطفال", "Тренер на восьмерых детей"),
            },
            {
              value: t("5–14", "5–14", "5–14"),
              label: t("Ages", "الأعمار", "Возраст"),
            },
          ],
        },
        {
          id: "cmf",
          kind: "features",
          tone: "dark",
          title: t("A camp day", "يوم في المخيّم", "День в лагере"),
          intro: t(
            "Every day mixes two sports, a game and a calm hour indoors.",
            "يجمع كل يوم بين رياضتين ولعبة وساعة هادئة في الداخل.",
            "Каждый день: два вида спорта, игра и спокойный час в помещении.",
          ),
          items: [
            {
              title: t("Morning warm-up", "الإحماء الصباحي", "Утренняя разминка"),
              body: t(
                "Arrival from 7:45, then a coach-led warm-up for every group at 8:00.",
                "الوصول من 7:45، ثم إحماء بقيادة المدرب لكل مجموعة عند 8:00.",
                "Приход с 7:45, в 8:00 разминка с тренером для каждой группы.",
              ),
            },
            {
              title: t("Two sports a day", "رياضتان كل يوم", "Два вида спорта в день"),
              body: t(
                "Football, swimming, tennis or karate in turn, so every child tries something new.",
                "كرة القدم أو السباحة أو التنس أو الكاراتيه بالتناوب، ليجرّب كل طفل شيئاً جديداً.",
                "Футбол, плавание, теннис или карате по очереди, чтобы каждый попробовал новое.",
              ),
            },
            {
              title: t("Lunch and rest", "الغداء والراحة", "Обед и отдых"),
              body: t(
                "A hot lunch at 11:30 and a quiet hour of games and reading in the hall.",
                "غداء ساخن عند 11:30 وساعة هادئة من الألعاب والقراءة في الصالة.",
                "Горячий обед в 11:30 и спокойный час игр и чтения в зале.",
              ),
            },
            {
              title: t("Safe pick-up", "استلام آمن", "Безопасный выход"),
              body: t(
                "Children leave only with the adults their family has named in the app.",
                "لا يغادر الأطفال إلا مع البالغين الذين سمّتهم عائلاتهم في التطبيق.",
                "Детей отдают только взрослым, которых семья указала в приложении.",
              ),
            },
          ],
        },
        {
          id: "cme",
          kind: "events",
          title: t("Camp dates", "مواعيد المخيّمات", "Даты лагерей"),
          items: [
            {
              type: "camp",
              title: t(
                "Winter camp, week one",
                "مخيّم الشتاء، الأسبوع الأول",
                "Зимний лагерь, первая неделя",
              ),
              description: t(
                "Five mornings of football, swimming and tennis for ages 5 to 14.",
                "خمسة صباحات من كرة القدم والسباحة والتنس للأعمار من 5 إلى 14.",
                "Пять утр футбола, плавания и тенниса для детей 5–14 лет.",
              ),
              startsAt: "2026-12-14T08:00",
              endsAt: "2026-12-18T13:00",
              venue: t("Al Barsha branch", "فرع البرشاء", "Филиал Аль-Барша"),
              address: t(
                "Street 12, Al Barsha, Dubai",
                "شارع 12، البرشاء، دبي",
                "Улица 12, Аль-Барша, Дубай",
              ),
              price: { amountMinor: 95000, currency: "AED" },
              bookingUrl: "/trial",
            },
            {
              type: "camp",
              title: t(
                "Winter camp, week two",
                "مخيّم الشتاء، الأسبوع الثاني",
                "Зимний лагерь, вторая неделя",
              ),
              description: t(
                "The same mornings at the pool and the sports hall in Jumeirah.",
                "الصباحات نفسها في المسبح والصالة الرياضية في جميرا.",
                "Те же утра в бассейне и спортзале в Джумейре.",
              ),
              startsAt: "2026-12-21T08:00",
              endsAt: "2026-12-25T13:00",
              venue: t("Jumeirah branch", "فرع جميرا", "Филиал Джумейра"),
              address: t(
                "Beach Road, Jumeirah 2, Dubai",
                "شارع الشاطئ، جميرا 2، دبي",
                "Бич-роуд, Джумейра 2, Дубай",
              ),
              price: { amountMinor: 95000, currency: "AED" },
              bookingUrl: "/trial",
            },
            {
              type: "camp",
              title: t(
                "Spring camp: competition preparation in tennis and swimming for the older age groups",
                "مخيّم الربيع: الاستعداد للمنافسات في التنس والسباحة للفئات العمرية الأكبر",
                "Весенний лагерь: соревновательная подготовка по теннису и плаванию для старших возрастных групп",
              ),
              startsAt: "2027-03-22T08:00",
              endsAt: "2027-03-26T13:00",
              venue: t("Mirdif courts", "ملاعب مردف", "Корты Мирдиф"),
              address: t(
                "Algeria Street, Mirdif, Dubai",
                "شارع الجزائر، مردف، دبي",
                "Улица Алжир, Мирдиф, Дубай",
              ),
              price: { amountMinor: 110000, currency: "AED" },
              bookingUrl: "/trial",
            },
          ],
        },
        {
          id: "cmq",
          kind: "faq",
          title: t("About the camps", "عن المخيّمات", "О лагерях"),
          items: [
            {
              question: t(
                "Does my child need to be a member?",
                "هل يجب أن يكون طفلي مشتركاً في الأكاديمية؟",
                "Нужно ли заниматься в академии?",
              ),
              answer: t(
                "No. Camps are open to every child aged 5 to 14, members or not.",
                "لا. المخيّمات مفتوحة لكل طفل من 5 إلى 14 سنة، مشتركاً كان أم لا.",
                "Нет. Лагеря открыты для всех детей 5–14 лет.",
              ),
            },
            {
              question: t(
                "Can I book single days?",
                "هل يمكنني حجز أيام منفردة؟",
                "Можно ли записаться на отдельные дни?",
              ),
              answer: t(
                "Yes, when places are left after the weekly bookings. Ask us for the day rate.",
                "نعم، عندما تتبقى أماكن بعد الحجوزات الأسبوعية. اسألنا عن سعر اليوم الواحد.",
                "Да, если после записи на неделю остаются места. Уточните у нас цену одного дня.",
              ),
            },
            {
              question: t("What should my child bring?", "ماذا يحضر طفلي؟", "Что взять с собой?"),
              answer: t(
                "Sports clothes, a swimsuit and towel, a cap, sun cream and a refillable water bottle.",
                "ملابس رياضية وملابس سباحة ومنشفة وقبعة وواقي شمس وقارورة ماء قابلة لإعادة التعبئة.",
                "Спортивную форму, купальник и полотенце, кепку, солнцезащитный крем и бутылку для воды.",
              ),
            },
          ],
        },
        {
          id: "cmc",
          kind: "cta",
          tone: "plain",
          title: t(
            "Places go quickly in December",
            "تنفد الأماكن بسرعة في ديسمبر",
            "В декабре места быстро заканчиваются",
          ),
          body: t(
            "Book the week now and add a brother or sister later.",
            "احجز الأسبوع الآن وأضف أخاً أو أختاً لاحقاً.",
            "Забронируйте неделю сейчас, брата или сестру можно добавить позже.",
          ),
          link: {
            label: t("Book a camp week", "احجز أسبوعاً في المخيّم", "Записаться в лагерь"),
            href: "/trial",
          },
          secondary: { label: t("Ask a question", "اطرح سؤالاً", "Задать вопрос"), href: "/contact" },
        },
      ],
    },
    {
      id: "coaches",
      path: "/coaches",
      title: t("Coaches", "المدربون", "Тренеры"),
      sections: [
        {
          id: "chh",
          kind: "hero",
          title: t("Our coaches", "مدربونا", "Наши тренеры"),
          subtitle: t(
            "Licensed, first-aid trained and background checked.",
            "مرخّصون ومدرّبون على الإسعافات الأولية ومفحوصون أمنياً.",
            "С лицензией, первой помощью и проверкой.",
          ),
          background: "plain",
        },
        {
          id: "cht",
          kind: "text",
          title: t("How we pick coaches", "كيف نختار المدربين", "Как мы выбираем тренеров"),
          body: t(
            "Every coach holds a current licence for their sport and first aid.\n\nNew coaches shadow a senior coach for a month before they lead a group.",
            "يحمل كل مدرب رخصة سارية في رياضته وشهادة إسعافات أولية.\n\nيرافق المدربون الجدد مدرباً أقدم لمدة شهر قبل قيادة مجموعة.",
            "У каждого тренера действующая лицензия и первая помощь.\n\nНовые тренеры месяц работают рядом со старшим тренером.",
          ),
          image: photo(
            "img_elitetext065",
            t(
              "A football coach in the academy polo stands on the pitch with a whistle",
              "مدرب كرة قدم بقميص الأكاديمية يقف في الملعب حاملاً صافرة",
              "Футбольный тренер в поло академии стоит на поле со свистком",
            ),
          ),
          imageSide: "end",
        },
        {
          id: "team",
          kind: "coaches",
          title: t("Meet the coaches", "تعرّف على المدربين", "Познакомьтесь с тренерами"),
          intro: t(
            "Six coaches across four sports, each with a current licence and first aid.",
            "ستة مدربين في أربع رياضات، يحمل كل منهم رخصة سارية وشهادة إسعافات أولية.",
            "Шесть тренеров по четырём видам спорта, у каждого действующая лицензия и первая помощь.",
          ),
        },
      ],
    },
    {
      id: "about",
      path: "/about",
      title: t("About", "من نحن", "О нас"),
      sections: [
        {
          id: "ah",
          kind: "hero",
          title: t("About the academy", "عن الأكاديمية", "Об академии"),
          background: "pattern",
          layout: "start",
        },
        {
          id: "at",
          kind: "text",
          title: t("Our story", "قصتنا", "Наша история"),
          body: t(
            "We started with one pitch and twenty players in 2014.\n\nToday three branches across Dubai coach football, swimming, tennis and karate for children aged 4 to 16.\n\nWe keep groups small, train coaches every term and tell families plainly how their child is doing. Many of our first players now help coach the youngest groups.",
            "بدأنا بملعب واحد وعشرين لاعباً عام 2014.\n\nاليوم ثلاثة فروع في دبي تدرّب كرة القدم والسباحة والتنس والكاراتيه للأطفال من 4 إلى 16 سنة.\n\nنحافظ على مجموعات صغيرة وندرّب مدربينا كل فصل ونخبر العائلات بوضوح عن تقدّم أطفالهم. ويساعد كثير من لاعبينا الأوائل اليوم في تدريب أصغر المجموعات.",
            "Мы начали с одного поля и двадцати игроков в 2014 году.\n\nСегодня три филиала в Дубае учат футболу, плаванию, теннису и карате детей от 4 до 16 лет.\n\nМы держим группы небольшими, каждую четверть обучаем тренеров и честно рассказываем семьям об успехах ребёнка. Многие наши первые игроки теперь помогают тренировать самых младших.",
          ),
        },
        {
          id: "anum",
          kind: "numbers",
          items: [
            { value: t("2014", "2014", "2014"), label: t("Founded", "تأسست", "Основана") },
            {
              value: t("300+", "300+", "300+"),
              label: t("Players each week", "لاعب أسبوعياً", "Игроков в неделю"),
            },
          ],
        },
        {
          id: "aev",
          kind: "events",
          title: t("Events", "الفعاليات", "События"),
          items: [
            {
              type: "session",
              title: t("Winter cup", "كأس الشتاء", "Зимний кубок"),
              description: t(
                "A friendly tournament for all under-10 groups.",
                "بطولة ودية لكل مجموعات تحت 10 سنوات.",
                "Товарищеский турнир для групп до 10 лет.",
              ),
              startsAt: "2026-12-12T09:00",
              endsAt: "2026-12-12T13:00",
              venue: t("Al Barsha branch", "فرع البرشاء", "Филиал Аль-Барша"),
              address: t(
                "Street 12, Al Barsha, Dubai",
                "شارع 12، البرشاء، دبي",
                "Улица 12, Аль-Барша, Дубай",
              ),
            },
          ],
        },
      ],
    },
    {
      id: "contact",
      path: "/contact",
      title: t("Contact", "تواصل معنا", "Контакты"),
      sections: [
        {
          id: "cth",
          kind: "hero",
          title: t("Talk to us", "تحدّث إلينا", "Свяжитесь с нами"),
          background: "plain",
        },
        {
          id: "ct",
          kind: "contact",
          title: t("Visit or call", "زرنا أو اتصل", "Приходите или звоните"),
          email: "hello@elite.example",
          phone: "+971 4 555 0100",
          address: t("Street 12, Al Barsha", "شارع 12، البرشاء", "Улица 12, Аль-Барша"),
          city: t("Dubai", "دبي", "Дубай"),
          country: "AE",
          social: ["https://instagram.example/elite"],
        },
        { id: "cbr", kind: "branches", title: t("Branches", "الفروع", "Филиалы") },
      ],
    },
    {
      id: "privacy",
      path: "/privacy",
      title: t("Privacy", "الخصوصية", "Конфиденциальность"),
      sections: [
        {
          id: "pv",
          kind: "text",
          title: t("Privacy notice", "إشعار الخصوصية", "Политика конфиденциальности"),
          body: t(
            "This website sets no cookies and runs no advertising or tracking scripts.\n\nWhen you book a trial or register, your details go to the academy through Academorix and are kept with the academy's data in Finland (Helsinki), for now.",
            "لا يضع هذا الموقع ملفات تعريف ارتباط ولا يشغّل إعلانات أو أدوات تتبّع.\n\nعند حجز تجربة أو التسجيل، تصل بياناتك إلى الأكاديمية عبر Academorix وتُحفظ مع بيانات الأكاديمية حالياً في فنلندا (هلسنكي).",
            "Сайт не использует cookie и не запускает рекламу или трекеры.\n\nДанные хранятся вместе с данными академии, пока в Италии (Милан).",
          ),
        },
      ],
    },
    {
      // A second document: five titled parts, so the page reads as one document with contents.
      id: "terms",
      path: "/terms",
      title: t("Terms", "الشروط", "Условия"),
      sections: [
        {
          id: "tm1",
          kind: "text",
          title: t("Terms of membership", "شروط العضوية", "Условия членства"),
          body: t(
            "These terms apply to every group, camp and trial session at Elite Sports Academy. By registering a child you agree to them on the child's behalf.\n\nThey were last changed on 1 September 2026.",
            "تسري هذه الشروط على كل مجموعة ومخيّم وحصة تجريبية في أكاديمية إيليت الرياضية. بتسجيل طفلك فإنك توافق عليها نيابةً عنه.\n\nآخر تعديل لها كان في 1 سبتمبر 2026.",
            "Эти условия действуют для всех групп, лагерей и пробных занятий Elite Sports Academy. Записывая ребёнка, вы принимаете их от его имени.\n\nПоследнее изменение: 1 сентября 2026 года.",
          ),
        },
        {
          id: "tm2",
          kind: "text",
          title: t("Fees and payment", "الرسوم والدفع", "Стоимость и оплата"),
          body: t(
            "Monthly fees are taken on the first day of each month; term fees before the first session of the term. Prices include VAT.\n\nIf a payment fails we tell you in the app and keep the place for seven days.",
            "تُحصَّل الرسوم الشهرية في اليوم الأول من كل شهر، ورسوم الفصل قبل أول حصة فيه. الأسعار شاملة ضريبة القيمة المضافة.\n\nإذا تعذّر الدفع نبلغك في التطبيق ونحتفظ بالمكان لمدة سبعة أيام.",
            "Ежемесячная оплата списывается первого числа каждого месяца, оплата за четверть — до первого занятия. Цены включают НДС.\n\nЕсли платёж не прошёл, мы сообщим в приложении и сохраним место на семь дней.",
          ),
        },
        {
          id: "tm3",
          kind: "text",
          title: t("Missed sessions and refunds", "الحصص الفائتة والاسترداد", "Пропуски и возвраты"),
          body: t(
            "A missed session can be made up within four weeks in a group of the same level that has a free place. Sessions we cancel are made up or refunded.\n\nYou can leave at the end of any month with fourteen days' notice in the app.",
            "يمكن تعويض الحصة الفائتة خلال أربعة أسابيع في مجموعة من المستوى نفسه فيها مكان شاغر. أما الحصص التي نلغيها فنعوّضها أو نردّ رسومها.\n\nيمكنك المغادرة في نهاية أي شهر بإشعار قبل أربعة عشر يوماً عبر التطبيق.",
            "Пропущенное занятие можно отработать в течение четырёх недель в группе того же уровня, где есть свободное место. Отменённые нами занятия мы переносим или возвращаем за них деньги.\n\nВыйти можно в конце любого месяца, предупредив за четырнадцать дней в приложении.",
          ),
        },
        {
          id: "tm4",
          kind: "text",
          title: t("Photos and filming", "الصور والتصوير", "Фото и видео"),
          body: t(
            "We only take photos of a child whose family has said yes in the app, and we never name a child in a caption. You can change your answer at any time.",
            "لا نلتقط صوراً إلا للطفل الذي وافقت عائلته على ذلك في التطبيق، ولا نذكر اسم أي طفل في تعليق. يمكنك تغيير موافقتك في أي وقت.",
            "Мы фотографируем ребёнка, только если семья разрешила это в приложении, и никогда не подписываем фото именем ребёнка. Ответ можно изменить в любой момент.",
          ),
        },
        {
          id: "tm5",
          kind: "text",
          title: t("Changes to these terms", "التغييرات على هذه الشروط", "Изменения условий"),
          body: t(
            "We tell families in the app at least thirty days before a change takes effect.",
            "نبلغ العائلات في التطبيق قبل ثلاثين يوماً على الأقل من سريان أي تغيير.",
            "Мы сообщаем семьям в приложении не позднее чем за тридцать дней до вступления изменений в силу.",
          ),
        },
      ],
    },
  ],
  seo: {
    title: t("Elite Sports Academy", "أكاديمية إيليت الرياضية", "Elite Sports Academy"),
    description: t(
      "Youth sports academy in Dubai.",
      "أكاديمية رياضية للناشئين في دبي.",
      "Детская спортивная академия в Дубае.",
    ),
  },
};

const slot = (weekday, start, end) => ({ weekday, start, end });
const fee = (amountMinor, cadence = "monthly") => ({ amountMinor, currency: "AED", cadence });
const prog = (key, label, minAge, maxAge, slots, f, availability, description = null) => ({
  key,
  label,
  description,
  place: null,
  address: null,
  minAge,
  maxAge,
  slots,
  fee: f,
  availability,
});
const PROGRAMMES = [
  prog(
    "p1",
    t("Mini Kickers", "الركّالون الصغار", "Мини-футбол"),
    4,
    6,
    [slot(1, "16:00", "17:00"), slot(6, "09:00", "10:00")],
    fee(45000),
    "open",
    t(
      "First steps with a ball: fun, balance and teamwork.",
      "خطوات أولى مع الكرة: متعة وتوازن وعمل جماعي.",
      "Первые шаги с мячом.",
    ),
  ),
  prog(
    "p2",
    t("U10 Football", "كرة القدم تحت 10", "Футбол до 10 лет"),
    7,
    9,
    [slot(1, "17:00", "18:30"), slot(3, "17:00", "18:30")],
    fee(65000),
    "few",
  ),
  prog(
    "p3",
    t("U12 Girls Football", "كرة القدم للبنات تحت 12", "Футбол девочки до 12"),
    10,
    12,
    [slot(2, "17:00", "18:30"), slot(4, "17:00", "18:30")],
    fee(65000),
    "open",
  ),
  prog(
    "p4",
    t("Swim Squad", "فريق السباحة", "Команда по плаванию"),
    7,
    14,
    [slot(2, "16:00", "17:00"), slot(5, "16:00", "17:00")],
    fee(70000),
    "full",
  ),
  prog(
    "p5",
    t("Junior Tennis", "التنس للناشئين", "Детский теннис"),
    8,
    14,
    [slot(3, "16:00", "17:00"), slot(6, "10:00", "11:00")],
    fee(180000, "termly"),
    "open",
  ),
  prog(
    "p6",
    t("Karate Foundations", "أساسيات الكاراتيه", "Основы карате"),
    6,
    12,
    [slot(4, "16:00", "17:00")],
    fee(55000),
    null,
  ),
  prog(
    "p7",
    t(
      "U14 Football Development League",
      "دوري تطوير كرة القدم تحت 14",
      "Футбольная лига развития до 14 лет",
    ),
    12,
    14,
    [slot(2, "18:30", "20:00"), slot(4, "18:30", "20:00"), slot(6, "11:00", "12:30")],
    fee(75000),
    "few",
    t(
      "Three sessions a week and a match every other Saturday against academies across Dubai. Players are picked after a trial.",
      "ثلاث حصص في الأسبوع ومباراة كل أسبوعين يوم السبت مع أكاديميات من مختلف أنحاء دبي. يُختار اللاعبون بعد حصة تجريبية.",
      "Три тренировки в неделю и матч раз в две недели по субботам с академиями со всего Дубая. Игроков отбирают после пробного занятия.",
    ),
  ),
  prog(
    "p8",
    t(
      "Teen Tennis Performance Squad",
      "فريق التنس التنافسي للمراهقين",
      "Соревновательная теннисная группа для подростков",
    ),
    13,
    16,
    [slot(1, "18:00", "19:30"), slot(5, "17:00", "18:30")],
    fee(210000, "termly"),
    "open",
    t(
      "Match play, serve technique and fitness for players who already rally with confidence.",
      "لعب المباريات وتقنية الإرسال واللياقة للاعبين الذين يتبادلون الكرة بثقة.",
      "Игровая практика, техника подачи и физподготовка для тех, кто уже уверенно держит розыгрыш.",
    ),
  ),
  prog(
    "p9",
    t("Little Splashers", "صغار السباحة", "Малыши в воде"),
    3,
    4,
    [slot(6, "08:30", "09:00")],
    fee(38000),
    "open",
    t(
      "Thirty minutes of water play with a parent in the teaching pool.",
      "ثلاثون دقيقة من اللعب في الماء برفقة أحد الوالدين في مسبح التعليم.",
      "Полчаса игр в воде вместе с родителем в учебном бассейне.",
    ),
  ),
];
/**
 * Each group's sport and branch (content contract §1: registry keys and the public key of the
 * branch in the branches section), for the sport and branch filters, the sport tags, the week's
 * sport colours, the home sport tiles and the programme page's "same group at another branch".
 */
const GROUP_PLACE = {
  p1: ["football", "b1"],
  p2: ["football", "b1"],
  p3: ["football", "b1"],
  p4: ["swimming", "b2"],
  p5: ["tennis", "b3"],
  p6: ["karate", "b1"],
  p7: ["football", "b1"],
  p8: ["tennis", "b3"],
  p9: ["swimming", "b2"],
};
for (const p of PROGRAMMES) {
  const [sport, branch] = GROUP_PLACE[p.key];
  Object.assign(p, { sports: [sport], branch });
}
// Wave 3j: a team card's latest match (the Teams page's Results switch is on, scores show, ages 9 and
// over) and one group's coach with the official photo.
const LATEST = {
  p7: { outcome: "won", us: 3, them: 1, on: "2026-11-08", opponent: null },
  p3: { outcome: "drew", us: 2, them: 2, on: "2026-11-09", opponent: null },
  p8: { outcome: "lost", us: 1, them: 2, on: "2026-11-07", opponent: null },
};
for (const p of PROGRAMMES) if (LATEST[p.key]) p.latest = LATEST[p.key];
PROGRAMMES.find((p) => p.key === "p2").coach = {
  key: "c1",
  label: t("Omar", "عمر", "Омар"),
  description: t("Head football coach", "مدرب كرة القدم الرئيسي", "Главный тренер по футболу"),
  photo: staffPhoto("stf_elitecoach064"),
};
const ELITE_DATA = {
  timeZone: "Asia/Dubai",
  // The verification marks the server decides (domain site-marks.ts): Elite is verified, two of its
  // six coaches are (Hana and Karim), the other four have no mark.
  marks: {
    academy: { verified: true, checkedOn: "2026-11-10" },
    coaches: { c1: { verified: true }, c2: { verified: true } },
  },
  sections: [
    ...["progs", "plist"].map((sectionId) => ({
      sectionId,
      kind: "programmes",
      items: PROGRAMMES,
    })),
    ...["sched", "tt"].map((sectionId) => ({
      sectionId,
      kind: "schedule",
      items: PROGRAMMES.map(({ fee: _f, availability: _a, minAge: _x, maxAge: _y, ...p }) => p),
    })),
    {
      sectionId: "trials",
      kind: "trials",
      items: [
        {
          key: "t1",
          sports: ["football"],
          branch: "b1",
          minAge: 7,
          maxAge: 12,
          label: t(
            "Football trial, ages 7 to 12",
            "تجربة كرة القدم، 7 إلى 12 سنة",
            "Пробное по футболу, 7–12",
          ),
          description: null,
          place: t("Al Barsha pitch", "ملعب البرشاء", "Поле Аль-Барша"),
          address: null,
          startsAt: "2026-11-16T17:00",
          endsAt: "2026-11-16T18:00",
          bookable: true,
          coach: {
            key: "c1",
            label: t("Omar", "عمر", "Омар"),
            description: t(
              "Head football coach",
              "مدرب كرة القدم الرئيسي",
              "Главный тренер по футболу",
            ),
            photo: staffPhoto("stf_elitecoach064"),
          },
        },
        {
          key: "t2",
          sports: ["swimming"],
          branch: "b2",
          minAge: 5,
          maxAge: 14,
          label: t("Swimming assessment", "تقييم السباحة", "Оценка по плаванию"),
          description: null,
          place: t("Jumeirah pool", "مسبح جميرا", "Бассейн Джумейра"),
          address: null,
          startsAt: "2026-11-18T16:00",
          endsAt: "2026-11-18T16:45",
          bookable: true,
        },
        {
          key: "t3",
          sports: ["tennis"],
          branch: "b3",
          minAge: 8,
          maxAge: 16,
          label: t("Tennis taster", "تجربة التنس", "Пробное по теннису"),
          description: null,
          place: t("Mirdif courts", "ملاعب مردف", "Корты Мирдиф"),
          address: null,
          startsAt: "2026-11-21T10:00",
          endsAt: "2026-11-21T11:00",
          bookable: false,
        },
      ],
    },
    {
      sectionId: "fees",
      kind: "fees",
      items: [
        {
          key: "f1",
          label: t("Monthly, one sport", "شهري، رياضة واحدة", "Помесячно, один спорт"),
          description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
          place: null,
          address: null,
          fee: fee(65000),
        },
        {
          key: "f2",
          label: t("Term, one sport", "فصل، رياضة واحدة", "Четверть, один спорт"),
          description: t(
            "Twelve weeks, two sessions a week.",
            "اثنا عشر أسبوعاً، حصتان أسبوعياً.",
            "Двенадцать недель.",
          ),
          place: null,
          address: null,
          fee: fee(180000, "termly"),
        },
        {
          key: "f3",
          label: t("Year, any two sports", "سنة، أي رياضتين", "Год, два вида спорта"),
          description: null,
          place: null,
          address: null,
          fee: fee(1250000, "annual"),
        },
      ],
      // The offers the academy chose (a sibling rule, a promotion, an early bird, one that ended
      // recently) and the camp one of them names; terms only, never a code or a family's price.
      offers: [
        {
          key: "o1",
          label: t("Sibling offer", "عرض الإخوة", "Скидка для братьев и сестёр"),
          description: t(
            "On monthly and term fees.",
            "على الرسوم الشهرية ورسوم الفصل.",
            "На помесячную оплату и оплату за семестр.",
          ),
          place: null,
          address: null,
          offer: {
            type: "sibling",
            state: "live",
            siblings: { secondChildBps: 1000, thirdPlusBps: 1000 },
            startsOn: null,
            endsOn: null,
            appliesTo: { scope: "all", programmes: [], camps: [] },
          },
        },
        {
          key: "o2",
          label: t("Pay by term", "الدفع بالفصل", "Оплата за семестр"),
          description: t(
            "Pay a term of 12 weeks at once.",
            "ادفع فصلًا كاملًا من 12 أسبوعًا دفعة واحدة.",
            "Оплатите семестр из 12 недель сразу.",
          ),
          place: null,
          address: null,
          offer: {
            type: "promotion",
            state: "live",
            discount: { kind: "fixed", value: 10000, currency: "AED" },
            startsOn: null,
            endsOn: null,
            appliesTo: { scope: "programmes", programmes: ["p1", "p2"], camps: [] },
          },
        },
        {
          key: "o3",
          label: t(
            "Early bird for the winter camp",
            "التسجيل المبكر للمخيم الشتوي",
            "Ранняя запись в зимний лагерь",
          ),
          description: null,
          place: null,
          address: null,
          offer: {
            type: "early_bird",
            state: "live",
            discount: { kind: "fixed", value: 6000, currency: "AED" },
            startsOn: null,
            endsOn: "2026-11-30",
            appliesTo: {
              scope: "camps",
              programmes: [],
              camps: [{ key: "k1", listMinor: 60000, afterMinor: 54000, currency: "AED" }],
            },
          },
        },
        {
          key: "o4",
          label: t(
            "Early bird for the autumn camp",
            "التسجيل المبكر للمخيم الخريفي",
            "Ранняя запись в осенний лагерь",
          ),
          description: null,
          place: null,
          address: null,
          offer: {
            type: "early_bird",
            state: "live",
            discount: { kind: "fixed", value: 6000, currency: "AED" },
            startsOn: null,
            endsOn: "2026-10-31",
            appliesTo: {
              scope: "camps",
              programmes: [],
              camps: [{ key: "k2", listMinor: 60000, afterMinor: 54000, currency: "AED" }],
            },
          },
        },
      ],
      camps: [
        {
          key: "k1",
          label: t("Winter camp", "المخيم الشتوي", "Зимний лагерь"),
          description: null,
          place: null,
          address: null,
          fee: fee(60000, "annual"),
        },
        {
          key: "k2",
          label: t("Autumn camp", "المخيم الخريفي", "Осенний лагерь"),
          description: null,
          place: null,
          address: null,
          fee: fee(60000, "annual"),
        },
      ],
    },
    {
      sectionId: "team",
      kind: "coaches",
      items: [
        [
          "c1",
          t("Hana", "هناء", "Хана"),
          t("Swimming coach", "مدربة سباحة", "Тренер по плаванию"),
          ["swimming"],
          "stf_elitecoach064",
        ],
        [
          "c2",
          t("Karim", "كريم", "Карим"),
          t("Head football coach", "مدرب كرة القدم الأول", "Главный тренер по футболу"),
          ["football"],
          "stf_elitecoach065",
        ],
        [
          "c3",
          t("Maya", "مايا", "Майя"),
          t("Tennis coach", "مدربة تنس", "Тренер по теннису"),
          ["tennis"],
          "stf_elitecoach066",
        ],
        [
          "c4",
          t("Yusuf", "يوسف", "Юсуф"),
          t("Karate coach", "مدرب كاراتيه", "Тренер по карате"),
          ["karate"],
          "stf_elitecoach067",
        ],
        [
          "c5",
          t("Priya", "بريا", "Прия"),
          t("Swimming coach", "مدربة سباحة", "Тренер по плаванию"),
          ["swimming"],
          "stf_elitecoach068",
        ],
        [
          "c6",
          t("Tariq", "طارق", "Тарик"),
          t("Early-years football coach", "مدرب كرة القدم للصغار", "Тренер по футболу для малышей"),
          ["football"],
          "stf_elitecoach069",
        ],
      ].map(([key, label, description, sports, photoKey]) => ({
        key,
        label,
        description,
        place: null,
        address: null,
        sports,
        photo: staffPhoto(photoKey),
      })),
    },
    ...["where", "cbr"].map((sectionId) => ({
      sectionId,
      kind: "branches",
      items: [
        {
          key: "b1",
          label: t("Al Barsha", "البرشاء", "Аль-Барша"),
          description: t(
            "Two floodlit pitches and a sports hall.",
            "ملعبان مضاءان وصالة رياضية.",
            "Два поля с освещением и зал.",
          ),
          place: null,
          address: t(
            "Street 12, Al Barsha, Dubai",
            "شارع 12، البرشاء، دبي",
            "Улица 12, Аль-Барша, Дубай",
          ),
          sports: ["football", "karate"],
          location: { lat: 25.1124, lng: 55.1946 },
        },
        {
          key: "b2",
          label: t("Jumeirah", "جميرا", "Джумейра"),
          description: t("25 m indoor pool.", "مسبح داخلي 25 متراً.", "Крытый бассейн 25 м."),
          place: null,
          address: t(
            "Beach Road, Jumeirah 2, Dubai",
            "شارع الشاطئ، جميرا 2، دبي",
            "Бич-роуд, Джумейра 2, Дубай",
          ),
          sports: ["swimming"],
          location: { lat: 25.2048, lng: 55.2408 },
        },
        {
          key: "b3",
          label: t("Mirdif", "مردف", "Мирдиф"),
          description: null,
          place: null,
          address: t(
            "Algeria Street, Mirdif, Dubai",
            "شارع الجزائر، مردف، دبي",
            "Улица Алжир, Мирдиф, Дубай",
          ),
          sports: ["tennis"],
          location: null,
        },
      ],
    })),
  ],
};

const DUNES_NUMBERS = [
  { value: t("1:6", "1:6"), label: t("Coach to swimmers", "مدرب لكل ستة سبّاحين") },
  { value: t("2", "2"), label: t("Sports", "رياضتان") },
  { value: t("25 m", "25 م"), label: t("Indoor pool", "مسبح داخلي") },
  { value: t("9", "9"), label: t("Years coaching", "سنوات من التدريب") },
];
const DUNES_LEAVES_OUT = new Set(["gallery", "quotes", "coaches"]);
const withoutPhoto = ({ image: _image, imageSide: _side, ...s }) =>
  s.background === "photo" ? { ...s, background: "brand" } : s;

const DUNES_DOC = {
  ...ELITE_DOC,
  defaultLocale: "ar",
  locales: ["ar", "en", "ur", "fa"],
  design: { preset: "clean", mode: "light" },
  announcement: null,
  header: {
    ...ELITE_DOC.header,
    links: ELITE_DOC.header.links.filter((l) => l.href !== "/camps"),
  },
  footer: {
    ...ELITE_DOC.footer,
    // A copy: Elite's list gets its Fixtures and results link later, and Dunes has no such page.
    links: [...ELITE_DOC.footer.links],
    tagline: t(
      "Swimming and tennis for ages 4 to 15 in Abu Dhabi.",
      "السباحة والتنس للأعمار من 4 إلى 15 في أبوظبي.",
    ),
  },
  pages: ELITE_DOC.pages
    .filter((p) => p.id !== "camps")
    .map((p) => ({
      ...p,
      // Elite's pictures, reviews and coaches stay Elite's: Dunes shows the brand illustration.
      sections: p.sections
        .filter((s) => !DUNES_LEAVES_OUT.has(s.kind))
        .map(withoutPhoto)
        .map((s) =>
          p.id === "home" && s.kind === "hero"
            ? {
                ...s,
                title: t("Swim and tennis for every age", "سباحة وتنس لكل الأعمار"),
                eyebrow: t("Abu Dhabi", "أبوظبي"),
                subtitle: t(
                  "Coached swimming and tennis on Saadiyat, after school and on Saturday mornings.",
                  "حصص سباحة وتنس بإشراف مدربين في السعديات، بعد المدرسة وصباح السبت.",
                ),
              }
            : p.id === "home" && s.kind === "numbers"
              ? { ...s, items: DUNES_NUMBERS }
              : // Dunes keeps its fees to itself: the cards say "Ask us about fees".
                s.kind === "programmes"
                ? { ...s, showFee: false }
                : // Its only event is over: the section shows its quiet state.
                  s.kind === "events"
                  ? {
                      ...s,
                      items: s.items.map((e) => ({
                        ...e,
                        startsAt: "2026-10-10T09:00",
                        endsAt: "2026-10-10T12:00",
                      })),
                    }
                  : s,
        ),
    })),
  seo: { title: t("Dunes Swim and Tennis", "الكثبان للسباحة والتنس") },
};

// Dunes shows the quiet states of the live sections: one place (no map filter), fees not shown on
// the groups, a full group, no trial dates, a free first session among the fees.
// Wave 3f: Dunes promotes the Academorix app with the school chosen, from a section on Home.
{
  const home = DUNES_DOC.pages.find((p) => p.path === "/");
  home.sections.splice(home.sections.length - 1, 0, { id: "dapp", kind: "app", googlePlay: false });
  DUNES_DOC.app = {
    which: "academorix",
    name: "Academorix",
    appStoreId: "6818081943",
    playPackage: "app.academorix.mobile",
    academy: "dunes",
    phones: true,
    done: true,
    page: true,
  };
}

const DUNES_PROGRAMMES = [
  prog(
    "d1",
    t("Learn to swim", "تعلّم السباحة", "Учимся плавать"),
    4,
    7,
    [slot(0, "16:00", "16:45"), slot(2, "16:00", "16:45")],
    null,
    "few",
    t(
      "Water confidence and first strokes in the shallow pool.",
      "الثقة في الماء وأولى ضربات السباحة في المسبح الضحل.",
      "Уверенность в воде и первые гребки в мелком бассейне.",
    ),
  ),
  prog(
    "d2",
    t("Stroke school", "مدرسة أساليب السباحة", "Школа стилей плавания"),
    8,
    11,
    [slot(1, "17:00", "18:00"), slot(3, "17:00", "18:00")],
    null,
    "open",
  ),
  prog(
    "d3",
    t("Junior tennis", "التنس للناشئين", "Детский теннис"),
    6,
    10,
    [slot(6, "09:00", "10:00")],
    null,
    "full",
  ),
  prog(
    "d4",
    t("Teen tennis", "التنس للمراهقين", "Теннис для подростков"),
    11,
    15,
    [slot(0, "17:00", "18:30"), slot(3, "18:00", "19:30")],
    null,
    "open",
    t(
      "Rallies, serves and friendly matches for players who know the basics.",
      "تبادل الكرات والإرسال ومباريات ودية للاعبين الذين يعرفون الأساسيات.",
      "Розыгрыши, подача и товарищеские матчи для тех, кто знает основы.",
    ),
  ),
];
const DUNES_PLACE = {
  key: "s1",
  label: t("Saadiyat", "السعديات", "Саадият"),
  description: t(
    "Indoor pool and two hard courts.",
    "مسبح داخلي وملعبان صلبان للتنس.",
    "Крытый бассейн и два хардовых корта.",
  ),
  place: null,
  address: t(
    "Saadiyat Cultural District, Abu Dhabi",
    "المنطقة الثقافية في السعديات، أبوظبي",
    "Культурный район Саадият, Абу-Даби",
  ),
  sports: ["swimming", "tennis"],
  location: { lat: 24.5398, lng: 54.4339 },
};
const DUNES_DATA = {
  timeZone: "Asia/Dubai",
  // Verified academy, no coach marks (the sample site draws no coaches section; the stand-in is
  // here so the payload matches the seed's Dunes).
  marks: { academy: { verified: true, checkedOn: "2026-10-28" }, coaches: {} },
  sections: [
    ...["progs", "plist"].map((sectionId) => ({
      sectionId,
      kind: "programmes",
      items: DUNES_PROGRAMMES,
    })),
    ...["sched", "tt"].map((sectionId) => ({
      sectionId,
      kind: "schedule",
      items: DUNES_PROGRAMMES.map(
        ({ fee: _f, availability: _a, minAge: _x, maxAge: _y, ...p }) => p,
      ),
    })),
    { sectionId: "trials", kind: "trials", items: [] },
    {
      sectionId: "fees",
      kind: "fees",
      items: [
        {
          key: "g1",
          label: t("First session", "الحصة الأولى", "Первое занятие"),
          description: t("One session to try.", "حصة واحدة للتجربة.", "Одно пробное занятие."),
          place: null,
          address: null,
          fee: { amountMinor: 0, currency: "AED", cadence: null },
        },
        {
          key: "g2",
          label: t("Monthly", "شهري", "Помесячно"),
          description: t("Two sessions a week.", "حصتان في الأسبوع.", "Два занятия в неделю."),
          place: null,
          address: null,
          fee: fee(48000),
        },
      ],
    },
    ...["where", "cbr"].map((sectionId) => ({
      sectionId,
      kind: "branches",
      items: [DUNES_PLACE],
    })),
  ],
};

// --- Wave 3 samples (integration, 15 Nov 2026): news posts, fixtures and results, the
// organisation hub (horizon.localhost), the website's forms and publishable widget keys, so every
// page and widget shows locally. All made up: names, teams, opponents and numbers.

/** The news posts of Elite (`/sites/news`, `/sites/news/post`), newest first. */
const NEWS_AUTHOR = {
  name: t("Karim", "كريم", "Карим"),
  role: t("Head football coach", "مدرب كرة القدم الأول", "Главный тренер по футболу"),
  photo: staffPhoto("stf_elitecoach065"),
  key: "au1",
  // The server's Verified coach mark for the author (the sample's Karim is verified).
  verified: true,
};
const NEWS_POSTS = [
  {
    slug: "winter-camp-2026",
    topic: "camps",
    title: t(
      "Winter camp: four days of every sport",
      "المخيّم الشتوي: أربعة أيام لكل الرياضات",
      "Зимний лагерь: четыре дня всех видов спорта",
    ),
    body: t(
      "Our winter camp runs from 21 to 24 December at Al Barsha, from 09:00 to 13:00 each day.\n\n## What a day looks like\n\nEach morning starts with a warm-up together, then children rotate between football, swimming, tennis and karate in small groups.\n\n![Players run a passing drill](img_elitegal008)\n\nWhat is included:\n\n- Lunch and a water bottle\n- Coaches Omar and Sara lead the days\n- A *small* group for every child\n\nHow to book:\n\n1. Pick the days in the Elite app\n2. Pay by card\n3. Bring a water bottle on day one\n\n> We keep groups small so every child gets the ball.\n\nPlaces are limited to 60 children, so **book early** if you can. [See the camp page](/camps).",
      "يقام مخيّمنا الشتوي من 21 إلى 24 ديسمبر في البرشاء، من 09:00 إلى 13:00 كل يوم.\n\n## كيف يبدو اليوم\n\nيبدأ كل صباح بإحماء جماعي، ثم يتنقّل الأطفال في مجموعات صغيرة بين كرة القدم والسباحة والتنس والكاراتيه.\n\n![لاعبون يتدربون على التمرير](img_elitegal008)\n\nما يشمله المخيّم:\n\n- الغداء وزجاجة ماء\n- يقود الأيام المدرّبان عمر وسارة\n- مجموعة *صغيرة* لكل طفل\n\nطريقة الحجز:\n\n1. اختاروا الأيام في تطبيق إيليت\n2. ادفعوا بالبطاقة\n3. أحضروا زجاجة ماء في اليوم الأول\n\n> نُبقي المجموعات صغيرة ليحصل كل طفل على الكرة.\n\nالأماكن محدودة بستين طفلاً، لذلك **احجزوا مبكراً** إن أمكن. [صفحة المخيّم](/camps).",
      "Зимний лагерь проходит с 21 по 24 декабря в Аль-Барше, каждый день с 09:00 до 13:00.\n\n## Как проходит день\n\nКаждое утро начинается с общей разминки, затем дети в небольших группах переходят между футболом, плаванием, теннисом и карате.\n\n![Игроки отрабатывают передачи](img_elitegal008)\n\nЧто входит:\n\n- Обед и бутылка воды\n- Дни ведут тренеры Омар и Сара\n- *Небольшая* группа для каждого ребёнка\n\nКак записаться:\n\n1. Выберите дни в приложении Elite\n2. Оплатите картой\n3. В первый день возьмите бутылку воды\n\n> Мы держим группы небольшими, чтобы каждому ребёнку доставался мяч.\n\nМест всего 60, поэтому **записывайтесь заранее**. [Страница лагеря](/camps).",
    ),
    cover: "img_elitehero004",
    publishedAt: "2026-11-12T08:00:00.000Z",
    links: [
      {
        label: t("Book the winter camp", "احجز المخيّم الشتوي", "Записаться в лагерь"),
        href: "/trial",
      },
    ],
  },
  {
    slug: "under-10s-win-the-league-cup",
    topic: "results",
    title: t(
      "Under 10s reach the league cup final",
      "فريق تحت 10 سنوات يبلغ نهائي كأس الدوري",
      "Команда до 10 лет вышла в финал кубка лиги",
    ),
    body: t(
      "Our boys under 10 beat Creek Juniors 3 to 1 on Saturday and play the final on 29 November.\n\nThank you to every family who came to cheer.",
      "فاز فريق الأولاد تحت 10 سنوات على كريك جونيورز 3 مقابل 1 يوم السبت، ويلعب النهائي في 29 نوفمبر.\n\nشكراً لكل العائلات التي حضرت للتشجيع.",
      "Наши мальчики до 10 лет обыграли «Крик Джуниорс» со счётом 3:1 в субботу и сыграют в финале 29 ноября.\n\nСпасибо всем семьям, которые пришли поддержать.",
    ),
    cover: "img_elitegal032",
    publishedAt: "2026-11-09T15:30:00.000Z",
    links: [],
  },
  {
    slug: "new-learn-to-swim-groups",
    topic: "swimming",
    title: t(
      "New learn to swim groups on Saturdays",
      "مجموعات جديدة لتعلّم السباحة أيام السبت",
      "Новые группы обучения плаванию по субботам",
    ),
    body: t(
      "From 21 November we add two learn to swim groups at Jumeirah on Saturday mornings, for ages 4 to 7.\n\nGoggles and floats are provided.",
      "ابتداءً من 21 نوفمبر نضيف مجموعتين لتعلّم السباحة في جميرا صباح كل سبت، للأعمار من 4 إلى 7.\n\nنوفّر النظارات وأدوات الطفو.",
      "С 21 ноября мы открываем две группы обучения плаванию в Джумейре по субботам утром, для детей 4–7 лет.\n\nОчки и доски для плавания выдаём.",
    ),
    cover: "img_elitegal028",
    publishedAt: "2026-11-04T07:00:00.000Z",
    links: [{ label: t("See the timetable", "اطّلع على الجدول", "Расписание"), href: "/timetable" }],
  },
  {
    slug: "meet-our-new-tennis-coach",
    topic: "academy",
    title: t(
      "Meet Maya, our new tennis coach",
      "تعرّفوا على مايا، مدربة التنس الجديدة",
      "Знакомьтесь: Майя, наш новый тренер по теннису",
    ),
    body: t(
      "Maya joins us from a club in Abu Dhabi and leads the junior tennis groups at Mirdif from this week.",
      "تنضم إلينا مايا قادمة من نادٍ في أبوظبي، وتقود مجموعات التنس للناشئين في مردف ابتداءً من هذا الأسبوع.",
      "Майя пришла к нам из клуба в Абу-Даби и с этой недели ведёт детские группы по теннису в Мирдифе.",
    ),
    cover: "img_elitegal016",
    publishedAt: "2026-10-28T10:00:00.000Z",
    links: [],
  },
];

const words = (s) => (s ?? "").split(/\s+/).filter(Boolean).length;
const firstPara = (body) =>
  Object.fromEntries(Object.entries(body).map(([l, v]) => [l, v.split(/\n{2,}/)[0].slice(0, 180)]));
const coverOf = (key, alt) => photo(key, alt);
const COVER_ALT = {
  img_elitehero004: t(
    "Children warm up together on the pitch before a session",
    "أطفال يقومون بالإحماء معاً في الملعب قبل الحصة",
    "Дети вместе разминаются на поле перед занятием",
  ),
  img_elitegal032: t(
    "A football team celebrates on the pitch after a match",
    "فريق كرة قدم يحتفل في الملعب بعد مباراة",
    "Футбольная команда радуется на поле после матча",
  ),
  img_elitegal028: t(
    "A swimmer practises front crawl in the indoor pool",
    "سبّاح يتدرّب على السباحة الحرة في المسبح الداخلي",
    "Пловец отрабатывает кроль в крытом бассейне",
  ),
  img_elitegal016: t(
    "A tennis player stretches for a forehand on the hard court",
    "لاعب تنس يمدّ ذراعه لضربة أمامية على الملعب الصلب",
    "Теннисист тянется к мячу для удара справа на хардовом корте",
  ),
};
const summaryOf = (p) => ({
  slug: p.slug,
  title: p.title,
  topic: p.topic,
  excerpt: firstPara(p.body),
  cover: coverOf(p.cover, COVER_ALT[p.cover]),
  publishedAt: p.publishedAt,
  readMinutes: Math.max(1, Math.round(words(p.body.en) / 200)),
});
const postOf = (p) => ({
  ...summaryOf(p),
  body: p.body,
  images: /\(img_elitegal008\)/.test(p.body.en)
    ? [
        photo(
          "img_elitegal008",
          t(
            "A girl runs after the ball during a football drill",
            "فتاة تركض خلف الكرة أثناء تمرين كرة القدم",
            "Девочка бежит за мячом во время футбольного упражнения",
          ),
        ),
      ]
    : [],
  author: NEWS_AUTHOR,
  links: p.links,
});

/** `GET /sites/news?host=&topic=&limit=&offset=` for the sample (Elite only). */
function sampleNewsList(u) {
  const topic = u.searchParams.get("topic");
  const limit = Math.min(Number(u.searchParams.get("limit") ?? 7) || 7, 24);
  const offset = Math.max(Number(u.searchParams.get("offset") ?? 0) || 0, 0);
  const all = NEWS_POSTS.filter((p) => !topic || p.topic === topic);
  const counts = new Map();
  for (const p of NEWS_POSTS) counts.set(p.topic, (counts.get(p.topic) ?? 0) + 1);
  return {
    posts: all.slice(offset, offset + limit).map(summaryOf),
    total: all.length,
    topics: [...counts]
      .map(([t2, count]) => ({ topic: t2, count }))
      .sort((a, b) => b.count - a.count || a.topic.localeCompare(b.topic)),
    timeZone: "Asia/Dubai",
    featuredAuthor: offset === 0 && all.length ? NEWS_AUTHOR : null,
  };
}

/** `GET /sites/news/post?host=&slug=`: the post and up to three others; null is a 404. */
function sampleNewsPost(u) {
  const p = NEWS_POSTS.find((x) => x.slug === u.searchParams.get("slug"));
  if (!p) return null;
  return {
    post: postOf(p),
    more: NEWS_POSTS.filter((x) => x !== p)
      .slice(0, 3)
      .map(summaryOf),
    timeZone: "Asia/Dubai",
  };
}

// Elite's news page, its latest posts on Home, and the fixtures and results page.
ELITE_DOC.pages.push(
  {
    id: "news",
    path: "/news",
    title: t("News", "الأخبار", "Новости"),
    sections: [
      {
        id: "news",
        kind: "news",
        title: t("News from the academy", "أخبار الأكاديمية", "Новости академии"),
        show: "all",
      },
    ],
  },
  {
    id: "results",
    path: "/results",
    title: t("Fixtures and results", "المباريات والنتائج", "Матчи и результаты"),
    sections: [
      {
        id: "res",
        kind: "results",
        title: t("Fixtures and results", "المباريات والنتائج", "Матчи и результаты"),
        intro: t(
          "Our teams' next matches and recent scores. Scores are not shown for groups under 9.",
          "المباريات القادمة لفرقنا ونتائجها الأخيرة. لا تظهر النتائج للمجموعات دون 9 سنوات.",
          "Ближайшие матчи наших команд и последние результаты. Для групп до 9 лет счёт не показывается.",
        ),
        show: "both",
        weeks: 4,
      },
    ],
  },
);
{
  const home = ELITE_DOC.pages.find((p) => p.path === "/");
  const cta = home.sections.findIndex((s) => s.kind === "cta");
  home.sections.splice(cta, 0, {
    id: "hnews",
    kind: "news",
    title: t("Latest news", "آخر الأخبار", "Последние новости"),
    show: "latest",
  });
  const contact = ELITE_DOC.header.links.findIndex((l) => l.href === "/contact");
  ELITE_DOC.header.links.splice(contact, 0, {
    label: t("News", "الأخبار", "Новости"),
    href: "/news",
  });
  ELITE_DOC.footer.links.unshift({
    label: t("Fixtures and results", "المباريات والنتائج", "Матчи и результаты"),
    href: "/results",
  });
}

// Wave 3f: the new section kinds on Elite's pages (the open day on /camps; a video, a social
// post, a download and a map link on /camps; partners on /about; the question form on /contact;
// the app on Home), Dunes' app section, the apps each site promotes (Elite's own app with the
// board's fictional ids; Dunes the Academorix app) and the trial's coach. Fictional throughout.
{
  const page = (path) => ELITE_DOC.pages.find((p) => p.path === path);
  const camps = page("/camps");
  camps.sections.splice(1, 0, {
    id: "cmod",
    kind: "openday",
    date: "2026-12-05",
    startTime: "10:00",
    endTime: "13:00",
    title: t(
      "Come and try a session at our open day",
      "تعالَ وجرّب حصة في يومنا المفتوح",
      "Приходите на пробное занятие в день открытых дверей",
    ),
    // The place as the public sees it (the branch's words, never the record).
    place: { label: t("Downtown Sports Park", "حديقة داون تاون الرياضية", "Downtown Sports Park") },
    cta: {
      label: t("Book a free place", "احجز مكانًا مجانيًا", "Записаться бесплатно"),
      href: "/trial",
    },
  });
  camps.sections.push(
    {
      id: "cmv",
      kind: "video",
      title: t(
        "Winter camp 2025 in two minutes",
        "مخيم الشتاء 2025 في دقيقتين",
        "Зимний лагерь 2025 за две минуты",
      ),
      url: "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
      service: "youtube",
      image: photo(
        "img_elitegal016",
        t(
          "Camp relay race on the Downtown pitch, frame from the video",
          "سباق تتابع في المخيم على ملعب داون تاون، لقطة من الفيديو",
          "Эстафета в лагере на поле Downtown, кадр из видео",
        ),
      ),
    },
    {
      id: "cmdl",
      kind: "download",
      title: t("Winter camp timetable", "جدول مخيم الشتاء", "Расписание зимнего лагеря"),
      body: t(
        "Every day of the camp, with times, groups and what to bring.",
        "كل أيام المخيم مع المواعيد والمجموعات وما يجب إحضاره.",
        "Все дни лагеря: время, группы и что взять с собой.",
      ),
      // The button's own words (board EditorEmbedBlocks "Button words").
      label: t("Download the timetable", "نزّل الجدول", "Скачать расписание"),
      file: { key: "dl_wintercamp2026", name: "winter-camp-timetable.pdf", bytes: 248_000 },
    },
    {
      id: "cmmap",
      kind: "map",
      title: t("Where the camp meets", "مكان تجمّع المخيم", "Где собирается лагерь"),
      place: t(
        "Downtown Sports Park, north gate",
        "حديقة داون تاون الرياضية، البوابة الشمالية",
        "Downtown Sports Park, северные ворота",
      ),
      body: t(
        "Drop-off from 08:30. Parking is free before 09:00.",
        "التسليم من 08:30، والمواقف مجانية قبل 09:00.",
        "Привозите детей с 08:30. Парковка бесплатна до 09:00.",
      ),
      url: "https://www.openstreetmap.org/#map=16/25.1972/55.2744",
      service: "osm",
    },
    {
      id: "cmsoc",
      kind: "social",
      title: t("From last week's camp", "من مخيم الأسبوع الماضي", "С лагеря на прошлой неделе"),
      caption: t(
        "Day three: the relay final. Thank you to every family who came to cheer.",
        "اليوم الثالث: نهائي التتابع. شكرًا لكل عائلة جاءت للتشجيع.",
        "День третий: финал эстафеты. Спасибо всем семьям, которые пришли поболеть.",
      ),
      url: "https://www.instagram.com/p/C0campRelay3/",
      service: "instagram",
      image: photo(
        "img_elitegal028",
        t(
          "Children cheering at the finish line of the relay",
          "أطفال يشجّعون عند خط نهاية التتابع",
          "Дети болеют на финише эстафеты",
        ),
      ),
    },
  );
  // A post the server says is gone (board EditorEmbedBlocks "When the post is gone"): no card, one
  // quiet line and the title.
  camps.sections.push({
    id: "cmsoc2",
    kind: "social",
    title: t(
      "Relay race at the winter camp",
      "سباق التتابع في مخيم الشتاء",
      "Эстафета в зимнем лагере",
    ),
    url: "https://www.instagram.com/p/C0campRelay1/",
    service: "instagram",
    gone: true,
  });
  const about = page("/about");
  about.sections.push({
    id: "apart",
    kind: "partners",
    title: t("Who we work with", "مع من نعمل", "С кем мы работаем"),
    // Board EditorSectionPartners: one list (no groups, no intro); a partner with an address links out.
    items: [
      // Each tile's own mark (brand pictograms): the board draws a shield, a sun, a building and people.
      { name: t("Safe Hands UAE"), href: "https://safehands.example", icon: "guardian" },
      { name: t("Marina Cup"), icon: "programme-elite" },
      { name: t("Desert Sports League"), href: "https://desertleague.example", icon: "venue" },
      { name: t("Marina Community Trust"), icon: "programme-community" },
    ],
  });
  // Wave 3j: a trial and a registration form section with their "Words after sending", shown on the
  // trial and registration done pages (board EditorSectionForm).
  camps.sections.push(
    {
      id: "cftrial",
      kind: "form",
      variant: "trial",
      title: t("Book a trial", "احجز تجربة", "Запишитесь на пробное"),
      doneText: t(
        "Your trial is booked. Bring a water bottle and arrive ten minutes early.",
        "تم حجز تجربتك. أحضر زجاجة ماء وتعال قبل عشر دقائق.",
        "Пробное занятие забронировано. Возьмите бутылку воды и приходите за десять минут.",
      ),
    },
    {
      id: "cfreg",
      kind: "form",
      variant: "register",
      title: t("Register", "سجّل", "Регистрация"),
      doneText: t(
        "Welcome to the academy. We will send your first timetable this week.",
        "مرحبًا بك في الأكاديمية. سنرسل لك أول جدول هذا الأسبوع.",
        "Добро пожаловать в академию. Первое расписание мы пришлём на этой неделе.",
      ),
    },
  );
  const contact = page("/contact");
  contact.sections.splice(1, 0, {
    id: "cform",
    kind: "form",
    variant: "enquiry",
    title: t("Ask us anything", "اسألنا عن أي شيء", "Спросите нас о чём угодно"),
    intro: t(
      "Questions about a group? Send us a message and we will reply.",
      "هل لديك سؤال عن مجموعة؟ أرسل لنا رسالة وسنردّ عليك.",
      "Вопрос о группе? Напишите нам, и мы ответим.",
    ),
    doneText: t(
      "Thank you. We have your request and will be in touch tomorrow.",
      "شكرًا لك. وصلنا طلبك وسنتواصل معك غدًا.",
      "Спасибо. Мы получили заявку и свяжемся завтра.",
    ),
  });
  // The programmes the form section names (the live data's `forms`): three of the groups.
  ELITE_DATA.forms = [
    {
      sectionId: "cform",
      branch: null,
      programmes: PROGRAMMES.slice(0, 3).map(({ key, label, description, place, address }) => ({
        key,
        label,
        description,
        place,
        address,
      })),
    },
  ];
  const home = page("/");
  home.sections.splice(home.sections.length - 1, 0, { id: "happ", kind: "app" });
  ELITE_DOC.app = {
    which: "own",
    name: "Elite Sports",
    appStoreId: "6740112358",
    playPackage: "com.elitesports.family",
    academy: null,
    phones: true,
    done: true,
    page: true,
  };
}

const team = (key, label, extra = {}) => ({
  key,
  label,
  sport: "football",
  scoresHidden: false,
  underNine: false,
  competition: "Dubai Youth League",
  format: "league",
  record: { played: 0, won: 0, drew: 0, lost: 0 },
  ...extra,
});
const match = (key, teamKey, startsAt, home, opponent, venue, score) => ({
  key,
  team: teamKey,
  startsAt,
  home,
  opponent,
  competition: "Dubai Youth League",
  round: null,
  venue,
  state: score === undefined ? "next" : "played",
  score: score ?? null,
  outcome: score ? (score.us > score.them ? "won" : score.us < score.them ? "lost" : "drew") : null,
});
ELITE_DATA.results = [
  {
    sectionId: "res",
    teams: [
      team("tm1", t("Boys football, U10", "كرة القدم للأولاد، تحت 10", "Футбол, мальчики до 10"), {
        record: { played: 6, won: 4, drew: 1, lost: 1 },
      }),
      team("tm2", t("Girls football, U12", "كرة القدم للبنات، تحت 12", "Футбол, девочки до 12"), {
        record: { played: 5, won: 2, drew: 2, lost: 1 },
      }),
      team(
        "tm3",
        t("Football starters, U8", "مبتدئو كرة القدم، تحت 8", "Футбол для начинающих, до 8"),
        {
          scoresHidden: true,
          underNine: true,
          record: { played: 4, won: null, drew: null, lost: null },
        },
      ),
    ],
    matches: [
      match("m1", "tm1", "2026-10-31T09:00", true, "Harbour Youth", "Al Barsha pitch", {
        us: 2,
        them: 0,
      }),
      match("m2", "tm2", "2026-11-01T10:00", false, "Palm District Juniors", null, {
        us: 1,
        them: 1,
      }),
      match("m3", "tm1", "2026-11-07T09:00", false, "Palm District Juniors", null, {
        us: 3,
        them: 1,
      }),
      match("m4", "tm2", "2026-11-08T10:00", true, "Sandbar Sports Club", "Al Barsha pitch", {
        us: 2,
        them: 2,
      }),
      {
        ...match("m5", "tm3", "2026-11-07T08:00", true, "Creek Juniors", "Al Barsha pitch", null),
        state: "played",
      },
      match("m6", "tm1", "2026-11-14T09:00", true, "Creek Juniors", "Al Barsha pitch", {
        us: 3,
        them: 1,
      }),
      match("m7", "tm1", "2026-11-21T09:00", false, "Creek Juniors", null),
      match("m8", "tm2", "2026-11-22T10:00", true, "Harbour Youth", "Al Barsha pitch"),
      match("m9", "tm3", "2026-11-28T08:00", true, "Sandbar Sports Club", "Al Barsha pitch"),
    ],
  },
];

// The organisation hub: horizon.localhost lists both sample academies (canvas SiteOrgHub).
const HUB = {
  academy: {
    slug: "horizon",
    name: "Horizon Sports Group",
    logoUrl: null,
    brandColor: "#1F7A3D",
    defaultLocale: "en",
    country: null,
    theme: null,
  },
  site: {
    schema: 2,
    defaultLocale: "en",
    locales: ["en", "ar", "ru"],
    design: { preset: "bold", mode: "system" },
    announcement: null,
    header: { links: [], button: null },
    footer: { links: [] },
    pages: [],
    seo: { title: { en: "Horizon Sports Group" } },
    orgHub: {
      name: "Horizon Sports Group",
      slug: "horizon",
      host: "horizon.localhost",
      academies: [
        {
          name: "Elite Sports Academy",
          logoUrl: null,
          brandColor: "#1F7A3D",
          host: "elite.localhost:3160",
          sports: ["football", "swimming", "tennis", "karate"],
          branches: 3,
          cities: ["Dubai"],
          minAge: 4,
          maxAge: 16,
          trialPath: "/trial",
        },
        {
          name: "Dunes Swim and Tennis",
          logoUrl: null,
          brandColor: "#1D4E89",
          host: "dunes.localhost:3160",
          sports: ["swimming", "tennis"],
          branches: 1,
          cities: ["Dubai"],
          minAge: 4,
          maxAge: 14,
          trialPath: "/trial",
        },
      ],
      forwardTo: null,
      policies: {
        privacy: "https://academorix.example/legal/privacy",
        terms: "https://academorix.example/legal/terms",
      },
    },
  },
};

// The website's forms (`/sites/forms/*`): on for both samples, codes by email or text message.
// The code is always 123456 here; requests live in memory until the server stops.
const FORM_REQUESTS = new Map();
const FORM_PREFIX = { trial: "TR", register: "RG", enquiry: "EQ" };
let formSeq = 1040;
const mask = (to) =>
  to.includes("@")
    ? `${to[0]}•••@${to.split("@")[1]}`
    : `${to.slice(0, 4)} ••• ••${to.replace(/\D/g, "").slice(-2)}`;

function sampleFormsConfig(u) {
  const kind = u.searchParams.get("kind");
  if (!["trial", "register", "enquiry"].includes(kind ?? "")) return null;
  return {
    on: true,
    channels: ["email", "sms"],
    trialMode: "staff",
    programmes: null,
    challengeKey: null,
    stamp: `${Date.now()}.dev.sample`,
    questions:
      kind === "register"
        ? {
            key: "frm_sample",
            version: 1,
            fields: [
              {
                id: "kit",
                kind: "select",
                label: t("Kit size", "مقاس الزي", "Размер формы"),
                description: null,
                required: true,
                options: [
                  { id: "s", label: t("Small", "صغير", "Маленький") },
                  { id: "m", label: t("Medium", "متوسط", "Средний") },
                  { id: "l", label: t("Large", "كبير", "Большой") },
                ],
                maxLength: null,
              },
            ],
          }
        : null,
  };
}

const viewOf = (r) => ({
  kind: r.kind,
  status: r.status,
  channel: r.channel,
  to: mask(r.to),
  other: r.other,
  resendAt: r.resendAt,
  pausedUntil: null,
  codeExpiresAt: new Date(r.at + 15 * 60_000).toISOString(),
  triesLeft: r.triesLeft,
  outcome: r.status === "sent" ? (r.kind === "trial" ? "requested" : "requested") : null,
  reference: r.status === "sent" ? r.reference : null,
  sentAt: r.status === "sent" ? r.sentAt : null,
  copies: [],
  choice: r.choice,
  ageBand: r.ageBand,
  duplicate: false,
});
const step = (ok, o = {}) => ({ ok, error: null, fields: [], handle: null, view: null, ...o });

function sampleFormStep(path, body) {
  if (path === "/sites/forms") {
    const d = body.details ?? {};
    const fields = [];
    if (!d.name?.trim()) fields.push({ field: "name", code: "name_missing" });
    if (!d.email && !d.phone) fields.push({ field: "contact", code: "contact_missing" });
    if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email))
      fields.push({ field: "email", code: "email_invalid" });
    if (fields.length) return step(false, { error: "invalid", fields });
    const channel = body.channel === "sms" && d.phone ? "sms" : d.email ? "email" : "sms";
    const handle = Array.from(
      { length: 32 },
      () =>
        "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"[
          Math.floor(Math.random() * 62)
        ],
    ).join("");
    const r = {
      kind: body.kind,
      status: "pending",
      channel,
      to: channel === "email" ? d.email : d.phone,
      other: channel === "email" ? (d.phone ? "sms" : null) : d.email ? "email" : null,
      email: d.email,
      phone: d.phone,
      resendAt: new Date(Date.now() + 30_000).toISOString(),
      at: Date.now(),
      triesLeft: 5,
      reference: `${FORM_PREFIX[body.kind] ?? "RQ"}-${++formSeq}`,
      sentAt: null,
      choice: body.choice ?? { trial: null, programme: null, branch: null, sport: null },
      ageBand: d.ageBand ?? null,
    };
    FORM_REQUESTS.set(handle, r);
    return step(true, { handle, view: viewOf(r) });
  }
  const r = FORM_REQUESTS.get(body.handle);
  if (!r) return step(false, { error: "not_found" });
  if (path === "/sites/forms/confirm") {
    if (r.status === "sent") return step(true, { handle: body.handle, view: viewOf(r) });
    if (body.code !== "123456") {
      r.triesLeft = Math.max(0, r.triesLeft - 1);
      return step(false, { error: "code_wrong", handle: body.handle, view: viewOf(r) });
    }
    r.status = "sent";
    r.sentAt = new Date().toISOString();
    return step(true, { handle: body.handle, view: viewOf(r) });
  }
  if (path === "/sites/forms/resend") {
    if (body.channel && body.channel !== r.channel && r.other === body.channel) {
      r.other = r.channel;
      r.channel = body.channel;
      r.to = body.channel === "email" ? r.email : r.phone;
    }
    r.resendAt = new Date(Date.now() + 30_000).toISOString();
    return step(true, { handle: body.handle, view: viewOf(r) });
  }
  if (path === "/sites/forms/view") return step(true, { handle: body.handle, view: viewOf(r) });
  return null;
}

// Publishable widget keys (`/sites/widget-access`): any well-formed key opens the frames on the
// local test page (scripts/embed-host.mjs); a test key also says so in the frame.
const SAMPLE_KEY = /^pk_(live|test)_[a-z]{2}\d_[A-Za-z0-9_-]{32}$/;
function sampleWidgetAccess(u) {
  const key = u.searchParams.get("key") ?? "";
  if (!SAMPLE_KEY.test(key)) return null;
  return {
    sites: ["http://localhost:3175", "http://127.0.0.1:3175"],
    test: key.startsWith("pk_test_"),
  };
}

/** A request body as JSON, or {} (the sample never needs more than a few kilobytes). */
async function jsonBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64_000) break;
  }
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

const academy = (slug, name, brandColor, defaultLocale, radius) => ({
  slug,
  name,
  logoUrl: null,
  brandColor,
  defaultLocale,
  country: "AE",
  theme: { primary: brandColor, favicon: null, radius },
});

const SITES = {
  elite: {
    academy: academy("elite", "Elite Sports Academy", "#1F7A3D", "en", "md"),
    doc: ELITE_DOC,
    data: ELITE_DATA,
  },
  dunes: {
    academy: academy("dunes", "Dunes Swim and Tennis", "#1D4E89", "ar", "lg"),
    doc: DUNES_DOC,
    data: DUNES_DATA,
  },
};

// Wave 3j: a third sample, the Night preset in English first (the demo world's Ace Tennis Club is
// served by the backend's seed; the stand-in has no copy of it, so this one carries its look): the
// Dunes pages and live data, so each section kind can be looked at on a dark ground too.
const ACE_DOC = {
  ...DUNES_DOC,
  defaultLocale: "en",
  locales: ["en", "de", "fr", "tr"],
  design: { preset: "night", mode: "dark" },
  seo: { title: t("Ace Tennis Club", "نادي إيس للتنس") },
};
SITES.ace = {
  academy: academy("ace", "Ace Tennis Club", "#C2410C", "en", "sm"),
  doc: ACE_DOC,
  data: DUNES_DATA,
};

const siteFor = (host) => SITES[(host ?? "").split(".")[0]] ?? null;

/** With DEV_SAMPLE_TEXT=on, a sample site's own texts in every language its document offers. */
const sampled = (s, value) =>
  SAMPLE_TEXT ? withSampleText(value, s.doc.locales, LOCALE_CODES) : value;

const UPSTREAM = process.env.DEV_API_UPSTREAM?.replace(/\/+$/, "") ?? "";
const LOCAL_APEX = "sites.academorix.test";

/** The local API's answer for this request with the host mapped, or null (none, a miss, down). */
async function upstream(u, req) {
  if (!UPSTREAM) return null;
  const host = u.searchParams.get("host") ?? "";
  const mapped = host.endsWith(".localhost")
    ? `${host.slice(0, -".localhost".length)}.${LOCAL_APEX}`
    : host;
  const q = new URLSearchParams(u.searchParams);
  q.set("host", mapped);
  const token = req.headers["x-preview-token"];
  try {
    const r = await fetch(`${UPSTREAM}${u.pathname}?${q}`, {
      headers: typeof token === "string" ? { "X-Preview-Token": token } : undefined,
    });
    if (!r.ok) return null;
    const body = await r.json();
    if (body && typeof body === "object" && typeof body.primaryHost === "string")
      body.primaryHost = host;
    return body;
  } catch {
    return null;
  }
}

const PHOTO_DIR = new URL("./fixtures/photos/", import.meta.url);
const WIDTHS = new Set(["192", "480", "750", "960", "1600"]);

/** `/sites/image` for the samples: a 302 to this server's copy, as the API answers. */
async function sampleImage(u, req, res) {
  const key = u.searchParams.get("key") ?? "";
  const ok =
    siteFor(u.searchParams.get("host")) &&
    Object.hasOwn(PHOTOS, key) &&
    WIDTHS.has(u.searchParams.get("w") ?? "");
  if (!ok) {
    res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ code: "not_found" }));
    return;
  }
  res.writeHead(302, {
    location: `http://${req.headers.host}/~photos/${key}.webp`,
    "cache-control": "private, max-age=60",
    "x-site-image-audience": "public",
  });
  res.end();
}

/** The "bucket": a sample picture's bytes (any other path is a 404). */
async function samplePhoto(u, res) {
  const key = /^\/~photos\/([a-z]{3}_[a-z0-9]+)\.webp$/.exec(u.pathname)?.[1];
  if (!key || !Object.hasOwn(PHOTOS, key)) {
    res.writeHead(404, { "cache-control": "no-store" });
    res.end();
    return;
  }
  const bytes = await readFile(new URL(`${key}.webp`, PHOTO_DIR));
  res.writeHead(200, { "content-type": "image/webp", "content-length": bytes.length });
  res.end(bytes);
}

/** A local API's picture redirect, passed through as is; null when it has none. */
async function upstreamImage(u) {
  if (!UPSTREAM) return null;
  const host = u.searchParams.get("host") ?? "";
  const q = new URLSearchParams(u.searchParams);
  if (host.endsWith(".localhost"))
    q.set("host", `${host.slice(0, -".localhost".length)}.${LOCAL_APEX}`);
  try {
    const r = await fetch(`${UPSTREAM}/sites/image?${q}`, { redirect: "manual" });
    return r.status === 302 ? r : null;
  } catch {
    return null;
  }
}

/** A download section's file (wave 3f): the API's 302 to the "bucket", and the bucket's PDF. */
const DOWNLOADS = { dl_wintercamp2026: "winter-camp-timetable.pdf" };
function samplePdf(title) {
  const text = `BT /F1 18 Tf 72 720 Td (${title}) Tj ET`;
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${text.length} >>\nstream\n${text}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  objs.forEach((o, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const n of at) out += `${String(n).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
function sampleDownload(u, req, res) {
  const key = /^\/sites\/download\/(dl_[A-Za-z0-9_-]+)$/.exec(u.pathname)?.[1];
  if (!key || !siteFor(u.searchParams.get("host")) || !Object.hasOwn(DOWNLOADS, key)) {
    res.writeHead(404, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ code: "not_found" }));
    return;
  }
  res.writeHead(302, {
    location: `http://${req.headers.host}/~files/${key}.pdf`,
    "cache-control": "private, max-age=60",
    "x-site-download-audience": "public",
    "x-site-download-name": encodeURIComponent(DOWNLOADS[key]),
  });
  res.end();
}

const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/~photos/")) return samplePhoto(u, res);
  if (u.pathname.startsWith("/sites/download/")) return sampleDownload(u, req, res);
  if (u.pathname.startsWith("/~files/")) {
    const key = /^\/~files\/(dl_[A-Za-z0-9_-]+)\.pdf$/.exec(u.pathname)?.[1];
    if (!key || !Object.hasOwn(DOWNLOADS, key)) {
      res.writeHead(404, { "cache-control": "no-store" });
      res.end();
      return;
    }
    const bytes = samplePdf("Winter camp timetable");
    res.writeHead(200, { "content-type": "application/pdf", "content-length": bytes.length });
    res.end(bytes);
    return;
  }
  if (u.pathname === "/sites/image") {
    const real = await upstreamImage(u);
    if (!real) return sampleImage(u, req, res);
    res.writeHead(302, {
      location: real.headers.get("location"),
      "cache-control": "private, max-age=60",
      "x-site-image-audience": real.headers.get("x-site-image-audience") ?? "",
    });
    res.end();
    return;
  }
  const real = await upstream(u, req);
  if (real || u.pathname === "/sites/preview") {
    // A local API that does not serve the word catalogue yet is given the sample's, so the page
    // still has its words (the real answer wins whenever it carries them).
    const slug = (u.searchParams.get("host") ?? "").split(".")[0];
    const wants = u.pathname === "/sites/resolve" || u.pathname === "/sites/data";
    const body = real && wants && !real.words ? { ...extras(slug), ...real } : real;
    res.writeHead(real ? 200 : 404, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(JSON.stringify(body ?? { code: "not_found" }));
    return;
  }
  const host = u.searchParams.get("host");
  const s = siteFor(host);
  let body = null;
  const slug = (host ?? "").split(".")[0];
  if (req.method === "POST" && u.pathname.startsWith("/sites/forms")) {
    const b = await jsonBody(req);
    body = siteFor(b.host) ? sampleFormStep(u.pathname, b) : null;
  } else if (req.method === "POST" && u.pathname === "/sites/widget-seen") {
    await jsonBody(req);
    body = { ok: true };
  } else if (slug === "horizon" && u.pathname === "/sites/resolve") {
    body = {
      ...HUB,
      primaryHost: host,
      publishedAt: null,
      moved: false,
      renderer: "v2",
      ...extras(slug),
    };
  } else if (s && u.pathname === "/sites/forms/config") {
    body = sampleFormsConfig(u);
  } else if (s && u.pathname === "/sites/widget-access") {
    body = sampleWidgetAccess(u);
  } else if (s === SITES.elite && u.pathname === "/sites/news") {
    body = sampleNewsList(u);
  } else if (s === SITES.elite && u.pathname === "/sites/news/post") {
    body = sampleNewsPost(u);
  } else if (s && u.pathname === "/sites/resolve") {
    body = {
      academy: s.academy,
      primaryHost: host,
      publishedAt: "2026-11-10T09:00:00.000Z",
      moved: false,
      site: sampled(s, s.doc),
      renderer: "v2",
      // The academy's Verified mark for every page's header and footer (the sample's own marks).
      ...(s.data?.marks?.academy?.verified ? { academyMark: s.data.marks.academy } : {}),
      ...extras(slug),
    };
  } else if (s && u.pathname === "/sites/data") {
    body = { ...sampled(s, s.data), ...extras(slug) };
  }
  res.writeHead(body ? 200 : 404, {
    "content-type": "application/json",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body ?? { code: "not_found" }));
});
// Only when run as the stand-in (a test imports `wordsFor` without opening a port).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  server.listen(PORT, "127.0.0.1", () => console.log(`sites dev API on http://127.0.0.1:${PORT}`));
