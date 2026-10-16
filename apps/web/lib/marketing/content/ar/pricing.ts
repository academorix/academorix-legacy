/**
 * Arabic (pricing): English text → Arabic draft. Generated from the translation worksheet; edit
 * freely — the seed (`pnpm --filter @academorix/studio seed`) checks every entry is used and
 * every English string has one. See `./index.ts` for the voice and the rules.
 *
 * Owner decision 2026-10-03: four plans and a 15-day free trial (no Free plan). Short labels
 * shared with the site copy ("Branches", "Unlimited"…) live in `./site.ts`; the trial buttons
 * ("Start free trial", "Start 15-day free trial") live in `./landing.ts`.
 */
export const STRINGS: Record<string, string> = {
  "Four plans for sports academies, Starter to Enterprise, in AED, SAR or USD, and a 15-day free trial. Coach, family and athlete apps in every plan.":
    "أربع خطط للأكاديميات الرياضية، من البداية إلى المؤسسات، بالدرهم أو الريال أو الدولار، مع تجربة مجانية لمدة 15 يومًا. تطبيقات المدرّب والعائلة والرياضي في كل خطة.",
  "Pay for the academy you run": "ادفع مقابل الأكاديمية التي تديرها",
  "Start with a 15-day free trial of every Pro feature, then pick the plan that fits your athletes, branches and staff. Every plan includes the coach, family and athlete apps, and guardian safety.":
    "ابدأ بتجربة مجانية لمدة 15 يومًا بكل مزايا الخطة الاحترافية، ثم اختر الخطة التي تناسب رياضييك وفروعك وموظفيك. كل خطة تشمل تطبيقات المدرّب والعائلة والرياضي، وحماية أولياء الأمور.",
  "Prices in UAE dirhams.": "الأسعار بالدرهم الإماراتي.",
  SAR: "SAR",
  "Prices in Saudi riyals.": "الأسعار بالريال السعودي.",
  USD: "USD",
  "Other regions": "مناطق أخرى",
  "Prices in US dollars.": "الأسعار بالدولار الأمريكي.",

  // Plans
  "Schedule & attendance": "الجدول والحضور",
  "Family, coach & athlete apps": "تطبيقات العائلة والمدرّب والرياضي",
  "Guardian safety & safe pickup": "حماية أولياء الأمور والاستلام الآمن",
  "Online payments & invoices": "المدفوعات الإلكترونية والفواتير",
  "Player cards and notifications": "بطاقات اللاعبين والإشعارات",
  Starter: "البداية",
  "Small academies getting off spreadsheets.": "أكاديميات صغيرة تودّع جداول البيانات.",
  "50 athletes · 1 branch · 3 staff logins": "50 رياضياً · فرع واحد · 3 حسابات دخول للموظفين",
  "Memberships & payment plans": "العضويات وخطط الدفع",
  "Coach Studio (tactics)": "استوديو المدرّب (التكتيك)",
  "Your crest & colours in the apps": "شعارك وألوانك في التطبيقات",
  "Email support": "دعم عبر البريد الإلكتروني",
  Pro: "الاحترافية",
  "Growing academies with more squads and programmes.": "أكاديميات نامية بفرق وبرامج أكثر.",
  "200 athletes · 2 branches · 10 staff logins": "200 رياضي · فرعان · 10 حسابات دخول للموظفين",
  "Everything in Starter": "كل ما في خطة البداية",
  "Trials, leads & waitlist": "التجارب والعملاء المحتملون وقائمة الانتظار",
  "Private sessions": "الحصص الخاصة",
  "AI assistants (coming soon)": "المساعدون الأذكياء (قريباً)",
  "Full reports": "تقارير كاملة",
  "Footbar & wearables add-on": "Footbar والأجهزة القابلة للارتداء كإضافة",
  "Email & chat support": "دعم عبر البريد الإلكتروني والمحادثة",
  "Most popular": "الأكثر شيوعاً",
  Business: "الأعمال",
  "Multi-branch academies.": "أكاديميات متعددة الفروع.",
  "750 athletes · 5 branches · unlimited staff logins":
    "750 رياضياً · 5 فروع · حسابات دخول للموظفين بلا حدود",
  "Everything in Pro": "كل ما في الخطة الاحترافية",
  "Multi-branch & regions": "تعدد الفروع والمناطق",
  "Finance, expenses & payroll": "المالية والمصروفات والرواتب",
  "Safeguarding case management & full access log": "إدارة حالات الحماية وسجل الوصول الكامل",
  "API & integrations": "واجهة البرمجة والتكاملات",
  "Custom domain for sign-up": "نطاق مخصّص لصفحة التسجيل",
  "Reports with export": "تقارير مع التصدير",
  "Priority support": "دعم ذو أولوية",
  Enterprise: "المؤسسات",
  "Groups, federations and schools.": "المجموعات والاتحادات والمدارس.",
  "Unlimited athletes, branches and staff logins": "رياضيون وفروع وحسابات دخول للموظفين بلا حدود",
  "Everything in Business": "كل ما في خطة الأعمال",
  "SSO & choice of data location": "تسجيل الدخول الموحّد واختيار موقع البيانات",
  "SLA & dedicated manager": "اتفاقية مستوى الخدمة ومدير مخصّص",
  "Footbar & wearables included": "Footbar والأجهزة القابلة للارتداء مشمولة",
  "Custom reports": "تقارير مخصّصة",
  "Dedicated support": "دعم مخصّص",
  "Contact sales": "تواصل مع المبيعات",
  "15-day free trial, no card needed": "تجربة مجانية لمدة 15 يومًا بلا بطاقة دفع",
  "No setup fee": "بلا رسوم إعداد",
  "Monthly plans cancel any time": "الخطط الشهرية تُلغى في أي وقت",
  "Free for families to use": "مجاني للعائلات",
  "VAT is not currently charged: Figentra Technologies FZ-LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable. Card processing fees charged by the payment provider apply on top of the Academorix payment fee.":
    "لا تُفرض ضريبة القيمة المضافة حالياً، إذ إن شركة Figentra Technologies FZ-LLC غير مسجّلة لضريبة القيمة المضافة، وإذا سُجّلت فستُضاف الضريبة إلى الرسوم حيث تنطبق. وتُضاف رسوم معالجة البطاقات التي يفرضها مزوّد الدفع إلى رسوم الدفع في Academorix.",
  "Not sure yet?": "لم تقرّر بعد؟",
  "Try every Pro feature free for 15 days. No card needed.":
    "جرّب كل مزايا الخطة الاحترافية مجاناً لمدة 15 يومًا، بلا بطاقة دفع.",

  // Estimator
  Estimator: "حاسبة السعر",
  "Estimate your monthly price": "قدّر سعرك الشهري",
  "Move the sliders to your size. We pick the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.":
    "حرّك المؤشرات لتناسب حجمك. نختار الخطة الأقل تكلفة التي تناسبك، مع احتساب الرياضيين الإضافيين حين يكون ذلك أقل تكلفة من الانتقال إلى خطة أعلى.",
  "Estimate only, before the online payment fee and card processing fees. VAT is not currently charged. Your quote is confirmed on the demo call.":
    "تقدير فقط، قبل رسوم الدفع الإلكتروني ورسوم معالجة البطاقات. لا تُفرض ضريبة القيمة المضافة حالياً. يُؤكَّد عرض سعرك خلال مكالمة العرض التوضيحي.",
  "You're Enterprise-sized": "حجمك يناسب خطة المؤسسات",
  "More than five branches is an Enterprise plan. We price it with you, based on your branches, programmes and rollout.":
    "أكثر من خمسة فروع يعني خطة المؤسسات. نسعّرها معك، بناءً على فروعك وبرامجك وخطة الإطلاق.",
  "Get an exact quote": "احصل على عرض سعر دقيق",

  // Comparison
  "Compare plans": "قارِن الخطط",
  "Everything in each plan": "كل ما تتضمّنه كل خطة",
  "Limits are per academy account. Extra athletes are billed monthly at each plan's rate.":
    "الحدود لكل حساب أكاديمية. ويُفوتَر الرياضيون الإضافيون شهرياً بسعر كل خطة.",
  "Plan limits": "حدود الخطط",
  "Every plan": "كل الخطط",
  "Player cards": "بطاقات اللاعبين",
  Basic: "أساسية",
  Notifications: "الإشعارات",
  Grow: "النمو",
  "Academy crest & colours in the apps": "شعار الأكاديمية وألوانها في التطبيقات",
  Reports: "التقارير",
  Full: "كاملة",
  "Full + export": "كاملة + تصدير",
  "Footbar & wearables": "Footbar والأجهزة القابلة للارتداء",
  "Add-on": "إضافة",
  Run: "الإدارة",
  "Guardian view of who opened their child's record": "اطّلاع وليّ الأمر على من فتح ملف طفله",
  Onboarding: "الإعداد",
  Guided: "بمرافقة",
  Support: "الدعم",
  "Help center": "مركز المساعدة",
  Email: "البريد الإلكتروني",
  "Email & chat": "البريد الإلكتروني والمحادثة",
  Priority: "ذو أولوية",
  Dedicated: "مخصّص",

  // Enterprise band
  "Schools & enterprise": "المدارس والمؤسسات",
  "Running schools, federations or several brands?": "تدير مدارس أو اتحادات أو عدة علامات تجارية؟",
  "Enterprise has no limits on athletes, branches or staff, and we price it with you: single sign-on, your choice of data location, an SLA and a dedicated manager.":
    "خطة المؤسسات بلا حدود للرياضيين أو الفروع أو الموظفين، ونسعّرها معك: تسجيل دخول موحّد، واختيارك لموقع البيانات، واتفاقية مستوى خدمة، ومدير مخصّص.",
  "School partnerships and after-school programmes": "الشراكات المدرسية وبرامج ما بعد المدرسة",
  "Federations and multi-brand groups": "الاتحادات والمجموعات متعددة العلامات التجارية",
  "Data migration and staff training": "ترحيل البيانات وتدريب الموظفين",
  "Invoiced billing on an annual contract": "فوترة بالفواتير ضمن عقد سنوي",

  // FAQ
  "Pricing questions": "أسئلة الأسعار",
  "Is there a free trial?": "هل هناك تجربة مجانية؟",
  "Yes. Every new academy gets 15 days free with every Pro feature: up to 200 athletes, 2 branches and 10 staff logins, and no card needed to start. We remind you by email and in the app on day 10 and day 14, and you can choose a plan at any time during the trial.":
    "نعم. تحصل كل أكاديمية جديدة على 15 يومًا مجاناً بكل مزايا الخطة الاحترافية: حتى 200 رياضي وفرعين و10 حسابات دخول للموظفين، دون الحاجة إلى بطاقة دفع للبدء. نذكّرك عبر البريد الإلكتروني وداخل التطبيق في اليومين العاشر والرابع عشر، ويمكنك اختيار خطة في أي وقت خلال التجربة.",
  "What happens when the trial ends?": "ماذا يحدث عند انتهاء التجربة؟",
  "If you haven't chosen a plan after 15 days, your academy becomes read-only. All your data is kept and everything stays readable, from schedules and athletes to invoices and reports. Changes are paused with a “Choose a plan to keep working” message until you choose a plan, and then you carry on where you left off. Nothing is deleted.":
    "إذا لم تختر خطة بعد 15 يومًا، تصبح أكاديميتك للقراءة فقط. تُحفظ كل بياناتك ويبقى كل شيء متاحاً للاطلاع، من الجداول والرياضيين إلى الفواتير والتقارير. وتتوقف التعديلات مع رسالة «اختر خطة لمواصلة العمل» إلى أن تختار خطة، ثم تكمل من حيث توقفت. لا يُحذف أي شيء.",
  "What happens when I pass my athlete limit?": "ماذا يحدث عندما أتجاوز حدّ الرياضيين؟",
  "On Starter, Pro and Business nothing stops: each athlete above your plan's allowance is billed monthly at your plan's extra-athlete rate, and you can move up a plan whenever that costs less. The free trial stops at 200 athletes, so you choose a plan to add more. Enterprise has no athlete limit.":
    "في خطط البداية والاحترافية والأعمال لا يتوقف شيء: كل رياضي فوق حدّ خطتك يُفوتَر شهرياً بسعر الرياضي الإضافي في خطتك، ويمكنك الانتقال إلى خطة أعلى متى كان ذلك أقل تكلفة. التجربة المجانية تتوقف عند 200 رياضي، فتختار خطة لإضافة المزيد. وخطة المؤسسات بلا حدّ للرياضيين.",
  "What is the payment fee?": "ما رسوم الدفع؟",
  "A percentage of each online payment families make to your academy through Academorix: 1.5% on Starter, 1% on Pro, 0.75% on Business, and agreed with you on Enterprise. Card processing fees charged by the payment provider apply on top of the Academorix payment fee, and are shown before you switch payments on.":
    "نسبة من كل دفعة إلكترونية تدفعها العائلات لأكاديميتك عبر Academorix: ‏1.5% في البداية، و1% في الاحترافية، و0.75% في الأعمال، وتُتّفق معك في المؤسسات. وتُضاف رسوم معالجة البطاقات التي يفرضها مزوّد الدفع إلى رسوم الدفع في Academorix، وتُعرض قبل تفعيل المدفوعات.",
  "Can I switch plans?": "هل يمكنني تغيير الخطة؟",
  "Yes. Upgrades apply straight away and are prorated; downgrades apply at the end of your billing period. Your data, history and settings come with you.":
    "نعم. الترقية تُطبَّق فوراً وتُحتسب بالتناسب، والانتقال إلى خطة أدنى يُطبَّق في نهاية فترة الفوترة. وبياناتك وسجلّك وإعداداتك تنتقل معك.",
  "Is safeguarding included on every plan?": "هل الحماية مشمولة في كل خطة؟",
  "Yes. Guardian safety and safe pickup are part of every plan and the free trial, and on every plan guardians can see who opened their child's record. Business and Enterprise add safeguarding case management for your staff and the full access log.":
    "نعم. حماية أولياء الأمور والاستلام الآمن جزء من كل خطة ومن التجربة المجانية، ويستطيع أولياء الأمور في كل خطة معرفة من فتح ملف طفلهم. وتضيف خطتا الأعمال والمؤسسات إدارة حالات الحماية لموظفيك وسجل الوصول الكامل.",
  "How does yearly billing work?": "كيف تعمل الفوترة السنوية؟",
  "Pay yearly and get about two months free: each plan shows its lower per-month price, billed once a year. Monthly plans can be cancelled at the end of any billing month.":
    "ادفع سنوياً واحصل على نحو شهرين مجاناً: تعرض كل خطة سعرها الشهري الأقل، ويُفوتَر مرة واحدة في السنة. ويمكن إلغاء الخطط الشهرية في نهاية أي شهر فوترة.",
  "Do families pay to use the app?": "هل تدفع العائلات مقابل استخدام التطبيق؟",
  "No. The coach, family and athlete app is included in every plan. Families only pay the fees your academy sets.":
    "لا. تطبيق المدرّب والعائلة والرياضي مشمول في كل خطة. العائلات تدفع فقط الرسوم التي تحدّدها أكاديميتك.",
  "What counts as an athlete?": "من يُحتسب رياضياً؟",
  "An athlete with an active membership in the month. Archived athletes and their history don't count towards your limit.":
    "الرياضي الذي لديه عضوية نشطة خلال الشهر. الرياضيون المؤرشفون وسجلّهم لا يُحتسبون ضمن حدّك.",
  "Which currency will we be billed in, and is VAT included?":
    "بأي عملة ستتم فوترتنا، وهل ضريبة القيمة المضافة مشمولة؟",
  "Academies in the UAE are billed in AED, in Saudi Arabia in SAR, and elsewhere in USD. VAT is not currently charged: Figentra Technologies FZ-LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable.":
    "تُفوتَر الأكاديميات في الإمارات بالدرهم (AED)، وفي السعودية بالريال (SAR)، وفي غيرها بالدولار (USD). لا تُفرض ضريبة القيمة المضافة حالياً، إذ إن شركة Figentra Technologies FZ-LLC غير مسجّلة لضريبة القيمة المضافة، وإذا سُجّلت فستُضاف الضريبة إلى الرسوم حيث تنطبق.",
  "Is there a setup fee?": "هل هناك رسوم إعداد؟",
  "No. Every plan includes self-serve onboarding and the help center. Pro and above add guided onboarding, and Enterprise gets dedicated onboarding.":
    "لا. كل خطة تشمل إعداداً ذاتياً ومركز المساعدة. وتضيف الخطة الاحترافية وما فوقها إعداداً بمرافقة، وتحصل خطة المؤسسات على إعداد مخصّص.",

  // Closing call to action
  "Get a price for your academy": "احصل على سعر لأكاديميتك",
  "Start your 15-day free trial, or book a demo: we'll size the plan to your athletes and branches, and show you the app with your own sports.":
    "ابدأ تجربتك المجانية لمدة 15 يومًا، أو احجز عرضاً توضيحياً: سنحدّد الخطة وفق رياضييك وفروعك، ونعرض لك التطبيق برياضاتك أنت.",

  // AI feature
  "AI assistants": "مساعد الذكاء الاصطناعي",

  // Founding Academy offer (#founding)
  "Founding Academy offer": "عرض الأكاديميات المؤسِّسة",
  "The first 10 academies get Pro for AED 249 a month":
    "أول 10 أكاديميات تحصل على الخطة الاحترافية بـ 249 درهمًا شهريًا",
  "Pro is normally AED 449 a month. Our first 10 academies get it for AED 249 a month, locked for 12 months, with a done-with-you import session.":
    "سعر الخطة الاحترافية (Pro) عادةً 449 درهمًا شهريًا. وتحصل عليها أول 10 أكاديميات بـ 249 درهمًا شهريًا، بسعر ثابت لمدة 12 شهرًا، مع جلسة استيراد بيانات نُنجزها معك.",
  "Every Pro feature": "كل مزايا الخطة الاحترافية",
  "Price locked for 12 months": "سعر ثابت لمدة 12 شهرًا",
  "Done-with-you data import": "استيراد بياناتك معك خطوة بخطوة",
  "Open to the first 10 academies only. We confirm your place in writing.":
    "العرض لأول 10 أكاديميات فقط، ونؤكّد مكانك كتابيًا.",
  "AED 249 a month, excluding VAT. VAT is not currently charged.":
    "249 درهمًا شهريًا، غير شاملة ضريبة القيمة المضافة. ولا تُفرض ضريبة القيمة المضافة حاليًا.",
  "After 12 months, the normal Pro price applies: AED 449 a month today.":
    "بعد 12 شهرًا يُطبَّق السعر المعتاد للخطة الاحترافية: 449 درهمًا شهريًا حاليًا.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "Pay for the academy you run": "التي تديرها",
  "Estimate your monthly price": "سعرك الشهري",
  "Everything in each plan": "كل خطة",
  "Running schools, federations or several brands?": "عدة علامات تجارية",
  "The first 10 academies get Pro for AED 249 a month": "249 درهمًا شهريًا",
};
