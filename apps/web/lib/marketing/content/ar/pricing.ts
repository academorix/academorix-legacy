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
  "Four plans for sports academies, Starter to Enterprise, in Gulf currencies or USD, and a 15-day free trial. Coach, family and athlete apps in every plan.":
    "أربع خطط للأكاديميات الرياضية، من البداية إلى المؤسسات، بعملات الخليج أو الدولار، مع تجربة مجانية لمدة 15 يومًا. تطبيقات المدرّب والعائلة والرياضي في كل خطة.",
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
  "50 athletes · 1 branch · 5 staff logins": "50 رياضياً · فرع واحد · 5 حسابات دخول للموظفين",
  "Memberships & payment plans": "العضويات وخطط الدفع",
  "Coach Studio (tactics)": "استوديو المدرّب (التكتيك)",
  "Your crest & colours in the apps": "شعارك وألوانك في التطبيقات",
  "Email support": "دعم عبر البريد الإلكتروني",
  Pro: "الاحترافية",
  "Growing academies with more squads and programmes.": "أكاديميات نامية بفرق وبرامج أكثر.",
  "200 athletes · 2 branches · 15 staff logins": "200 رياضي · فرعان · 15 حساب دخول للموظفين",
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
  "Your own domain for sign-up": "نطاقك الخاص لصفحة التسجيل",
  "Reports with export": "تقارير مع التصدير",
  "Priority support": "دعم ذو أولوية",
  Enterprise: "المؤسسات",
  "Groups, federations and schools.": "المجموعات والاتحادات والمدارس.",
  "2,000 athletes · unlimited branches · unlimited staff logins":
    "2,000 رياضي · فروع بلا حدود · حسابات دخول للموظفين بلا حدود",
  "Everything in Business": "كل ما في خطة الأعمال",
  "SSO & choice of data location": "تسجيل الدخول الموحّد واختيار موقع البيانات",
  "SLA & dedicated manager": "اتفاقية مستوى الخدمة ومدير مخصّص",
  "Footbar & wearables for 100 athletes included":
    "Footbar والأجهزة القابلة للارتداء لـ 100 رياضي مشمولة",
  "Custom reports": "تقارير مخصّصة",
  "12-month agreement": "اتفاقية لمدة 12 شهراً",
  "Contact sales": "تواصل مع المبيعات",
  "15-day free trial, no card needed": "تجربة مجانية لمدة 15 يومًا بلا بطاقة دفع",
  "No setup fee on any plan": "بلا رسوم إعداد في أي خطة",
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
  "More than five branches: Business adds a branch for AED 79 a month, and Enterprise has no branch limit. We price it with you, based on your branches, programmes and rollout.":
    "أكثر من خمسة فروع: تضيف خطة الأعمال فرعاً مقابل 79 درهماً شهرياً، ولا حدّ للفروع في خطة المؤسسات. نسعّرها معك، بناءً على فروعك وبرامجك وخطة الإطلاق.",
  "Get an exact quote": "احصل على عرض سعر دقيق",

  // Comparison
  "Compare plans": "قارِن الخطط",
  "Everything in each plan": "كل ما تتضمّنه كل خطة",
  "Limits are per academy account. Athletes up to 5 % over your plan are free; past that, each extra athlete is billed monthly at your plan's rate, counted on the busiest day of the month.":
    "الحدود لكل حساب أكاديمية. الرياضيون حتى 5% فوق حدّ خطتك مجاناً؛ وبعد ذلك يُفوتَر كل رياضي إضافي شهرياً بسعر خطتك، ويُحتسب العدد في أكثر أيام الشهر ازدحاماً.",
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
  "Enterprise starts with 2,000 athletes and five academies, unlimited branches and staff, and we price it with you: single sign-on, your choice of data location, an SLA and a dedicated manager, on a 12-month agreement.":
    "تبدأ خطة المؤسسات بـ 2,000 رياضي وخمس أكاديميات، مع فروع وموظفين بلا حدود، ونسعّرها معك: تسجيل دخول موحّد، واختيارك لموقع البيانات، واتفاقية مستوى خدمة، ومدير مخصّص، باتفاقية لمدة 12 شهراً.",
  "School partnerships and after-school programmes": "الشراكات المدرسية وبرامج ما بعد المدرسة",
  "Federations and multi-brand groups": "الاتحادات والمجموعات متعددة العلامات التجارية",
  "Data migration and staff training": "ترحيل البيانات وتدريب الموظفين",
  "Invoiced billing on an annual contract": "فوترة بالفواتير ضمن عقد سنوي",

  // FAQ
  "Pricing questions": "أسئلة الأسعار",
  "Is there a free trial?": "هل هناك تجربة مجانية؟",
  "Yes. Every new academy gets 15 days free with every Pro feature: up to 200 athletes, 2 branches and 15 staff logins, and no card needed to start. We remind you by email and in the app on day 10 and day 14, and you can choose a plan at any time during the trial.":
    "نعم. تحصل كل أكاديمية جديدة على 15 يومًا مجاناً بكل مزايا الخطة الاحترافية: حتى 200 رياضي وفرعين و15 حساب دخول للموظفين، دون الحاجة إلى بطاقة دفع للبدء. نذكّرك عبر البريد الإلكتروني وداخل التطبيق في اليومين العاشر والرابع عشر، ويمكنك اختيار خطة في أي وقت خلال التجربة.",
  "What happens when the trial ends?": "ماذا يحدث عند انتهاء التجربة؟",
  "If you haven't chosen a plan after 15 days, your academy becomes read-only. All your data is kept and everything stays readable, from schedules and athletes to invoices and reports. Changes are paused with a “Choose a plan to keep working” message until you choose a plan, and then you carry on where you left off. Nothing is deleted.":
    "إذا لم تختر خطة بعد 15 يومًا، تصبح أكاديميتك للقراءة فقط. تُحفظ كل بياناتك ويبقى كل شيء متاحاً للاطلاع، من الجداول والرياضيين إلى الفواتير والتقارير. وتتوقف التعديلات مع رسالة «اختر خطة لمواصلة العمل» إلى أن تختار خطة، ثم تكمل من حيث توقفت. لا يُحذف أي شيء.",
  "What happens when I pass my athlete limit?": "ماذا يحدث عندما أتجاوز حدّ الرياضيين؟",
  "Nothing stops. Up to 5 % over your plan's athletes is free; past that, each extra athlete is billed monthly at your plan's extra-athlete rate, counted on the busiest day of the month. If moving up a plan would cost less, your invoice is capped at the higher plan's price. The free trial stops at 200 athletes, so you choose a plan to add more.":
    "لا يتوقف شيء. حتى 5% فوق عدد رياضيي خطتك مجاناً؛ وبعد ذلك يُفوتَر كل رياضي إضافي شهرياً بسعر الرياضي الإضافي في خطتك، ويُحتسب العدد في أكثر أيام الشهر ازدحاماً. وإذا كان الانتقال إلى خطة أعلى أقل تكلفة، تُحدَّد فاتورتك بسعر الخطة الأعلى. التجربة المجانية تتوقف عند 200 رياضي، فتختار خطة لإضافة المزيد.",
  "What is the payment fee?": "ما رسوم الدفع؟",
  "A percentage of each online payment families make to your academy through Academorix: 1.5% on Starter, 1% on Pro, 0.75% on Business and 0.5% on Enterprise. Card processing fees charged by the payment provider apply on top of the Academorix payment fee, and are shown before you switch payments on. When you refund a family, the matching part of our fee is refunded too.":
    "نسبة من كل دفعة إلكترونية تدفعها العائلات لأكاديميتك عبر Academorix: ‏1.5% في البداية، و1% في الاحترافية، و0.75% في الأعمال، و0.5% في المؤسسات. وتُضاف رسوم معالجة البطاقات التي يفرضها مزوّد الدفع إلى رسوم الدفع في Academorix، وتظهر قبل تفعيل المدفوعات. وعند ردّ مبلغ لعائلة، يُردّ الجزء المقابل من رسومنا أيضاً.",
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
  "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in USD. VAT is not currently charged: Figentra Technologies FZ-LLC is not registered for VAT. If it registers, VAT will be added to fees where applicable.":
    "تُفوتَر الأكاديميات بعملتها المحلية في الإمارات (AED) والسعودية (SAR) وقطر (QAR) والكويت (KWD) والبحرين (BHD) وعُمان (OMR)، وفي غيرها بالدولار (USD). لا تُفرض ضريبة القيمة المضافة حالياً، إذ إن شركة Figentra Technologies FZ-LLC غير مسجّلة لضريبة القيمة المضافة، وإذا سُجّلت فستُضاف الضريبة إلى الرسوم حيث تنطبق.",
  "Is there a setup fee?": "هل هناك رسوم إعداد؟",
  "No setup fee on any plan. Every plan includes self-serve onboarding and the help center. Guided onboarding (data import and two trainings) is included on Enterprise and can be added to any other plan.":
    "لا رسوم إعداد في أي خطة. كل خطة تشمل إعداداً ذاتياً ومركز المساعدة. والإعداد بمرافقة (استيراد البيانات وجلستا تدريب) مشمول في خطة المؤسسات ويمكن إضافته إلى أي خطة أخرى.",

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
  "Up to 3 academies, multi-branch & regions": "حتى 3 أكاديميات، وتعدد الفروع والمناطق",
  "Finance, expenses & payroll for 25 staff": "المالية والمصروفات والرواتب لـ 25 موظفاً",
  "White label: your brand only": "علامة بيضاء: علامتك التجارية فقط",
  "Your own email sender and WhatsApp number": "مُرسِل بريد إلكتروني ورقم واتساب خاصّان بك",
  "Developer API (100,000 requests a month)": "واجهة برمجة للمطوّرين (100,000 طلب شهرياً)",
  "5 academies, unlimited branches": "5 أكاديميات وفروع بلا حدود",
  "SLA & dedicated manager, 4-hour response": "اتفاقية مستوى خدمة ومدير مخصّص، واستجابة خلال 4 ساعات",
  "Live streaming and guided onboarding included": "البث المباشر والإعداد بمرافقة مشمولان",
  "E-signatures (consents, pickup authorisations)":
    "التوقيعات الإلكترونية (الموافقات وتفويضات الاستلام)",
  "100 athletes included": "100 رياضي مشمولون",
  "Academies included": "الأكاديميات المشمولة",
  "25 staff included": "25 موظفاً مشمولون",
  "100 staff included": "100 موظف مشمولون",
  "White label (your brand only)": "علامة بيضاء (علامتك التجارية فقط)",
  "Your own email sender": "مُرسِل بريد إلكتروني خاص بك",
  "Your own WhatsApp number": "رقم واتساب خاص بك",
  "Live streaming": "البث المباشر",
  "Branded app in the App Store and Google Play": "تطبيق بعلامتك في App Store وGoogle Play",
  "Guided, included": "بمرافقة، مشمول",
  "Dedicated, 4-hour response": "مخصّص، استجابة خلال 4 ساعات",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {
  "Pay for the academy you run": "التي تديرها",
  "Estimate your monthly price": "سعرك الشهري",
  "Everything in each plan": "كل خطة",
  "Running schools, federations or several brands?": "عدة علامات تجارية",
};
