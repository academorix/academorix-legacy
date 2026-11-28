/**
 * Arabic (pricing): English text → Arabic draft. Generated from the translation worksheet; edit
 * freely — the seed (`pnpm --filter @academorix/studio seed`) checks every entry is used and
 * every English string has one. See `./index.ts` for the voice and the rules.
 *
 * Owner decision 2026-10-03: four plans and a 15-day free trial (no Free plan). Short labels
 * shared with the site copy ("Branches", "Unlimited"…) live in `./site.ts`; the trial buttons
 * ("Start free trial", "Start {{plan:trial.days}}-day free trial") live in `./landing.ts`.
 */
export const STRINGS: Record<string, string> = {
  "{{plan:plans.count|Word}} plans for sports academies, Starter to Enterprise, in Gulf currencies or USD, and a {{plan:trial.days}}-day free trial. Coach, family and athlete apps in every plan.":
    "{{plan:plans.count|Word}} خطط للأكاديميات الرياضية، من البداية إلى المؤسسات، بعملات الخليج أو الدولار، مع تجربة مجانية لمدة {{plan:trial.days}} يومًا. تطبيقات المدرّب والعائلة والرياضي في كل خطة.",
  "Pay for the academy you run": "ادفع مقابل الأكاديمية التي تديرها",
  "Start with a 15-day free trial of every Pro feature, then pick the plan that fits your athletes, branches and staff. Every plan includes the coach, family and athlete apps, and guardian safety.":
    "ابدأ بتجربة مجانية لمدة 15 يومًا بكل مزايا الخطة الاحترافية، ثم اختر الخطة التي تناسب رياضييك وفروعك وموظفيك. كل خطة تشمل تطبيقات المدرّب والعائلة والرياضي، وحماية أولياء الأمور.",
  "Prices in UAE dirhams.": "الأسعار بالدرهم الإماراتي.",
  SAR: "SAR",
  "Prices in Saudi riyals.": "الأسعار بالريال السعودي.",
  QAR: "QAR",
  "Prices in Qatari riyals.": "الأسعار بالريال القطري.",
  KWD: "KWD",
  "Prices in Kuwaiti dinars.": "الأسعار بالدينار الكويتي.",
  BHD: "BHD",
  "Prices in Bahraini dinars.": "الأسعار بالدينار البحريني.",
  OMR: "OMR",
  "Prices in Omani rials.": "الأسعار بالريال العُماني.",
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
  "{{plan:starter.athletes}} athletes · {{plan:starter.branches}} branch · {{plan:starter.staff_logins}} staff logins":
    "{{plan:starter.athletes}} رياضياً · {{plan:starter.branches}} فرع · {{plan:starter.staff_logins}} حسابات دخول للموظفين",
  "Memberships & payment plans": "العضويات وخطط الدفع",
  "Coach Studio (tactics)": "استوديو المدرّب (التكتيك)",
  "Your crest & colours in the apps": "شعارك وألوانك في التطبيقات",
  "Email support": "دعم عبر البريد الإلكتروني",
  Pro: "الاحترافية",
  "Growing academies with more squads and programmes.": "أكاديميات نامية بفرق وبرامج أكثر.",
  "{{plan:pro.athletes}} athletes · {{plan:pro.branches}} branches · {{plan:pro.staff_logins}} staff logins":
    "{{plan:pro.athletes}} رياضي · {{plan:pro.branches}} فروع · {{plan:pro.staff_logins}} حساب دخول للموظفين",
  "Everything in Starter": "كل ما في خطة البداية",
  "Trials, leads & waitlist": "التجارب والعملاء المحتملون وقائمة الانتظار",
  "Private sessions": "الحصص الخاصة",
  "AI assistants (coming soon)": "المساعدون الأذكياء (قريباً)",
  "Full reports": "تقارير كاملة",
  "Footbar & wearables (coming soon)": "Footbar والأجهزة القابلة للارتداء (قريباً)",
  "Email & chat support": "دعم عبر البريد الإلكتروني والمحادثة",
  "Most popular": "الأكثر شيوعاً",
  Business: "الأعمال",
  "Multi-branch academies.": "أكاديميات متعددة الفروع.",
  "{{plan:business.athletes}} athletes · {{plan:business.branches}} branches · unlimited staff logins":
    "{{plan:business.athletes}} رياضياً · {{plan:business.branches}} فروع · حسابات دخول للموظفين بلا حدود",
  "Everything in Pro": "كل ما في الخطة الاحترافية",
  "Multi-branch & regions": "تعدد الفروع والمناطق",
  "Finance, expenses & payroll": "المالية والمصروفات والرواتب",
  "Safeguarding case management & full access log": "إدارة حالات الحماية وسجل الوصول الكامل",
  "API & integrations": "واجهة البرمجة والتكاملات",
  "Your own domain for sign-up": "نطاقك الخاص لصفحة التسجيل",
  "Reports with export": "تقارير مع التصدير",
  "Priority support": "دعم ذو أولوية",
  Enterprise: "المؤسسات",
  "Groups, federations and schools.": "المجموعات والاتحادات والمدارس.",
  "{{plan:enterprise.athletes}} athletes · unlimited branches · unlimited staff logins":
    "{{plan:enterprise.athletes}} رياضي · فروع بلا حدود · حسابات دخول للموظفين بلا حدود",
  "Everything in Business": "كل ما في خطة الأعمال",
  "SSO & choice of data location": "تسجيل الدخول الموحّد واختيار موقع البيانات",
  "SLA & dedicated manager": "اتفاقية مستوى الخدمة ومدير مخصّص",
  "Footbar & wearables included": "Footbar والأجهزة القابلة للارتداء مشمولة",
  "Custom reports": "تقارير مخصّصة",
  "12-month agreement": "اتفاقية لمدة 12 شهراً",
  "Contact sales": "تواصل مع المبيعات",
  "15-day free trial, no card needed": "تجربة مجانية لمدة 15 يومًا بلا بطاقة دفع",
  "No setup fee on any plan": "بلا رسوم إعداد في أي خطة",
  "Monthly plans cancel any time": "الخطط الشهرية تُلغى في أي وقت",
  "Free for families to use": "مجاني للعائلات",
  "VAT is not currently charged: Figentra Technologies LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable. Card processing fees charged by the payment provider apply on top of the Academorix payment fee.":
    "لا تُفرض ضريبة القيمة المضافة حالياً، إذ إن شركة Figentra Technologies LLC غير مسجّلة لضريبة القيمة المضافة، وإذا سُجّلت فستُضاف الضريبة إلى الرسوم حيث تنطبق. وتُضاف رسوم معالجة البطاقات التي يفرضها مزوّد الدفع إلى رسوم الدفع في Academorix.",
  "Not sure yet?": "لم تقرّر بعد؟",
  "Try every Pro feature free for 15 days. No card needed.":
    "جرّب كل مزايا الخطة الاحترافية مجاناً لمدة 15 يومًا، بلا بطاقة دفع.",

  // Estimator
  Estimator: "حاسبة السعر",
  "Estimate your monthly price": "قدّر سعرك الشهري",
  "Move the sliders to your size. We pick the lowest-cost plan that fits your athletes and branches.":
    "حرّك المؤشرات لتناسب حجمك. نختار الخطة الأقل تكلفة التي تناسب رياضييك وفروعك.",
  "Estimate only, before the online payment fee and card processing fees. VAT is not currently charged. Your quote is confirmed on the demo call.":
    "تقدير فقط، قبل رسوم الدفع الإلكتروني ورسوم معالجة البطاقات. لا تُفرض ضريبة القيمة المضافة حالياً. يُؤكَّد عرض سعرك خلال مكالمة العرض التوضيحي.",
  "You're Enterprise-sized": "حجمك يناسب خطة المؤسسات",
  "More than five branches is an Enterprise plan. We price it with you, based on your branches, programmes and rollout.":
    "أكثر من خمسة فروع يعني خطة المؤسسات. نسعّرها معك، بناءً على فروعك وبرامجك وخطة الإطلاق.",
  "Get an exact quote": "احصل على عرض سعر دقيق",

  // Comparison
  "Compare plans": "قارِن الخطط",
  "Everything in each plan": "كل ما تتضمّنه كل خطة",
  "Limits are per academy account. Items marked “Coming soon” aren't on sale yet.":
    "الحدود لكل حساب أكاديمية. العناصر المعلّمة بـ«قريباً» غير متاحة للشراء بعد.",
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
  "Enterprise starts with 2,000 athletes and unlimited branches and staff, and we price it with you: single sign-on, your choice of data location, an SLA and a dedicated manager, on a 12-month agreement.":
    "تبدأ خطة المؤسسات بـ 2,000 رياضي، مع فروع وموظفين بلا حدود، ونسعّرها معك: تسجيل دخول موحّد، واختيارك لموقع البيانات، واتفاقية مستوى خدمة، ومدير مخصّص، باتفاقية لمدة 12 شهراً.",
  "School partnerships and after-school programmes": "الشراكات المدرسية وبرامج ما بعد المدرسة",
  "Federations and multi-brand groups": "الاتحادات والمجموعات متعددة العلامات التجارية",
  "Data migration and staff training": "ترحيل البيانات وتدريب الموظفين",
  "Invoiced billing on an annual contract": "فوترة بالفواتير ضمن عقد سنوي",

  // FAQ
  "Pricing questions": "أسئلة الأسعار",
  "Is there a free trial?": "هل هناك تجربة مجانية؟",
  "Yes. Every new academy gets 15 days free with every Pro feature: up to 200 athletes, 2 branches and 15 staff logins, and no card needed to start. Your own domain can be connected once you choose a plan. We remind you by email and in the app on day 10 and day 14, and you can choose a plan at any time during the trial.":
    "نعم. تحصل كل أكاديمية جديدة على 15 يومًا مجاناً بكل مزايا الخطة الاحترافية: حتى 200 رياضي وفرعين و15 حساب دخول للموظفين، دون الحاجة إلى بطاقة دفع للبدء. ويمكن ربط نطاقك الخاص بعد اختيار خطة. نذكّرك عبر البريد الإلكتروني وداخل التطبيق في اليومين العاشر والرابع عشر، ويمكنك اختيار خطة في أي وقت خلال التجربة.",
  "What happens when the trial ends?": "ماذا يحدث عند انتهاء التجربة؟",
  "If you haven't chosen a plan after 15 days, your academy becomes read-only. All your data is kept and everything stays readable, from schedules and athletes to invoices and reports. Changes are paused with a “Choose a plan to keep working” message until you choose a plan, and then you carry on where you left off. Nothing is deleted.":
    "إذا لم تختر خطة بعد 15 يومًا، تصبح أكاديميتك للقراءة فقط. تُحفظ كل بياناتك ويبقى كل شيء متاحاً للاطلاع، من الجداول والرياضيين إلى الفواتير والتقارير. وتتوقف التعديلات مع رسالة «اختر خطة لمواصلة العمل» إلى أن تختار خطة، ثم تكمل من حيث توقفت. لا يُحذف أي شيء.",
  "What happens when I pass my athlete limit?": "ماذا يحدث عندما أتجاوز حدّ الرياضيين؟",
  "On a paid plan nothing stops when you pass your plan's athletes. Billing for extra athletes is coming: we'll publish its price and give you notice before it starts. The free trial stops at 200 athletes, so you choose a plan to add more.":
    "في الخطط المدفوعة لا يتوقف شيء عند تجاوز عدد رياضيي خطتك. فوترة الرياضيين الإضافيين قادمة: سننشر سعرها ونُشعرك مسبقاً قبل بدئها. التجربة المجانية تتوقف عند 200 رياضي، فتختار خطة لإضافة المزيد.",
  "What is the payment fee?": "ما رسوم الدفع؟",
  "A percentage of each online payment families make to your academy through Academorix: {{plan:starter.fee_pct}}% on Starter, {{plan:pro.fee_pct}}% on Pro, {{plan:business.fee_pct}}% on Business and {{plan:enterprise.fee_pct}}% on Enterprise. Card processing fees charged by the payment provider apply on top of the Academorix payment fee, and are shown before you switch payments on. When you refund a family, the matching part of our fee is refunded too.":
    "نسبة من كل دفعة إلكترونية تدفعها العائلات لأكاديميتك عبر Academorix: ‏{{plan:starter.fee_pct}}% في البداية، و{{plan:pro.fee_pct}}% في الاحترافية، و{{plan:business.fee_pct}}% في الأعمال، و{{plan:enterprise.fee_pct}}% في المؤسسات. وتُضاف رسوم معالجة البطاقات التي يفرضها مزوّد الدفع إلى رسوم الدفع في Academorix، وتظهر قبل تفعيل المدفوعات. وعند ردّ مبلغ لعائلة، يُردّ الجزء المقابل من رسومنا أيضاً.",
  "Can I switch plans?": "هل يمكنني تغيير الخطة؟",
  "Yes. Upgrades apply straight away and are prorated; downgrades apply at the end of your billing period. Your data, history and settings come with you.":
    "نعم. الترقية تُطبَّق فوراً وتُحتسب بالتناسب، والانتقال إلى خطة أدنى يُطبَّق في نهاية فترة الفوترة. وبياناتك وسجلّك وإعداداتك تنتقل معك.",
  "Is safeguarding included on every plan?": "هل الحماية مشمولة في كل خطة؟",
  "Yes. Guardian safety and safe pickup are part of every plan and the free trial, and on every plan guardians can see who opened their child's record. Safeguarding case management for your staff and the full access log are part of every plan too.":
    "نعم. حماية أولياء الأمور والاستلام الآمن جزء من كل خطة ومن التجربة المجانية، ويستطيع أولياء الأمور في كل خطة معرفة من فتح ملف طفلهم. وإدارة حالات الحماية لموظفيك وسجل الوصول الكامل جزء من كل خطة أيضًا.",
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
  "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in USD. VAT is not currently charged: Figentra Technologies LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable.":
    "تُفوتَر الأكاديميات بعملتها المحلية في الإمارات (AED) والسعودية (SAR) وقطر (QAR) والكويت (KWD) والبحرين (BHD) وعُمان (OMR)، وفي غيرها بالدولار (USD). لا تُفرض ضريبة القيمة المضافة حالياً، إذ إن شركة Figentra Technologies LLC غير مسجّلة لضريبة القيمة المضافة، وإذا سُجّلت فستُضاف الضريبة إلى الرسوم حيث تنطبق.",
  "Is there a setup fee?": "هل هناك رسوم إعداد؟",
  "No setup fee on any plan. Every plan includes self-serve onboarding and the help center. Guided onboarding (data import and two trainings) is included on Enterprise and is coming soon for the other plans.":
    "لا رسوم إعداد في أي خطة. كل خطة تشمل إعداداً ذاتياً ومركز المساعدة. والإعداد بمرافقة (استيراد البيانات وجلستا تدريب) مشمول في خطة المؤسسات، وقريباً للخطط الأخرى.",

  // Closing call to action
  "Get a price for your academy": "احصل على سعر لأكاديميتك",
  "Start your 15-day free trial, or book a demo: we'll size the plan to your athletes and branches, and show you the app with your own sports.":
    "ابدأ تجربتك المجانية لمدة 15 يومًا، أو احجز عرضاً توضيحياً: سنحدّد الخطة وفق رياضييك وفروعك، ونعرض لك التطبيق برياضاتك أنت.",

  // AI feature
  "AI assistants": "مساعد الذكاء الاصطناعي",
  // Academorix AI beta (row 5.11)
  "AI assistants (beta)": "مساعد الذكاء الاصطناعي (تجريبي)",
  "Sidekick AI credits a month (beta)": "نقاط Sidekick للذكاء الاصطناعي شهرياً (تجريبي)",
  "Video Analytics: footage hours a month (beta)": "تحليل الفيديو: ساعات تصوير شهرياً (تجريبي)",
  // Owner pricing decisions D1–D29 (2026-11-15)
  "E-signatures for consents and pickup": "التوقيعات الإلكترونية للموافقات والاستلام",
  "Your own email sender and WhatsApp number": "مُرسِل بريد إلكتروني ورقم واتساب خاصّان بك",
  "E-signatures (consents, pickup authorisations)":
    "التوقيعات الإلكترونية (الموافقات وتفويضات الاستلام)",
  "White label (your brand only)": "علامة بيضاء (علامتك التجارية فقط)",
  "Your own email sender": "مُرسِل بريد إلكتروني خاص بك",
  "Your own WhatsApp number": "رقم واتساب خاص بك",
  "Live streaming": "البث المباشر",
  "Branded app in the App Store and Google Play": "تطبيق بعلامتك في App Store وGoogle Play",
  "Guided, included": "بمرافقة، مشمول",
  // Owner pricing decisions D1–D29 (2026-11-15)
  "Guided onboarding included": "الإعداد بمرافقة مشمول",
  "Add-ons": "الإضافات",
  "Coming to your plan": "قريباً في خطتك",
  "Extras you will be able to add without moving up a plan. They aren't on sale yet; we'll publish each price before it is.":
    "إضافات ستتمكن من إضافتها دون الانتقال إلى خطة أعلى. لم تُطرح للبيع بعد، وسننشر سعر كل منها قبل طرحها.",
  "Extra athletes": "رياضيون إضافيون",
  "Coming soon: grow past your plan's athletes without moving up. Until this is live, extra athletes on a paid plan are not billed.":
    "قريباً: انمُ فوق عدد رياضيي خطتك دون الانتقال إلى خطة أعلى. وحتى يتوفر ذلك، لا يُفوتَر الرياضيون الإضافيون في الخطط المدفوعة.",
  "Extra branches and academies": "فروع وأكاديميات إضافية",
  "Coming soon: add a branch or another academy to the plan you are on.":
    "قريباً: أضف فرعاً أو أكاديمية أخرى إلى خطتك الحالية.",
  "White label": "علامة بيضاء",
  "Coming soon: show only your academy's brand in the apps and on your pages.":
    "قريباً: اعرض علامة أكاديميتك وحدها في التطبيقات وعلى صفحاتك.",
  "Coming soon: messages to families come from your academy's own address and number.":
    "قريباً: تصل الرسائل إلى العائلات من عنوان أكاديميتك ورقمها.",
  "Coming soon: stream matches to your families and keep the replays.":
    "قريباً: بُثّ المباريات مباشرة لعائلاتك واحتفظ بالإعادات.",
  "Your own app": "تطبيقك الخاص",
  "Coming soon: your academy's own app in the App Store and Google Play.":
    "قريباً: تطبيق أكاديميتك الخاص في App Store وGoogle Play.",
  "Prices are published before each add-on goes on sale.": "تُنشر الأسعار قبل طرح كل إضافة للبيع.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "Pay for the academy you run": "التي تديرها",
  "Estimate your monthly price": "سعرك الشهري",
  "Everything in each plan": "كل خطة",
  "Running schools, federations or several brands?": "عدة علامات تجارية",
  "Coming to your plan": "قريباً",
};
