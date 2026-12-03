import {
  SITE_LOCALES,
  type SitePolicyContent,
  type SitePolicyRecordKind,
  type SiteWordLocale,
} from "@academorix/domain";

import POLICY_LANGUAGES from "../../../database/seeders/site-policy-templates.json";

/*
 * Version 1 of the platform's policy templates (sites revamp wave 3g; board SitePolicies): the text
 * an academy starts each policy from. `{academy}` is the academy's name, filled in when the page is
 * served. A template is a starting point the academy must read, change and publish; nothing here is
 * shown to a visitor until it does. Operators publish later versions in Ops; this is only what fills
 * an empty catalogue. Arabic and Russian are drafts for a native read.
 */
export const POLICY_TEMPLATE_SEED: Record<SitePolicyRecordKind, SitePolicyContent> = {
  privacy: {
    title: { en: "Privacy policy", ar: "سياسة الخصوصية", ru: "Политика конфиденциальности" },
    sections: [
      {
        id: "collect",
        heading: {
          en: "What we collect",
          ar: "ما الذي نجمعه",
          ru: "Какие данные мы собираем",
        },
        paragraphs: {
          en: [
            "When you ask for a trial, register or write to {academy}, we keep the details you type: your name, how to reach you, your child's first name and age, and your message.",
            "This website does not use advertising cookies and does not follow you from site to site.",
          ],
          ar: [
            "عندما تطلب حصة تجريبية أو تسجّل أو تراسل {academy}، نحتفظ بالبيانات التي تكتبها: اسمك ووسيلة التواصل معك والاسم الأول لطفلك وعمره ورسالتك.",
            "لا يستخدم هذا الموقع ملفات تعريف ارتباط إعلانية ولا يتتبعك بين المواقع.",
          ],
          ru: [
            "Когда вы записываетесь на пробное занятие, регистрируетесь или пишете в {academy}, мы сохраняем указанные вами данные: имя, способ связи, имя и возраст ребёнка и ваше сообщение.",
            "Этот сайт не использует рекламные файлы cookie и не следит за вами на других сайтах.",
          ],
        },
      },
      {
        id: "use",
        heading: {
          en: "Why we use it",
          ar: "لماذا نستخدمها",
          ru: "Зачем мы их используем",
        },
        paragraphs: {
          en: [
            "{academy} uses your details to answer you, confirm a place and run your child's sessions. We do not sell them and we do not use them for advertising.",
          ],
          ar: [
            "تستخدم {academy} بياناتك للرد عليك وتأكيد المكان وتنظيم حصص طفلك. لا نبيعها ولا نستخدمها للإعلانات.",
          ],
          ru: [
            "{academy} использует ваши данные, чтобы ответить вам, подтвердить место и проводить занятия вашего ребёнка. Мы не продаём их и не используем для рекламы.",
          ],
        },
      },
      {
        id: "keep",
        heading: {
          en: "How long we keep it",
          ar: "كم نحتفظ بها",
          ru: "Как долго мы храним данные",
        },
        paragraphs: {
          en: [
            "Trial and contact requests: 12 months, unless your child joins. Requests not confirmed within 24 hours are deleted.",
            "Once your child joins, their details are kept for as long as they are a member and for the time the law asks.",
          ],
          ar: [
            "طلبات الحصص التجريبية والتواصل: 12 شهرًا ما لم ينضم طفلك. الطلبات التي لا تُؤكَّد خلال 24 ساعة تُحذف.",
            "عندما ينضم طفلك، نحتفظ ببياناته طوال عضويته وللمدة التي يطلبها القانون.",
          ],
          ru: [
            "Заявки на пробное занятие и обращения: 12 месяцев, если ребёнок не присоединится. Заявки, не подтверждённые в течение 24 часов, удаляются.",
            "Когда ребёнок присоединяется, его данные хранятся, пока он состоит в академии, и в течение срока, который требует закон.",
          ],
        },
      },
      {
        id: "access",
        heading: {
          en: "Who else sees it",
          ar: "من يطّلع عليها أيضًا",
          ru: "Кто ещё видит данные",
        },
        paragraphs: {
          en: [
            "Only {academy} staff who need them see your details. Academorix, the service that runs this website, stores them in the United Arab Emirates. Every look by Academorix staff is logged.",
          ],
          ar: [
            "لا يطّلع على بياناتك إلا موظفو {academy} الذين يحتاجون إليها. تخزّنها أكاديموريكس، الخدمة التي تشغّل هذا الموقع، في الإمارات العربية المتحدة. يُسجَّل كل اطلاع من موظفي أكاديموريكس.",
          ],
          ru: [
            "Ваши данные видят только сотрудники {academy}, которым они нужны. Academorix, сервис, на котором работает этот сайт, хранит их в Объединённых Арабских Эмиратах. Каждый просмотр сотрудниками Academorix записывается.",
          ],
        },
      },
      {
        id: "rights",
        heading: {
          en: "Your choices",
          ar: "خياراتك",
          ru: "Ваши права",
        },
        paragraphs: {
          en: [
            "You can ask {academy} to show you, correct or delete your details at any time. Write to the address on the Contact page and we answer within one month.",
          ],
          ar: [
            "يمكنك أن تطلب من {academy} في أي وقت أن تريك بياناتك أو تصحّحها أو تحذفها. راسلنا على العنوان الموجود في صفحة التواصل وسنرد خلال شهر.",
          ],
          ru: [
            "Вы можете в любое время попросить {academy} показать, исправить или удалить ваши данные. Напишите по адресу на странице «Контакты», и мы ответим в течение месяца.",
          ],
        },
      },
    ],
  },
  refunds: {
    title: {
      en: "Refund and cancellation policy",
      ar: "سياسة الاسترداد والإلغاء",
      ru: "Политика отмены и возврата",
    },
    sections: [
      {
        id: "cancel",
        heading: {
          en: "If you cancel a session",
          ar: "إذا ألغيت حصة",
          ru: "Если вы отменяете занятие",
        },
        paragraphs: {
          en: [
            "Tell {academy} at least 24 hours before a session starts and we will move it or give you a credit. A session cancelled later is charged.",
          ],
          ar: [
            "أخبر {academy} قبل بدء الحصة بـ 24 ساعة على الأقل وسننقلها أو نمنحك رصيدًا. الحصة التي تُلغى بعد ذلك تُحتسب.",
          ],
          ru: [
            "Сообщите {academy} не позднее чем за 24 часа до начала занятия, и мы перенесём его или начислим кредит. Занятие, отменённое позже, оплачивается.",
          ],
        },
      },
      {
        id: "ours",
        heading: {
          en: "If we cancel",
          ar: "إذا ألغينا نحن",
          ru: "Если отменяем мы",
        },
        paragraphs: {
          en: ["We move the session or give you a credit. You can ask for a refund instead."],
          ar: ["ننقل الحصة أو نمنحك رصيدًا. ويمكنك أن تطلب استرداد المبلغ بدلًا من ذلك."],
          ru: [
            "Мы переносим занятие или начисляем кредит. Вместо этого вы можете попросить возврат.",
          ],
        },
      },
      {
        id: "refunds",
        heading: {
          en: "Refunds",
          ar: "الاسترداد",
          ru: "Возвраты",
        },
        paragraphs: {
          en: [
            "Refunds go back to the card you paid with.",
            "They take 5 to 10 working days.",
            "Credits do not expire during the season.",
          ],
          ar: [
            "يُعاد المبلغ إلى البطاقة التي دفعت بها.",
            "يستغرق ذلك من 5 إلى 10 أيام عمل.",
            "لا ينتهي الرصيد خلال الموسم.",
          ],
          ru: [
            "Возврат поступает на карту, которой вы платили.",
            "Он занимает от 5 до 10 рабочих дней.",
            "Кредиты не сгорают в течение сезона.",
          ],
        },
      },
    ],
  },
  terms: {
    title: {
      en: "Terms and conditions",
      ar: "الشروط والأحكام",
      ru: "Условия и положения",
    },
    sections: [
      {
        id: "about",
        heading: {
          en: "Who these terms are between",
          ar: "بين من هذه الشروط",
          ru: "Между кем действуют условия",
        },
        paragraphs: {
          en: [
            "These terms are between you, as a parent, guardian or adult member, and {academy}. They apply to every session, camp and event we run.",
          ],
          ar: [
            "هذه الشروط بينك، بصفتك ولي أمر أو عضوًا بالغًا، وبين {academy}. وهي تسري على كل حصة ومخيم وفعالية ننظّمها.",
          ],
          ru: [
            "Эти условия действуют между вами, как родителем, опекуном или взрослым участником, и {academy}. Они относятся к каждому занятию, лагерю и мероприятию, которые мы проводим.",
          ],
        },
      },
      {
        id: "places",
        heading: {
          en: "Places and payment",
          ar: "الأماكن والدفع",
          ru: "Места и оплата",
        },
        paragraphs: {
          en: [
            "A place is yours once {academy} confirms it. Fees are set out on the fees page and in your invoice, and are due as the invoice says.",
          ],
          ar: [
            "يصبح المكان لك بعد أن تؤكده {academy}. الرسوم موضحة في صفحة الرسوم وفي فاتورتك، وتُستحق كما تذكر الفاتورة.",
          ],
          ru: [
            "Место закрепляется за вами, когда {academy} его подтвердит. Стоимость указана на странице цен и в счёте и оплачивается в сроки, указанные в счёте.",
          ],
        },
      },
      {
        id: "conduct",
        heading: {
          en: "Behaviour and safety",
          ar: "السلوك والسلامة",
          ru: "Поведение и безопасность",
        },
        paragraphs: {
          en: [
            "Children and adults treat each other with respect. Coaches may stop a session or ask someone to leave if safety or respect is at risk.",
            "Please tell us about any health condition a coach should know before the first session.",
          ],
          ar: [
            "يحترم الأطفال والكبار بعضهم بعضًا. يجوز للمدربين إيقاف الحصة أو طلب مغادرة شخص ما إذا تعرّضت السلامة أو الاحترام للخطر.",
            "يُرجى إبلاغنا بأي حالة صحية ينبغي أن يعرفها المدرب قبل الحصة الأولى.",
          ],
          ru: [
            "Дети и взрослые относятся друг к другу с уважением. Тренеры могут остановить занятие или попросить человека уйти, если под угрозой безопасность или уважение.",
            "Пожалуйста, сообщите нам о любых особенностях здоровья, о которых тренеру нужно знать до первого занятия.",
          ],
        },
      },
      {
        id: "changes",
        heading: {
          en: "Changes",
          ar: "التغييرات",
          ru: "Изменения",
        },
        paragraphs: {
          en: [
            "{academy} may change a time, a place or a coach and will tell you as soon as it can. We may update these terms; the version on this page is the one that applies.",
          ],
          ar: [
            "قد تغيّر {academy} موعدًا أو مكانًا أو مدربًا وستخبرك بذلك في أقرب وقت. وقد نحدّث هذه الشروط، والنسخة الموجودة في هذه الصفحة هي المعمول بها.",
          ],
          ru: [
            "{academy} может изменить время, место или тренера и сообщит вам об этом как можно скорее. Мы можем обновлять эти условия; действует версия, опубликованная на этой странице.",
          ],
        },
      },
    ],
  },
};

// --- the twelve other languages (seed/site-policy-templates.json) ---------------------------------------------

interface LanguageFile {
  title?: Record<string, unknown>;
  sections?: Record<
    string,
    { heading?: Record<string, unknown>; paragraphs?: Record<string, unknown> }
  >;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * A template with the seed file's languages it lacks added (pure; exported for tests). Only a
 * language with no words in a place is filled: what `content` already says is never replaced. A
 * section the file names but the template does not have is ignored (the file adds languages, never
 * structure). `changed` is false when nothing was added.
 */
export function withPolicyLanguages(
  content: SitePolicyContent,
  extra: LanguageFile | undefined,
): { content: SitePolicyContent; changed: boolean } {
  const added = addPolicyLanguages(content, extra);
  const retired = withoutRetiredPolicyLines(added.content);
  return { content: retired.content, changed: added.changed || retired.changed };
}

/** The language part of `withPolicyLanguages` alone (version 1 of a template is built from this). */
function addPolicyLanguages(
  content: SitePolicyContent,
  extra: LanguageFile | undefined,
): { content: SitePolicyContent; changed: boolean } {
  let changed = false;
  const fill = (
    have: Partial<Record<SiteWordLocale, string>>,
    want: Record<string, unknown> | undefined,
  ) => {
    const out = { ...have };
    for (const l of SITE_LOCALES)
      if (!out[l]?.trim() && text(want?.[l])) {
        out[l] = text(want?.[l]);
        changed = true;
      }
    return out;
  };
  const out: SitePolicyContent = {
    title: fill(content.title, extra?.title),
    sections: content.sections.map((s) => {
      const x = extra?.sections?.[s.id];
      const paragraphs = { ...s.paragraphs };
      for (const l of SITE_LOCALES) {
        const want = x?.paragraphs?.[l];
        if (
          !(paragraphs[l] ?? []).some((p) => p.trim()) &&
          Array.isArray(want) &&
          want.some((p) => text(p))
        ) {
          paragraphs[l] = want.map(text).filter(Boolean);
          changed = true;
        }
      }
      return { ...s, heading: fill(s.heading, x?.heading), paragraphs };
    }),
  };
  return { content: out, changed };
}

/*
 * Lines the starting templates must no longer promise (SI29). Version 1 of the refunds template said
 * refunds go back to the card, take 5 to 10 working days and that credits never expire; the product has
 * expiring credit and desk payments, so an academy that publishes the template unread would promise what
 * it cannot keep. The lines are taken out in a NEW template version (the top-up in `ensureTemplates`
 * publishes it as the next version when the newest one still holds them); an older version is never
 * edited. An academy writes its own promise if it wants one. A later version an operator already wrote
 * without these exact lines is left as it is.
 */
export const RETIRED_POLICY_LINES: Record<SiteWordLocale | string, string[]> = {
  en: [
    "Refunds go back to the card you paid with.",
    "They take 5 to 10 working days.",
    "Credits do not expire during the season.",
  ],
  ar: [
    "يُعاد المبلغ إلى البطاقة التي دفعت بها.",
    "يستغرق ذلك من 5 إلى 10 أيام عمل.",
    "لا ينتهي الرصيد خلال الموسم.",
  ],
  ru: [
    "Возврат поступает на карту, которой вы платили.",
    "Он занимает от 5 до 10 рабочих дней.",
    "Кредиты не сгорают в течение сезона.",
  ],
};

/** What a section says when its only lines were retired: no promise, just who decides. */
const NEUTRAL_REFUND_LINE: Record<string, string> = {
  en: "{academy} will tell you how a refund is made when you ask for one.",
  ar: "ستخبرك {academy} بكيفية استرداد المبلغ عندما تطلب ذلك.",
  ru: "{academy} сообщит вам, как будет сделан возврат, когда вы его попросите.",
};

/**
 * The template without the retired lines (pure; exported for tests). A section left with no line in a
 * language gets the neutral sentence instead of going empty. `changed` is false when none was found.
 */
export function withoutRetiredPolicyLines(content: SitePolicyContent): {
  content: SitePolicyContent;
  changed: boolean;
} {
  let changed = false;
  const sections = content.sections.map((s) => {
    const paragraphs: Partial<Record<SiteWordLocale, string[]>> = { ...s.paragraphs };
    for (const l of SITE_LOCALES) {
      const retired = RETIRED_POLICY_LINES[l];
      const list = paragraphs[l];
      if (!retired || !list) continue;
      const kept = list.filter((p) => !retired.includes(p.trim()));
      if (kept.length === list.length) continue;
      changed = true;
      paragraphs[l] = kept.length ? kept : NEUTRAL_REFUND_LINE[l] ? [NEUTRAL_REFUND_LINE[l]!] : [];
    }
    return { ...s, paragraphs };
  });
  return { content: { ...content, sections }, changed };
}

/** The seed file's languages for one kind of policy. */
export const policyLanguagesFor = (kind: SitePolicyRecordKind): LanguageFile | undefined =>
  (POLICY_LANGUAGES as unknown as Record<string, LanguageFile | undefined>)[kind];

/**
 * Version 1 of a template: the code's three languages plus the file's others. It is the first version
 * as it was (retired lines included); `withPolicyLanguages` publishes the clean one as the next version.
 */
export const policySeedContent = (kind: SitePolicyRecordKind): SitePolicyContent =>
  addPolicyLanguages(POLICY_TEMPLATE_SEED[kind], policyLanguagesFor(kind)).content;
