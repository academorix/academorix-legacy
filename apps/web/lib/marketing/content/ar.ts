/**
 * Arabic stubs: first-hand Arabic headings for the pages marketing localises first (home,
 * pricing, safety, AI) and for the navigation. Section bodies, cards and FAQs stay English
 * until the copywriters finish them, so every translated document is marked
 * `translationPending` and the site shows its "translation pending" notice.
 *
 * Two consumers, one source:
 * - `apps/studio/scripts/seed.ts` applies these to the English documents and writes
 *   `seed/landing-ar.ndjson` (AR documents + their translation metadata);
 * - the loader applies them locally while the dataset holds no Arabic document of a type, so
 *   `/ar` reads the same before and after that file is imported.
 *
 * Patches are keyed by page slug, then by section `_key`. A `titleMark` must be a substring of
 * the Arabic `title` (or omitted — the whole title then renders plain).
 */
import type { AnyDoc, NavigationDoc, Seo, SiteSettingsDoc } from "./schema";

export interface SectionPatch {
  eyebrow?: string;
  title?: string;
  titleMark?: string;
  lede?: string;
  body?: string;
}

export interface DocTranslation {
  title?: string;
  seo: Pick<Seo, "title" | "description">;
  sections: Record<string, SectionPatch>;
}

export const AR_PAGES: Record<string, DocTranslation> = {
  home: {
    title: "الرئيسية",
    seo: {
      title: "Academorix — نظام التشغيل للأكاديميات الرياضية",
      description:
        "الجداول والفرق والحضور والتقدّم والحماية والمدفوعات لكل رياضة. تطبيق واحد للمدرّبين والعائلات والرياضيين، ولوحة تحكم لمالكي الأكاديميات.",
    },
    sections: {
      hero: {
        eyebrow: "نظام التشغيل للأكاديميات الرياضية",
        title: "كل الرياضات. أكاديمية واحدة.",
        titleMark: "واحدة",
        body: "الجداول والفرق والحضور والتقدّم والاستلام الآمن والمدفوعات — لملاعب كرة القدم وأحواض السباحة، وصالات الفنون القتالية والملاعب، في كل الفروع.",
      },
      facts: { title: "Academorix في لمحة" },
      day: {
        eyebrow: "يوم في الأكاديمية",
        title: "من التسجيل حتى الإيصال، خيط واحد",
        titleMark: "خيط واحد",
        lede: "تابِع طفلاً واحداً خلال يوم واحد. كل خطوة تُسجَّل مرة واحدة وتظهر للأشخاص المعنيين — لا أحد يعيد إدخال شيء.",
      },
      sports: {
        eyebrow: "لكل رياضة بطاقتها",
        title: "بدّل الرياضة وشاهد البطاقة تتغيّر",
        lede: "بطاقة لاعب واحدة يقودها سجل الرياضات. كرة القدم لها بطاقة تقييم، والسباحة بطاقة مسار بأفضل الأزمنة، والكاراتيه بطاقة حزام — الهوية ثابتة، والرياضة تغيّر النقش والرمز والمصطلحات.",
      },
      "safety-highlight": {
        eyebrow: "سلامة الأطفال",
        title: "يعرف الأهل لحظة انتهاء التمرين",
        titleMark: "لحظة",
        lede: "يُخبر Academorix أولياء الأمور بمن استلم طفلهم ومتى. سلامة تعمل من تلقاء نفسها، دون أن تضيف مهمة واحدة على مدرّبيك.",
      },
      insight: {
        eyebrow: "شاهِد الأكاديمية",
        title: "اعرف أي الأيام تمتلئ ومن عليه مستحقات",
        lede: "الحضور حسب اليوم والأسبوع، والتحصيل مقابل المتأخرات — تحوّل لوحة التحكم سجلات الأسبوع إلى رسمين بيانيين يقرؤهما المالك في ثوانٍ.",
      },
      "ai-teaser": {
        eyebrow: "ذكاء Academorix",
        title: "مساعد لكل من في الأكاديمية",
        titleMark: "لكل من",
      },
      roi: {
        eyebrow: "قدّر الفرق",
        title: "كم يساوي أسبوع أهدأ؟",
        lede: "حرّك المؤشرات لتناسب أكاديميتك. الحساب وافتراضاته أمامك — لا شيء مخفي، ولا وعود.",
      },
      compare: {
        eyebrow: "لماذا الانتقال",
        title: "Academorix مقابل الأدوات المعتادة",
        lede: "تعمل معظم الأكاديميات على جداول البيانات ومجموعات الدردشة، أو على برامج صالات رياضية صُمّمت للاشتراكات لا للرياضيين.",
      },
      rtl: {
        eyebrow: "English والعربية",
        title: "من اليمين إلى اليسار، كما ينبغي",
        lede: "العربية ليست طبقة ترجمة مضافة. التخطيط والتنقّل والأرقام تنعكس بشكل صحيح، وكل نص مكتوب بالعربية أصلاً.",
      },
      app: {
        eyebrow: "تطبيق واحد لثلاثة أدوار",
        title: "الأكاديمية في جيوبهم",
        lede: "يتشارك المدرّبون والعائلات والرياضيون تطبيقاً واحداً. يفتح على ما يهمّ كلاً منهم، ومن كان مدرّباً ووليّ أمر معاً ينتقل بين الدورين بلمسة واحدة.",
      },
      faq: { eyebrow: "أسئلة", title: "قبل أن تحجز عرضاً توضيحياً" },
      cta: {
        title: "أحضِر أكاديميتك كاملة",
        body: "شاهد Academorix برياضاتك وفروعك وفرقك في عرض توضيحي مدته 30 دقيقة.",
      },
    },
  },

  safety: {
    title: "السلامة",
    seo: {
      title: "سلامة الأطفال: أكثر مكان آمن يتدرّب فيه طفلك",
      description:
        "استلام آمن برموز تُستخدم مرة واحدة، ومتابعة مباشرة للحصة، وموافقة إلزامية على الصور، ومدرّبون موثّقون، وحارس للنسب، وسجل وصول يقرؤه الأهل. سلامة يفرضها النظام، لا سياسة في ملف.",
    },
    sections: {
      hero: {
        eyebrow: "سلامة الأطفال",
        title: "أكثر مكان آمن يتدرّب فيه طفلك",
        titleMark: "أكثر مكان آمن",
        body: "من البوابة حتى باب السيارة، ترى كل خطوة. الاستلام يتطلب رمزاً، والصور تتطلب موافقة، وكل اطلاع على بيانات طفلك يُسجَّل في مكان تستطيع قراءته.",
      },
      "safe-pickup": {
        eyebrow: "استلام آمن",
        title: "لا يأخذهم إلى البيت إلا من سمّيتهم",
        titleMark: "من سمّيتهم",
        lede: "يحتفظ أولياء الأمور بقائمة المستلمين. في نهاية الحصة يمسح المدرّب رمزاً يُستخدم مرة واحدة، ويُوقَف أي شخص غير مدرج في القائمة قبل البوابة.",
      },
      "access-log": {
        eyebrow: "من اطّلع على بيانات طفلي",
        title: "كل اطلاع مسجّل، ويمكنك قراءة السجل",
        titleMark: "يمكنك قراءة",
        lede: "يرى أولياء الأمور كل مرة يفتح فيها الموظفون ملف طفلهم أو بطاقته الطبية أو صوره: من، وبأي دور، وماذا فتح، ومتى، والسبب الذي سجّله النظام.",
      },
      "photo-consent": {
        eyebrow: "مركز الموافقات",
        title: "بلا موافقة، لا وجه في صورة الفريق",
        titleMark: "بلا موافقة",
        lede: "الصور والفيديو ومشاركة المعلومات الطبية والتسويق مفاتيح منفصلة، لكلٍّ منها سجلّه. موافقة الصور مُلزِمة: الطفل الذي لا يملكها يُموَّه أو يُستبعد من وسائط الفريق تلقائياً.",
      },
      "verified-coaches": {
        eyebrow: "مدرّبون موثّقون",
        title: "انتهاء الفحوص يعني لا حصص",
        titleMark: "لا حصص",
        lede: "تُتابَع فحوص الخلفية ورخص التدريب وشهادات الإسعافات الأولية مع تواريخ انتهائها. يحمل المدرّب شارة التوثيق ما دامت الثلاث سارية، ولا يمكن تكليفه عند انتهاء إحداها.",
      },
      "ratio-guard": {
        eyebrow: "حارس النسب",
        title: "الحصص الناقصة الطاقم لا تبدأ",
        titleMark: "لا تبدأ",
        lede: "حدّد نسبة المدرّبين إلى الرياضيين لكل فئة عمرية. إذا انخفضت الحصة عنها، يُنبَّه المدرّب ويُبلَّغ المسؤول، ولا تبدأ الحصة حتى ينضم شخص آخر.",
      },
      "medical-card": {
        eyebrow: "البطاقة الطبية",
        title: "مرئية للمدرّب المناوب، أثناء الحصة فقط",
        titleMark: "أثناء الحصة فقط",
        lede: "الحساسية والحالات الصحية وجهات الاتصال في الطوارئ على بُعد لمسة من مدرّب الحصة، ومقفلة على الجميع غيره. كل فتح مسجّل.",
      },
      concern: {
        eyebrow: "الحماية بالتصميم",
        title: "زر واحد حين يبدو أن شيئاً ليس على ما يرام",
        titleMark: "ليس على ما يرام",
        lede: "يستطيع الموظفون وأولياء الأمور والرياضيون الأكبر سناً الإبلاغ عن مخاوفهم بلمستين. يصل البلاغ مباشرة إلى مسؤول الحماية المعيّن، ولا يمر أبداً عبر الشخص الذي قد يكون موضوعه.",
      },
      messaging: {
        eyebrow: "المراسلة",
        title: "لا رسائل خاصة بين المدرّبين والأطفال",
        titleMark: "لا رسائل خاصة",
        lede: "لا يستطيع المدرّب فتح محادثة فردية مع قاصر. وليّ الأمر مُضاف دائماً، والرسائل محفوظة، ولا يستطيع الموظفون حذفها.",
      },
      emergency: {
        eyebrow: "بث الطوارئ",
        title: "الجميع على علم، ولا أحد مفقود",
        titleMark: "ولا أحد مفقود",
        lede: "برق أو حرّ شديد أو إغلاق للمكان: رسالة واحدة تصل إلى كل عائلة في الحصة. على كل عائلة أن تؤكّد الاستلام، ويتابع المدرّب اكتمال قائمة التفقّد.",
      },
      autonomy: {
        eyebrow: "استقلالية متدرّجة",
        title: "استقلالية أكبر كلما كبروا",
        titleMark: "كلما كبروا",
        lede: "ما يستطيع الرياضي فعله في التطبيق يتبع عمره. يبقى أولياء الأمور أصحاب القرار حيث يهمّ، ويحصل المراهقون على مساحة لامتلاك تدريبهم.",
      },
      "data-protection": {
        eyebrow: "حماية البيانات",
        title: "بيانات أقل، أقرب إليك، ولا تُباع أبداً",
        titleMark: "ولا تُباع أبداً",
        lede: "يحتوي سجل الطفل على ما تحتاجه الأكاديمية لإدارة حصة آمنة، ولا شيء غير ذلك. يبقى داخل المنطقة، ولا يغذّي التحليلات أبداً، ويمكن للعائلات أخذه أو محوه.",
      },
      faq: { eyebrow: "أسئلة", title: "أسئلة السلامة التي تطرحها العائلات" },
      cta: {
        title: "شاهِد ميزات السلامة مباشرة",
        body: "سنعرض لك رموز الاستلام والموافقات وسجل الوصول مع مراعاة حصصك أنت.",
      },
    },
  },

  ai: {
    title: "الذكاء الاصطناعي",
    seo: {
      title: "ذكاء Academorix: ذكاء اصطناعي للأكاديميات الرياضية (قريباً)",
      description:
        "قريباً: رؤى قابلة للتفسير ومساعدون للمدرّبين ومالكي الأكاديميات والرياضيين وأولياء الأمور، مبنية على البيانات التي تسجّلها أكاديميتك أصلاً. القرار للبشر. انضم إلى قائمة الانتظار.",
    },
    sections: {
      "ai-hero": {
        eyebrow: "ذكاء Academorix",
        title: "رؤى تدريبية، مع التفسير",
        titleMark: "مع التفسير",
        body: "يحوّل ذكاء Academorix ما تسجّله أكاديميتك أصلاً (الحضور والتقييمات والأزمنة والملاحظات) إلى رؤى يستطيع المدرّب التحقق منها، ومسوّدات يعتمدها إنسان، وملخّصات تقرؤها العائلات فعلاً. لم يُطلق بعد؛ نبنيه بشكل مفتوح، ويمكنك المساهمة في تشكيله.",
      },
      "ai-engine": {
        eyebrow: "المحرّك",
        title: "من سجلات تحتفظ بها إلى رؤى يمكنك التحقق منها",
        titleMark: "يمكنك التحقق منها",
        lede: "لا يدخل إلا ما تسجّله الأكاديمية أصلاً. وما يخرج اقتراح مرفق بأسبابه، وليس قراراً أبداً.",
      },
      "ai-coach": { eyebrow: "المساعد 1 من 4", title: "ادخل ومعك خطة", titleMark: "خطة" },
      "ai-owner": { eyebrow: "المساعد 2 من 4", title: "اسأل أكاديميتك سؤالاً", titleMark: "سؤالاً" },
      "ai-athlete": {
        eyebrow: "المساعد 3 من 4",
        title: "اعرف ما تعمل عليه بعد ذلك",
        titleMark: "بعد ذلك",
      },
      "ai-parent": {
        eyebrow: "المساعد 4 من 4",
        title: "ملخّص أسبوعي واحد لكل طفل",
        titleMark: "لكل طفل",
      },
      "ai-video": {
        eyebrow: "لاحقاً",
        title: "تحليل الفيديو، والموافقة أولاً",
        titleMark: "والموافقة أولاً",
      },
      "ai-principles": {
        eyebrow: "المبادئ",
        title: "القواعد التي بُني عليها",
        titleMark: "بُني عليها",
        lede: "تسري هذه القواعد قبل إطلاق أي ميزة، ولا تتغيّر بتغيّر خطتك.",
      },
      "ai-waitlist": {
        eyebrow: "قائمة الانتظار",
        title: "ساعدنا في بنائه",
        body: "انضم إلى قائمة الانتظار وأخبرنا بأي مساعد ستستخدمه أولاً. يحصل الأعضاء الأوائل على معاينات، ورأي فيما نبنيه لاحقاً.",
      },
      "ai-faq": {
        eyebrow: "أسئلة",
        title: "ذكاء Academorix: أسئلة وأجوبة",
        titleMark: "وأجوبة",
      },
    },
  },

  pricing: {
    title: "الأسعار",
    seo: {
      title: "الأسعار",
      description:
        "خطط للأكاديميات الرياضية بكل الأحجام، بالدرهم أو الريال أو الدولار. تطبيق المدرّبين والعائلات والرياضيين مشمول في كل خطة.",
    },
    sections: {
      plans: {
        eyebrow: "الأسعار",
        title: "ادفع مقابل الأكاديمية التي تديرها",
        titleMark: "التي تديرها",
        lede: "ثلاث خطط بحسب الفروع والرياضيين. كل خطة تشمل التطبيق للمدرّبين والعائلات والرياضيين.",
      },
      estimator: {
        eyebrow: "حاسبة السعر",
        title: "قدّر سعرك الشهري",
        titleMark: "سعرك الشهري",
        lede: "حرّك المؤشرات لتناسب حجمك. نختار الخطة الأقل تكلفة التي تناسبك ونضيف فروعاً إضافية حيث تحتاجها.",
      },
      compare: {
        eyebrow: "قارِن الخطط",
        title: "كل ما تتضمّنه كل خطة",
        titleMark: "كل خطة",
        lede: "مجمّعة حسب الوحدة. الحدود لكل حساب أكاديمية.",
      },
      "add-ons": {
        eyebrow: "الإضافات",
        title: "أضِف ما تحتاجه",
        titleMark: "ما تحتاجه",
        lede: "بسعر شهري، على أي خطة.",
      },
      enterprise: {
        eyebrow: "المدارس والمؤسسات",
        title: "تدير مدارس أو اتحادات أو عدة علامات تجارية؟",
        titleMark: "عدة علامات تجارية",
        body: "نسعّر عمليات الإطلاق الأكبر معك: المناطق والأقسام وتسجيل الدخول الموحّد ومدير نجاح مخصّص.",
      },
      faq: { eyebrow: "أسئلة", title: "أسئلة الأسعار" },
      cta: {
        title: "احصل على سعر لأكاديميتك",
        body: "سنحدّد حجم الخطة وفق فروعك ورياضييك، ونعرض لك التطبيق برياضاتك أنت.",
      },
    },
  },
};

/** Arabic navigation labels. Items are matched by their English title. */
export const AR_NAVIGATION = {
  menus: {
    product: "المنتج",
    solutions: "الحلول",
    sports: "الرياضات",
    ai: "الذكاء الاصطناعي",
    pricing: "الأسعار",
    resources: "الموارد",
    company: "الشركة",
  } as Record<string, string>,
  /** `<menu key>.<group key>` → group title. */
  groups: {
    "product.modules": "الوحدات",
    "solutions.roles": "حسب الدور",
    "solutions.organisations": "حسب المؤسسة",
    "sports.sports": "لكل رياضة بطاقتها",
    "ai.assistants": "أربعة مساعدين",
    "resources.learn": "تعلّم",
    "resources.help": "احصل على مساعدة",
  } as Record<string, string>,
  items: {
    "Platform overview": "نظرة عامة على المنصة",
    "Scheduling & attendance": "الجدولة والحضور",
    "Player development": "تطوير اللاعبين",
    "Payments & wallet": "المدفوعات والمحفظة",
    Communication: "التواصل",
    Safeguarding: "الحماية",
    Reports: "التقارير",
    "Mobile apps": "تطبيقات الجوال",
    Console: "لوحة التحكم",
    "Academy owners": "مالكو الأكاديميات",
    Coaches: "المدرّبون",
    Parents: "أولياء الأمور",
    Athletes: "الرياضيون",
    "Sports academies": "الأكاديميات الرياضية",
    Clubs: "الأندية",
    Schools: "المدارس",
    "Swim schools": "مدارس السباحة",
    "Multi-sport centres": "المراكز متعددة الرياضات",
    "Gyms & activity centres": "الصالات ومراكز الأنشطة",
    Football: "كرة القدم",
    Swimming: "السباحة",
    Tennis: "التنس",
    Basketball: "كرة السلة",
    "Martial arts": "الفنون القتالية",
    Gymnastics: "الجمباز",
    Athletics: "ألعاب القوى",
    "Coach assistant": "مساعد المدرّب",
    "Academy assistant": "مساعد الأكاديمية",
    "Athlete assistant": "مساعد الرياضي",
    "Parent summary": "ملخّص وليّ الأمر",
    Blog: "المدوّنة",
    "Guides & playbooks": "الأدلة وكتيّبات العمل",
    Templates: "القوالب",
    "Case studies": "دراسات الحالة",
    Webinars: "الندوات عبر الإنترنت",
    Changelog: "سجل التغييرات",
    "Help center": "مركز المساعدة",
    "Contact support": "تواصل مع الدعم",
    "System status": "حالة النظام",
    About: "من نحن",
    Careers: "الوظائف",
    Contact: "تواصل معنا",
    Legal: "الشؤون القانونية",
    AI: "الذكاء الاصطناعي",
    Pricing: "الأسعار",
    "Trust center": "مركز الثقة",
    Privacy: "الخصوصية",
    Terms: "الشروط",
    Cookies: "ملفات تعريف الارتباط",
  } as Record<string, string>,
  footerHeadings: {
    Product: "المنتج",
    Solutions: "الحلول",
    Sports: "الرياضات",
    Resources: "الموارد",
    Company: "الشركة",
  } as Record<string, string>,
  links: {
    "Book a demo": "احجز عرضاً توضيحياً",
    "Talk to sales": "تحدّث إلى المبيعات",
    "See pricing": "اطّلع على الأسعار",
    "Sign in": "تسجيل الدخول",
  } as Record<string, string>,
};

export const AR_SITE_SETTINGS: Pick<SiteSettingsDoc, "description"> = {
  description:
    "الجداول والفرق والحضور والتقدّم والمدفوعات لكل رياضة — منصة واحدة لمالكي الأكاديميات والمدرّبين والعائلات والرياضيين.",
};

/** The English document with its Arabic headings applied; always marked pending. */
export function translateDoc<D extends AnyDoc>(doc: D, t: DocTranslation): D {
  return {
    ...doc,
    title: t.title ?? doc.title,
    translationPending: true,
    seo: { ...doc.seo, ...t.seo },
    sections: doc.sections.map((s) => {
      const patch = t.sections[s._key];
      if (!patch) return s;
      const next: Record<string, unknown> = { ...s };
      for (const [k, v] of Object.entries(patch)) {
        // Only patch fields the section actually has as text (a `body` may be structured).
        if (k === "titleMark" || typeof next[k] === "string" || next[k] === undefined) next[k] = v;
      }
      if (patch.title !== undefined && patch.titleMark === undefined) delete next.titleMark;
      return next as unknown as typeof s;
    }),
  };
}

/** The English navigation with Arabic labels; untranslated labels stay English. */
export function translateNavigation(nav: NavigationDoc): NavigationDoc {
  const t = AR_NAVIGATION;
  const item = <I extends { title: string }>(i: I): I => ({
    ...i,
    title: t.items[i.title] ?? i.title,
  });
  const link = <L extends { label: string }>(l: L): L => ({
    ...l,
    label: t.links[l.label] ?? l.label,
  });
  return {
    ...nav,
    menus: nav.menus.map((m) => ({
      ...m,
      title: t.menus[m.key] ?? m.title,
      groups: m.groups?.map((g) => ({
        ...g,
        title: t.groups[`${m.key}.${g.key}`] ?? g.title,
        items: g.items.map(item),
      })),
    })),
    footerLinks: nav.footerLinks.map(link),
    footer: nav.footer.map((col) => ({
      heading: t.footerHeadings[col.heading] ?? col.heading,
      items: col.items.map(item),
    })),
    ctas: { demo: link(nav.ctas.demo), signIn: link(nav.ctas.signIn) },
  };
}
