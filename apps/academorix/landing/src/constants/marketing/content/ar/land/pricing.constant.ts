/**
 * Arabic for the "pricing" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Hero and plan picker
  "A bill you can read first": "فاتورة تقرؤها قبل أن تبدأ",
  "Per-seat pricing turns every new coach and every busy month into a surprise. Academorix plans differ by size only: move the slider, see the bill, then start {{plan:trial.days}} days of every Pro feature. Every plan includes the coach, family and athlete apps, guardian safety and an academy website.":
    "التسعير لكل مقعد يحوّل كل مدرّب جديد وكل شهر مزدحم إلى مفاجأة. خطط أكاديموريكس تختلف بالحجم فقط: حرّك المؤشر، شاهد الفاتورة، ثم ابدأ {{plan:trial.days}} يوما بكل مزايا الخطة الاحترافية. كل خطة تشمل تطبيقات المدرّب والعائلة والرياضي، وحماية أولياء الأمور، وموقعا إلكترونيا للأكاديمية.",
  "No card needed": "لا حاجة إلى بطاقة",
  "No setup fee": "بلا رسوم إعداد",
  "No VAT charged": "دون ضريبة القيمة المضافة",
  "The trial": "التجربة",
  "Plan picker": "اختيار الخطة",
  "The plan picker: move the slider to your athletes and see the bill.":
    "اختيار الخطة: حرّك المؤشر إلى عدد رياضييك وشاهد الفاتورة.",
  "Athletes on your busiest day": "الرياضيون في أكثر أيامك ازدحاما",
  "{plan} fits": "{plan} تناسبك",
  "Bill preview": "معاينة الفاتورة",
  "{billing}, {currency}, no VAT charged": "{billing}، {currency}، دون ضريبة القيمة المضافة",
  "Athletes, {athletes} of {included}": "الرياضيون: {athletes} من {included}",
  "Total a month": "الإجمالي في الشهر",
  "Fits {plan}": "تناسب {plan}",
  "Enterprise, priced with you": "خطة المؤسسات، بسعر نتفق عليه معك",
  "Over a limit? You are told, never blocked": "تجاوزت حدا؟ نخبرك ولا نوقفك",
  "Alerts at 80% and 100%, extra billed at a price shown in advance":
    "تنبيهات عند 80% و100%، والزيادة بسعر يُعرض مسبقا",

  // Plans
  "{{plan:plans.count|Word}} plans, sized to your academy":
    "{{plan:plans.count|Word}} خطط على مقاس أكاديميتك",
  "Academy look and e-signatures.": "هوية الأكاديمية والتوقيع الإلكتروني.",
  "Adds white label, own email sender, payroll for {{plan:addon.payroll.business.included}} and the developer API.":
    "تضيف العلامة البيضاء ومرسل بريد خاصا ورواتب لـ{{plan:addon.payroll.business.included}} موظفا وواجهة المطوّرين البرمجية.",
  "Adds live streaming, premium support, guided onboarding and payroll for {{plan:addon.payroll.enterprise.included}}.":
    "تضيف البث المباشر والدعم المميز والإعداد بمرافقة فريقنا ورواتب لـ{{plan:addon.payroll.enterprise.included}} موظف.",
  "{{plan:trial.days}} days free, on Pro": "{{plan:trial.days}} يوما مجانا، على الخطة الاحترافية",
  "Set up with your own teams and times. After the trial the academy is read-only until you choose a plan.":
    "تُعدّ بفرقك ومواعيدك أنت. بعد التجربة تصبح الأكاديمية للقراءة فقط إلى أن تختار خطة.",
  "Card fee": "رسوم البطاقة",
  "Priority, phone": "أولوية، هاتف",
  "Named manager": "مدير حساب مخصص",
  "Apps included": "التطبيقات المشمولة",
  "{price} a month if billed yearly": "{price} في الشهر مع الفوترة السنوية",
  "{price} a month if billed monthly": "{price} في الشهر مع الفوترة الشهرية",
  "{{plan:enterprise.term_months}} months minimum, yearly price agreed":
    "{{plan:enterprise.term_months}} شهرا كحد أدنى، والسعر السنوي بالاتفاق",
  "No VAT charged. Also priced in SAR, QAR, KWD, BHD and OMR, each in its own currency.":
    "دون ضريبة القيمة المضافة. الأسعار متاحة أيضا بـ SAR وQAR وKWD وBHD وOMR، كل منها بعملته.",

  // Currencies
  "{code}, {name}": "{code}, {name}",
  Gulf: "الخليج",
  Elsewhere: "بقية العالم",
  "UAE dirhams": "الدرهم الإماراتي",
  "the UAE": "الإمارات",
  "Saudi riyals": "الريال السعودي",
  "Qatari riyals": "الريال القطري",
  "Kuwaiti dinars": "الدينار الكويتي",
  "Bahraini dinars": "الدينار البحريني",
  "Omani rials": "الريال العماني",
  "US dollar, everywhere else": "الدولار الأمريكي لباقي الدول",
  "US dollars": "الدولار الأمريكي",
  "Shown in {currency} because you are visiting from {country}.":
    "نعرض الأسعار بـ{currency} لأنك تزورنا من {country}.",
  "You are billed in the currency of the country your academy signs up in.":
    "تُحاسَب بعملة البلد الذي تسجّل فيه أكاديميتك.",

  // What every plan includes
  "The whole academy, from the first plan": "الأكاديمية كاملة، من الخطة الأولى",
  "A bigger plan gives you room to grow. It never unlocks safety or the apps families use.":
    "الخطة الأكبر تمنحك مساحة للنمو. أما السلامة وتطبيقات العائلات فلا تُقفل خلفها.",
  "Sessions, replies and a register that works with no signal and syncs later.":
    "الحصص والردود وسجل حضور يعمل بلا اتصال ويتزامن لاحقا.",
  "Pickup by code, the medical card for the on-duty coach, and the access log families read.":
    "الاستلام برمز، والبطاقة الطبية للمدرّب المناوب، وسجل الوصول الذي تطّلع عليه العائلات.",
  "Coach, family and athlete apps": "تطبيقات المدرّب والعائلة والرياضي",
  "One app on iPhone and Android, opened on what matters to each person.":
    "تطبيق واحد على آيفون وأندرويد، يفتح على ما يهم كل شخص.",
  "Online payments and invoices": "المدفوعات الإلكترونية والفواتير",
  "Card, Apple Pay and Google Pay, paid straight to your academy's Stripe account.":
    "بالبطاقة وApple Pay وGoogle Pay، وتصل مباشرة إلى حساب Stripe الخاص بأكاديميتك.",
  "A card shaped by each sport, and boards for sessions and tactics.":
    "بطاقة تتشكّل بحسب كل رياضة، ولوحات للحصص والتكتيك.",
  "Your academy website": "موقع أكاديميتك",
  "Built from your teams and times, with Powered by Academorix in the footer.":
    "يُبنى من فرقك ومواعيدك، مع عبارة Powered by أكاديموريكس في التذييل.",
  "Messages and notices": "الرسائل والإشعارات",
  "A guardian is copied on every thread between staff and an athlete under 18.":
    "يُضاف ولي الأمر في نسخة من كل محادثة بين الموظفين ورياضي دون 18 سنة.",
  "Monthly AI credits for answers with their sources and drafts you confirm.":
    "نقاط ذكاء اصطناعي شهرية لإجابات تُظهر مصادرها ومسودات تؤكدها أنت.",
  "Also on every plan: your crest and colours in the apps, e-signatures for consents and pickup permissions, memberships and payment plans, and reports.":
    "وفي كل خطة أيضا: شعارك وألوانك في التطبيقات، والتوقيع الإلكتروني للموافقات وتصاريح الاستلام، والعضويات وخطط الدفع، والتقارير.",

  // Never blocked
  "Never blocked": "لا إيقاف أبدا",
  "Grow past a plan without hitting a wall": "تجاوز حدود خطتك دون أن تصطدم بجدار",
  "Each plan comes with monthly allowances. Go over one and the academy keeps working: you are told at 80% and at 100%, and the extra is billed at a price shown in advance.":
    "لكل خطة حصص شهرية. وإن تجاوزت إحداها تستمر الأكاديمية في العمل: ننبّهك عند 80% وعند 100%، وتُحاسَب على الزيادة بسعر يُعرض لك مسبقا.",
  "Athletes are counted on the busiest day, free up to the cap plus {{plan:plans.tolerance_pct}}%":
    "يُحسب الرياضيون في أكثر الأيام ازدحاما، دون رسوم حتى الحد زائد {{plan:plans.tolerance_pct}}%",
  "Then {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} or {{amount:plan.enterprise.overage}} an athlete a month, by plan":
    "بعدها {{price:plan.starter.overage}} أو {{amount:plan.pro.overage}} أو {{amount:plan.business.overage}} أو {{amount:plan.enterprise.overage}} للرياضي في الشهر، حسب الخطة",
  "The card fee is a share of each family card payment, on top of the card provider's own fee":
    "رسوم البطاقة نسبة من كل دفعة بطاقة من العائلات، فوق رسوم مزوّد البطاقة نفسه",
  "Set your own spending cap: only optional use such as AI or video pauses":
    "حدّد سقف إنفاقك بنفسك: ولا يتوقف سوى الاستخدام الاختياري كالذكاء الاصطناعي والفيديو",
  "Packs of AI credits, video hours and messages for busy months":
    "باقات إضافية من نقاط الذكاء الاصطناعي وساعات الفيديو والرسائل للأشهر المزدحمة",
  "Billing and usage in the console: athletes, AI credits, SMS, storage and WhatsApp against the plan's allowances, with alerts at 80% and 100%.":
    "الفوترة والاستخدام في لوحة التحكم: الرياضيون ونقاط الذكاء الاصطناعي والرسائل النصية والتخزين وWhatsApp مقابل حصص الخطة، مع تنبيهات عند 80% و100%.",
  "Every meter against its allowance, with the price above it shown in advance.":
    "كل عدّاد مقابل حصته، وسعر ما يزيد عليها معروض مسبقا.",

  // Child safety
  "Child safety": "سلامة الأطفال",
  "Safety is never counted": "السلامة لا تُحتسب أبدا",
  "On every plan, safety is never metered and never locked, on any channel, even when an allowance runs out or a payment is late.":
    "في كل خطة، لا تُقاس السلامة ولا تُقفل، على أي قناة، حتى لو نفدت حصة أو تأخر دفع.",
  Registers: "سجلات الحضور",
  "Check-in and out": "تسجيل الوصول والمغادرة",
  "Emergency alerts": "تنبيهات الطوارئ",
  "The messages these send, by push, email or SMS, are never counted against an allowance.":
    "الرسائل التي ترسلها هذه الميزات، عبر الإشعارات أو البريد أو الرسائل النصية، لا تُحتسب أبدا من أي حصة.",

  // Enterprise
  "Enterprise starts at {{plan:enterprise.athletes}} athletes and {{plan:enterprise.academies|word}} academies under one organization, with a named manager and terms agreed with you.":
    "تبدأ خطة المؤسسات من {{plan:enterprise.athletes}} رياضي و{{plan:enterprise.academies|word}} أكاديميات تحت مؤسسة واحدة، مع مدير حساب مخصص وشروط نتفق عليها معك.",
  "{{plan:enterprise.academies|Word}} academies and unlimited branches, more by contract":
    "{{plan:enterprise.academies|Word}} أكاديميات وفروع بلا حدود، والمزيد بالتعاقد",
  "A named manager and a 4-hour response": "مدير حساب مخصص واستجابة خلال 4 ساعات",
  "Guided onboarding with your data imported": "إعداد بمرافقة فريقنا مع استيراد بياناتك",
  "A card fee of {{plan:enterprise.fee_pct}}% on family payments":
    "رسوم بطاقة {{plan:enterprise.fee_pct}}% على مدفوعات العائلات",
  "A {{plan:enterprise.term_months}}-month minimum term":
    "مدة دنيا {{plan:enterprise.term_months}} شهرا",
  "No VAT charged. The yearly price is agreed with you.":
    "دون ضريبة القيمة المضافة. السعر السنوي نتفق عليه معك.",
  "Compare every plan": "قارن بين كل الخطط",

  // Add-ons
  "Add only what you need": "أضف ما تحتاجه فقط",
  "Extras are add-ons, each priced once in Apps. Higher plans include more of them, so moving up is the better deal once you need several.":
    "الاختياريات إضافات لكل منها سعر واحد في Apps. والخطط الأعلى تشمل منها أكثر، فيصبح الانتقال إلى خطة أعلى أوفر متى احتجت عدة إضافات.",
  "Your console and family sign-up page at an address you own.":
    "لوحة التحكم وصفحة تسجيل العائلات على عنوان تملكه.",
  "No Powered by Academorix on your site, widgets, sign-in page and emails. Your own fonts.":
    "بلا عبارة Powered by أكاديموريكس في موقعك وأدواتك وصفحة الدخول والرسائل. وبخطوطك أنت.",
  "Your own app in the App Store and Google Play, with your name and icon.":
    "تطبيقك الخاص في App Store وGoogle Play، باسمك وأيقونتك.",
  "See every add-on and compare plans": "شاهد كل الإضافات وقارن الخطط",
  "{{price:addon.own_domain.starter}} a month": "{{price:addon.own_domain.starter}} في الشهر",
  "A priced add-on on every plan.": "إضافة بسعر محدد في كل خطة.",
  "Included on": "مشمولة في",
  "No plan includes it": "لا تشملها أي خطة",
  Needs: "تتطلب",
  "Any plan": "أي خطة",
  "{{price:addon.white_label.pro}} a month": "{{price:addon.white_label.pro}} في الشهر",
  "From Pro: no Powered by Academorix. Included on Business and Enterprise.":
    "من الخطة الاحترافية: بلا Powered by أكاديموريكس. ومشمولة في خطتي الأعمال والمؤسسات.",
  "Business, Enterprise": "الأعمال، المؤسسات",
  "Pro or higher": "الاحترافية أو أعلى",
  // An add-on off sale (the Ads connector, CTO 28 Nov): no price and nothing to buy.
  "Not on sale yet": "غير معروضة للبيع بعد",
  "{{price:addon.branded_app.business}} a month": "{{price:addon.branded_app.business}} في الشهر",
  "From Business, billed yearly, plus {{price:addon.branded_app.business.setup}} to set up.":
    "من خطة الأعمال، بفوترة سنوية، مع {{price:addon.branded_app.business.setup}} للإعداد.",
  "{{price:addon.branded_app.business}} a month on Business, {{amount:addon.branded_app.enterprise}} on Enterprise, billed yearly":
    "{{price:addon.branded_app.business}} في الشهر على خطة الأعمال، و{{amount:addon.branded_app.enterprise}} على المؤسسات، بفوترة سنوية",
  "Set-up": "الإعداد",
  "{{price:addon.branded_app.business.setup}} once":
    "{{price:addon.branded_app.business.setup}} مرة واحدة",
  "Business or higher": "الأعمال أو أعلى",

  // Currencies band
  "Your currency": "عملتك",
  "Every plan in every Gulf currency": "كل خطة بكل عملات الخليج",
  "The same plans in the UAE, Saudi Arabia, Qatar, Kuwait, Bahrain and Oman, each priced in its own currency, never converted on the day. Everywhere else pays in US dollars.":
    "الخطط نفسها في الإمارات والسعودية وقطر والكويت والبحرين وسلطنة عمان، لكل بلد سعره بعملته، دون تحويل في يوم الدفع. وفي باقي الدول يكون الدفع بالدولار الأمريكي.",
  "{price} yearly": "{price} في السنة",
  "from {price}": "ابتداءً من {price}",
  // The word before a price ("from AED 3,299.00 a month"): isolated from the price in the component.
  from: "ابتداءً من",
  "Shown above": "معروضة أعلاه",
  "yearly price agreed": "السعر السنوي بالاتفاق",
  "Monthly prices; yearly billing charges {{plan:plans.annual_months|word}} months for twelve":
    "الأسعار شهرية؛ والفوترة السنوية تحتسب {{plan:plans.annual_months|word}} أشهر عن اثني عشر",
  "No VAT charged on Academorix plans": "لا نحتسب ضريبة القيمة المضافة على خطط أكاديموريكس",
  "Dinar and rial prices show three decimals, as they are charged":
    "أسعار الدينار والريال تظهر بثلاث خانات عشرية كما تُحاسَب",

  // Founding offer
  "{months} months free on {plan} for founding academies":
    "{months} شهرا مجانا على {plan} للأكاديميات المؤسسة",
  "The first {places} academies to sign up are founding academies, with {months} months of {plan} free and no card. Then the list price of {{price:founding.founding_2026.list}} a month: we ask for a card {noticeDays} days before the first charge. No VAT charged.":
    "أول {places} أكاديميات تسجّل تكون أكاديميات مؤسسة، مع {months} شهرا مجانا على {plan} ودون بطاقة. ثم سعر القائمة {{price:founding.founding_2026.list}} شهريا: نطلب بطاقة قبل {noticeDays} يوما من أول تحصيل. دون ضريبة القيمة المضافة.",
  "Free for {months} months from the day you create your academy":
    "مجانا لمدة {months} شهرا من يوم إنشاء أكاديميتك",
  "No card to start, and none until the first charge":
    "دون بطاقة للبدء، ولا حاجة إليها حتى أول تحصيل",
  "Automatic while places remain, with no closing date":
    "تلقائي ما دامت هناك مقاعد متاحة، دون تاريخ إغلاق",
  "Apply to be a founding academy": "قدّم طلبك لتكون أكاديمية مؤسِّسة",
  "Read the plain terms": "اقرأ الشروط بوضوح",
  "{months}": "{months}",
  "months free": "شهرا مجانا",
  "Then {{price:founding.founding_2026.list}} a month, with {noticeDays} days' notice. No VAT charged.":
    "ثم {{price:founding.founding_2026.list}} شهريا، بإشعار قبل {noticeDays} يوما. دون ضريبة القيمة المضافة.",
  Joining: "الانضمام",
  "Sign up, no card": "بالتسجيل، دون بطاقة",

  // Questions
  "Before you choose": "قبل أن تختار",
  "No VAT is charged on Academorix plans. What families pay you shows VAT where it applies, in the app and on every invoice.":
    "لا تُحتسب ضريبة القيمة المضافة على خطط أكاديموريكس. أما ما تدفعه العائلات لك فتظهر فيه الضريبة حيث تنطبق، في التطبيق وعلى كل فاتورة.",
  "What happens after the free trial?": "ماذا يحدث بعد التجربة المجانية؟",
  "The trial runs for {{plan:trial.days}} days on Pro, with no card. We remind you on day {{plan:trial.reminder_1}} and day {{plan:trial.reminder_2}}. If you don't choose a plan, the academy turns read-only: nothing is deleted, and safety features keep working.":
    "تستمر التجربة {{plan:trial.days}} يوما على الخطة الاحترافية، دون بطاقة. نذكّرك في اليوم {{plan:trial.reminder_1}} واليوم {{plan:trial.reminder_2}}. وإن لم تختر خطة تتحول الأكاديمية إلى القراءة فقط: لا يُحذف شيء، وتبقى ميزات السلامة تعمل.",
  "What if we pass our plan's athletes?": "ماذا لو تجاوزنا عدد رياضيي خطتنا؟",
  "The academy keeps working. Athletes are counted on the busiest day of the month, and up to {{plan:plans.tolerance_pct}}% above your plan's athletes is free. Past that, each athlete costs {{price:plan.starter.overage}}, {{amount:plan.pro.overage}}, {{amount:plan.business.overage}} or {{amount:plan.enterprise.overage}} a month, by plan. The free trial stops at {{plan:pro.athletes}} athletes, so you choose a plan to add more.":
    "تستمر الأكاديمية في العمل. يُحسب الرياضيون في أكثر أيام الشهر ازدحاما، وما يصل إلى {{plan:plans.tolerance_pct}}% فوق عدد رياضيي خطتك مجاني. وبعد ذلك يكلّف كل رياضي {{price:plan.starter.overage}} أو {{amount:plan.pro.overage}} أو {{amount:plan.business.overage}} أو {{amount:plan.enterprise.overage}} في الشهر، حسب الخطة. وتتوقف التجربة المجانية عند {{plan:pro.athletes}} رياضي، فتختار خطة لإضافة المزيد.",
  "Is VAT included?": "هل ضريبة القيمة المضافة مشمولة؟",
  "No VAT charged: Figentra Technologies FZ-LLC is not registered for VAT, so no Academorix price, plan or add-on carries VAT. What families pay your academy follows your academy's own VAT status, shown in the app and on every invoice.":
    "لا نحتسب الضريبة: شركة Figentra Technologies FZ-LLC غير مسجّلة في ضريبة القيمة المضافة، ولذلك لا يتضمن أي سعر أو خطة أو إضافة من أكاديموريكس ضريبة. وما تدفعه العائلات لأكاديميتك يتبع وضع أكاديميتك الضريبي، ويظهر في التطبيق وعلى كل فاتورة.",
  "Can we change plan later?": "هل يمكننا تغيير الخطة لاحقا؟",
  "What is the card fee on family payments?": "ما رسوم البطاقة على مدفوعات العائلات؟",
  "Which currencies can we pay in?": "بأي عملات يمكننا الدفع؟",
  "Academies are billed in their local currency in the UAE (AED), Saudi Arabia (SAR), Qatar (QAR), Kuwait (KWD), Bahrain (BHD) and Oman (OMR), and elsewhere in US dollars (USD). Each currency has its own prices, set in advance and never converted on the day.":
    "تُحاسَب الأكاديميات بعملتها المحلية في الإمارات (AED) والسعودية (SAR) وقطر (QAR) والكويت (KWD) والبحرين (BHD) وسلطنة عمان (OMR)، وبالدولار الأمريكي (USD) في باقي الدول. لكل عملة أسعارها المحددة مسبقا ولا تُحوَّل في يوم الدفع.",
  "Tell us your sports, branches and size. We set up a practice academy with them and show you what you would pay.":
    "أخبرنا برياضاتك وفروعك وحجمك. نجهّز لك أكاديمية تجريبية بها ونريك ما ستدفعه.",
  "Own domain {{price:addon.own_domain.starter}} a month, on every plan. No VAT on Academorix prices.":
    "النطاق الخاص {{price:addon.own_domain.starter}} في الشهر، في كل خطة. ولا ضريبة قيمة مضافة على أسعار أكاديموريكس.",

  // Add-ons and plans compared
  "Add-ons and plans compared": "مقارنة الإضافات والخطط",
  "Every Academorix add-on with one price, the same on this page, in the console and on your invoice. Estimate your month and compare every plan. No VAT charged.":
    "كل إضافة من أكاديموريكس بسعر واحد، هو نفسه في هذه الصفحة وفي لوحة التحكم وعلى فاتورتك. قدّر شهرك وقارن بين كل الخطط. دون ضريبة القيمة المضافة.",
  Breadcrumb: "مسار التنقل",
  "Every extra, one honest price": "كل إضافة، بسعر واحد صريح",
  "Hidden extras are how a cheap plan gets expensive. Plans differ by size. Everything else is an add-on with a single price, the same on this page, in the console and on your invoice, and higher plans include more of them.":
    "الرسوم الخفية هي ما يجعل الخطة الرخيصة غالية. خططنا تختلف بالحجم فقط، وكل شيء آخر إضافة بسعر واحد، هو نفسه في هذه الصفحة وفي لوحة التحكم وعلى فاتورتك، والخطط الأعلى تشمل منها أكثر.",
  "Bought in Apps, in the console": "تُشترى من Apps في لوحة التحكم",
  "{{currency}}, no VAT charged": "{{currency}}، دون ضريبة القيمة المضافة",
  "How add-ons are bought": "كيف تُشترى الإضافات",
  "The Apps shelf in the console: add-on tiles with switches, own domain, payroll and video analysis on, and a price line of the add-ons on Pro a month.":
    "رف Apps في لوحة التحكم: بطاقات الإضافات بمفاتيح تشغيل، والنطاق الخاص والرواتب وتحليل الفيديو مفعّلة، وسطر يعرض سعر الإضافات على الخطة الاحترافية في الشهر.",
  "Payroll and WPS switched on": "الرواتب وWPS مفعّلة",
  "{{price:addon.payroll.pro}} a month, on your next invoice":
    "{{price:addon.payroll.pro}} في الشهر، في فاتورتك القادمة",
  "Emails come from an address at your domain instead of via Academorix.":
    "تصل الرسائل من عنوان على نطاقك بدل أن تمرّ عبر أكاديموريكس.",
  "Messages to families from your academy's own number.":
    "رسائل إلى العائلات من رقم أكاديميتك نفسه.",
  "SMS sender name": "اسم مرسل الرسائل النصية",
  "Texts show your academy's name instead of a number, through your own provider account.":
    "تظهر الرسائل باسم أكاديميتك بدل رقم، عبر حساب مزوّد الخدمة الخاص بك.",
  "Coming: match and training footage turned into numbers your coaches approve.":
    "قريباً: مقاطع المباريات والتدريبات تتحول إلى أرقام يعتمدها مدرّبوك.",
  "Payslips and the WPS salary file each month, with bank details masked.":
    "قسائم الرواتب وملف رواتب WPS كل شهر، مع إخفاء البيانات المصرفية.",
  "Consents, pickup permissions and forms signed in the family app.":
    "الموافقات وتصاريح الاستلام والنماذج توقَّع داخل تطبيق العائلة.",
  "Keys and webhooks to connect your own systems.": "مفاتيح وwebhooks لربط أنظمتك الخاصة.",
  "Matches streamed to families in the app, with replays.":
    "بثّ المباريات للعائلات داخل التطبيق، مع الإعادة.",
  "Trial bookings reported to your ad accounts, for adults who said yes.":
    "تُرسل حجوزات التجربة إلى حساباتك الإعلانية، للبالغين الذين وافقوا.",
  "Order a check for a coach or staff member from their profile and keep the outcome with their credentials.":
    "اطلب فحص خلفية لمدرّب أو موظف من ملفه واحفظ النتيجة مع اعتماداته.",
  "Coming: stylised player portraits and props for cards and posts, made only from a photo a guardian has agreed to share.":
    "قريباً: صور لاعبين مرسومة بأسلوب فني ولوازم للبطاقات والمنشورات، تُصنع فقط من صورة وافق ولي الأمر على مشاركتها.",
  "Coming: a kit and equipment shop for your families, with products, sizes and orders paid in the app.":
    "قريباً: متجر أزياء ومعدات لعائلاتك، بمنتجات ومقاسات وطلبات تُدفع داخل التطبيق.",
  Workforce: "فريق العمل",
  "Coming: staff tasks and checklists and the duty rota, in one place for your team.":
    "قريباً: مهام الموظفين وقوائم المراجعة وجدول المناوبات، في مكان واحد لفريقك.",
  "Add-ons are bought in Apps, in the console. Prices in {{currency}}, no VAT charged.":
    "تُشترى الإضافات من Apps في لوحة التحكم. الأسعار بـ {{currency}}، دون ضريبة القيمة المضافة.",
  "{{price:addon.email_sender.starter}} a month": "{{price:addon.email_sender.starter}} في الشهر",
  "{{price:addon.whatsapp_number.starter}} on Starter, {{amount:addon.whatsapp_number.pro}} on Pro":
    "{{price:addon.whatsapp_number.starter}} على خطة البداية، و{{amount:addon.whatsapp_number.pro}} على الاحترافية",
  "{{price:addon.whatsapp_number.starter.setup}} once":
    "{{price:addon.whatsapp_number.starter.setup}} مرة واحدة",
  "Free to connect": "الربط مجاني",
  "Billed by": "تصدر الفاتورة من",
  "Your Unifonic or Twilio account": "حسابك في Unifonic أو Twilio",
  Allowance: "الحصة",
  "{{plan:starter.video_hours}}, {{plan:pro.video_hours}}, {{plan:business.video_hours}} or {{plan:enterprise.video_hours}} footage hours a month, by plan":
    "{{plan:starter.video_hours}} أو {{plan:pro.video_hours}} أو {{plan:business.video_hours}} أو {{plan:enterprise.video_hours}} ساعة تسجيل في الشهر، حسب الخطة",
  Then: "ثم",
  "{{price:meter.video.footage_minutes}} an hour, or {{plan:pack.video_10h.hours}} hours for {{price:pack.video_10h}}":
    "{{price:meter.video.footage_minutes}} للساعة، أو {{plan:pack.video_10h.hours}} ساعات بـ {{price:pack.video_10h}}",
  "{{price:addon.payroll.starter}} on Starter, {{amount:addon.payroll.pro}} on Pro, with {{plan:addon.payroll.starter.included}} employees":
    "{{price:addon.payroll.starter}} على خطة البداية، و{{amount:addon.payroll.pro}} على الاحترافية، لـ{{plan:addon.payroll.starter.included}} موظفين",
  "{{price:addon.payroll.starter.unit}} an employee a month":
    "{{price:addon.payroll.starter.unit}} للموظف في الشهر",
  "Business for {{plan:addon.payroll.business.included}}, Enterprise for {{plan:addon.payroll.enterprise.included}}":
    "الأعمال لـ{{plan:addon.payroll.business.included}} موظفا، والمؤسسات لـ{{plan:addon.payroll.enterprise.included}}",
  "Fair use": "الاستخدام العادل",
  "{{plan:addon.developer_api.business.included}} requests on Business, {{plan:addon.developer_api.enterprise.included}} on Enterprise":
    "{{plan:addon.developer_api.business.included}} طلب على الأعمال، و{{plan:addon.developer_api.enterprise.included}} على المؤسسات",
  "{{price:meter.api.requests}} per {{plan:meter.api.requests.per}}":
    "{{price:meter.api.requests}} لكل {{plan:meter.api.requests.per}}",
  "{{price:addon.live_streaming.pro}} on Pro, {{amount:addon.live_streaming.business}} on Business":
    "{{price:addon.live_streaming.pro}} على الاحترافية، و{{amount:addon.live_streaming.business}} على الأعمال",
  "{{price:addon.ads_connector.pro}} on Pro, {{amount:addon.ads_connector.business}} on Business":
    "{{price:addon.ads_connector.pro}} على الاحترافية، و{{amount:addon.ads_connector.business}} على الأعمال",
  "{{price:addon.background_checks.starter.unit}} a check":
    "{{price:addon.background_checks.starter.unit}} للفحص الواحد",
  Billed: "الفوترة",
  "Per check, no monthly fee": "لكل فحص، بلا رسم شهري",
  "A guardian's yes for every child": "موافقة ولي الأمر لكل طفل",

  // Best price
  "Best price": "أفضل سعر",
  "Stacking never beats moving up": "تكديس الإضافات لا يكلّفك أكثر من خطة أعلى",
  "On Starter and Pro, your bill never passes what the next plan would cost for the same month. The difference comes off as a best-price adjustment.":
    "في خطتي البداية والاحترافية، لا تتجاوز فاتورتك أبدا ما ستكلّفه الخطة التالية للشهر نفسه. ويُخصم الفرق كتسوية أفضل سعر.",
  "An example month on Pro": "شهر نموذجي على الخطة الاحترافية",
  "Pro plan": "الخطة الاحترافية",

  "White label, own email sender, extra branch and 2 staff logins":
    "علامة بيضاء، ومرسل بريد خاص، وفرع إضافي، وحسابا دخول للموظفين",

  "Payroll and WPS for 19 employees": "الرواتب وWPS لـ19 موظفا",

  "Use above the allowances": "الاستخدام فوق الحصص",

  Subtotal: "المجموع الفرعي",

  "Best-price adjustment: Business would bill {{price:example.next}}":
    "تسوية أفضل سعر: ستكون فاتورة خطة الأعمال {{price:example.next}}",

  "You pay": "تدفع",

  "At 85% of the step up, the console shows what Business would include for the difference.":
    "عند وصولك إلى 85% من كلفة الانتقال، تعرض لوحة التحكم ما ستشمله خطة الأعمال مقابل الفرق.",

  // Estimator
  "Move the sliders to your size and pick your add-ons. We choose the lowest-cost plan that fits, counting extra athletes where that costs less than moving up a plan.":
    "حرّك المؤشرات إلى حجمك واختر إضافاتك. نختار أقل الخطط كلفة التي تناسبك، ونحتسب الرياضيين الزائدين حيث يكون ذلك أرخص من الانتقال إلى خطة أعلى.",
  "Estimate only, before card processing fees. Your quote is confirmed on the demo call.":
    "تقدير فقط، قبل رسوم معالجة البطاقات. يُؤكَّد عرض السعر في مكالمة العرض التوضيحي.",
  "More than {{plan:business.branches}} branches is an Enterprise plan. We price it with you, based on your branches, programmes and rollout.":
    "أكثر من {{plan:business.branches}} فروع يعني خطة المؤسسات. نحدد سعرها معك بحسب فروعك وبرامجك وخطة الإطلاق.",
  Fewer: "أقل",
  "Best fit": "الأنسب",
  "a month, no VAT charged": "في الشهر، دون ضريبة القيمة المضافة",
  "{plan} plan, {athletes} of {included} athletes": "خطة {plan}، {athletes} من {included} رياضي",
  "About {price} an athlete.": "نحو {price} للرياضي.",
  "Card fee on family payments {fee}.": "رسوم البطاقة على مدفوعات العائلات {fee}.",
  "{plan} would cost {price} for the same academy.": "ستكلّف {plan} مبلغ {price} للأكاديمية نفسها.",
  "Add-on prices are set in UAE dirhams, Saudi riyals and US dollars. Choose one of them to add add-ons.":
    "أسعار الإضافات محددة بالدرهم الإماراتي والريال السعودي والدولار الأمريكي. اختر إحدى هذه العملات لتضيف الإضافات.",
  own_domain: "own_domain",

  // Comparison table
  VAT: "ضريبة القيمة المضافة",
  "None charged": "لا شيء يُحتسب",
  "A month, no VAT charged": "في الشهر، دون ضريبة القيمة المضافة",
  Compare: "قارن",
  "Price, no VAT charged": "السعر، دون ضريبة القيمة المضافة",
  "A month": "في الشهر",
  "A month, billed yearly": "في الشهر، بفوترة سنوية",
  "Minimum term": "المدة الدنيا",
  "Agreed with you": "بالاتفاق معك",
  "{count} months": "{count} شهرا",
  "No VAT charged. Open a group to see its rows.":
    "دون ضريبة القيمة المضافة. افتح مجموعة لترى صفوفها.",
  "Branded store app, billed yearly": "تطبيق متجر بعلامتك، بفوترة سنوية",
  "Never counted": "لا يُحتسب أبدا",
  "Included for {{plan:addon.payroll.business.included}}":
    "مشمول لـ{{plan:addon.payroll.business.included}}",
  "Included for {{plan:addon.payroll.enterprise.included}}":
    "مشمول لـ{{plan:addon.payroll.enterprise.included}}",
  "Needs Pro": "تتطلب الاحترافية",
  "Needs Business": "تتطلب الأعمال",
  "Monthly and yearly": "شهري وسنوي",
  "Athletes, academies, branches, staff": "الرياضيون والأكاديميات والفروع والموظفون",
  "Allowances each month": "الحصص الشهرية",
  "AI credits, storage, video, messages": "نقاط الذكاء الاصطناعي والتخزين والفيديو والرسائل",
  "Schedule, safety, apps, payments, website": "الجدول والسلامة والتطبيقات والمدفوعات والموقع",
  "Add-ons: included, or their price a month": "الإضافات: مشمولة، أو سعرها في الشهر",
  "Included, or their price a month": "مشمولة، أو سعرها في الشهر",
  "Fees and support": "الرسوم والدعم",
  "Card fee and how we help": "رسوم البطاقة وكيف ندعمك",
  "Athletes, on the busiest day": "الرياضيون، في أكثر الأيام ازدحاما",
  "Each athlete above the cap plus {{plan:plans.tolerance_pct}}%":
    "كل رياضي فوق الحد زائد {{plan:plans.tolerance_pct}}%",

  "AI credits": "نقاط الذكاء الاصطناعي",
  "{{plan:starter.storage_gb}} GB": "{{plan:starter.storage_gb}} GB",
  "{{plan:pro.storage_gb}} GB": "{{plan:pro.storage_gb}} GB",
  "{{plan:business.storage_gb}} GB": "{{plan:business.storage_gb}} GB",
  "{{plan:enterprise.storage_gb}} GB": "{{plan:enterprise.storage_gb}} GB",
  "Video analysis, footage hours": "تحليل الفيديو، ساعات التسجيل",
  "SMS segments": "أجزاء الرسائل النصية",
  "WhatsApp messages": "رسائل WhatsApp",
  "Bulk and marketing email": "البريد الجماعي والتسويقي",
  "Child safety and its messages": "سلامة الأطفال ورسائلها",
  "Schedule, attendance and the offline register": "الجدول والحضور وسجل الحضور دون اتصال",
  "Guardian safety, pickup and the family access log":
    "حماية أولياء الأمور والاستلام وسجل وصول العائلات",
  "Online payments, invoices and memberships": "المدفوعات الإلكترونية والفواتير والعضويات",
  "Academy website, look and e-signatures": "موقع الأكاديمية وهويتها والتوقيع الإلكتروني",

  "{{price:addon.payroll.starter}} for {{plan:addon.payroll.starter.included}}":
    "{{price:addon.payroll.starter}} لـ{{plan:addon.payroll.starter.included}} موظفين",
  "{{price:addon.payroll.pro}} for {{plan:addon.payroll.pro.included}}":
    "{{price:addon.payroll.pro}} لـ{{plan:addon.payroll.pro.included}} موظفين",

  "Background check, each": "فحص الخلفية، للفحص الواحد",

  "Price shown at checkout, on every plan": "السعر يظهر عند الدفع، في كل خطة",

  "Premium support, 4-hour response": "دعم مميز، استجابة خلال 4 ساعات",

  "Guided onboarding, once": "إعداد بمرافقة فريقنا، مرة واحدة",

  "Card fee on family payments": "رسوم البطاقة على مدفوعات العائلات",
  "Email, 2 working days": "بريد إلكتروني، خلال يومي عمل",
  "Chat, 1 working day": "محادثة، خلال يوم عمل",
  "Priority, same day": "أولوية، في اليوم نفسه",
  "No VAT is charged on Academorix prices. Usage above an allowance is billed monthly at the price shown in the console. The card fee is on top of the card provider's own fee.":
    "لا تُحتسب ضريبة القيمة المضافة على أسعار أكاديموريكس. ويُحاسَب الاستخدام الذي يتجاوز الحصة شهريا بالسعر المعروض في لوحة التحكم. ورسوم البطاقة فوق رسوم مزوّد البطاقة نفسه.",
  "Not sure which plan fits?": "لست متأكدا أي خطة تناسبك؟",
  "Tell us your sports, branches and size. We set up a practice academy and show you the plan and add-ons you would pay for.":
    "أخبرنا برياضاتك وفروعك وحجمك. نجهّز أكاديمية تجريبية ونريك الخطة والإضافات التي ستدفع مقابلها.",
  "How it works": "كيف يعمل",
  "How {name} works": "كيف تعمل {name}",
  "The address console.elitesports.ae in a browser address bar with a lock, marked Verified":
    "العنوان console.elitesports.ae في شريط عنوان المتصفح مع قفل، وعليه علامة «تم التوثيق»",
  "Sign-in and family sign-up open at your address": "الدخول وتسجيل العائلات يفتحان على عنوانك",
  "A sign-in card with the academy crest and name and no Powered by line":
    "بطاقة دخول بشعار الأكاديمية واسمها وبلا سطر Powered by",
  "A phone home-screen row of three app icons; the middle one is the academy crest with Elite Sports Academy under it":
    "صف من ثلاث أيقونات تطبيقات على شاشة الهاتف الرئيسية؛ الوسطى هي شعار الأكاديمية وتحتها Elite Sports Academy",
  "An email header from Elite Sports Academy, hello@elitesports.ae, subject Term 2 timetable":
    "ترويسة بريد من Elite Sports Academy، hello@elitesports.ae، والموضوع جدول الفصل الثاني",
  "A WhatsApp message from Elite Sports Academy with a business tick: Session moved to 17:30":
    "رسالة واتساب من Elite Sports Academy مع علامة حساب تجاري: نُقلت الحصة إلى 17:30",
  "Session moved to 17:30": "نُقلت الحصة إلى 17:30",
  "A text message preview whose sender reads ELITESPORT":
    "معاينة رسالة نصية يظهر فيها المرسل ELITESPORT",
  "Text message": "رسالة نصية",
  "A clip frame with a pitch, three tracked dots and a Sprints 14 chip":
    "إطار مقطع فيه ملعب وثلاث نقاط متتبَّعة وشارة «انطلاقات 14»",
  "Sprints 14": "انطلاقات 14",
  "Two payslip rows with masked bank details such as AE07 •••• 3456 and a WPS file ready status":
    "صفّان من كشوف الرواتب بتفاصيل بنكية مخفية مثل AE07 •••• 3456 وحالة «ملف WPS جاهز»",
  "AED 4,200.00": "AED 4,200.00",
  "AE07 •••• 8841": "AE07 •••• 8841",
  "AED 3,650.00": "AED 3,650.00",
  "2 payslips": "كشفا راتب",
  "A signature line with a drawn signature and the words Signed 14 Nov, 16:32":
    "سطر توقيع عليه توقيع مرسوم وعبارة «وُقّع 14 نوفمبر، 16:32»",
  "Pickup permission, guardian": "إذن الاستلام، ولي الأمر",
  "Signed 14 Nov, 16:32": "وُقّع 14 نوفمبر، 16:32",
  "A three-line code block: a GET request, an authorization line and a 200 status":
    "كتلة شيفرة من ثلاثة أسطر: طلب GET وسطر تفويض وحالة 200",
  "/v1/sessions?date=today": "/v1/sessions?date=today",
  "Authorization: Bearer ••••••••": "Authorization: Bearer ••••••••",
  "200 OK  4 sessions": "200 OK  4 sessions",
  "A video tile with a Live status and a viewer count chip, 42 watching":
    "مربع فيديو بحالة «مباشر» وشارة عدد المشاهدين، 42 يشاهدون",
  "42 watching": "42 يشاهدون",
  "A Trial booked row flowing to two connector chips, Meta and Google, sent with consent":
    "صف «حُجزت تجربة» ينتقل إلى شارتَي ربط، Meta وGoogle، ويُرسل بموافقة",
  "Sent with consent": "أُرسل بموافقة",
  "A staff row with the status Clear, valid to Nov 2027 and the last four of a reference":
    "صف موظف بحالة «سليم» وصالح حتى نوفمبر 2027 وآخر أربعة أرقام من المرجع",
  "Ref •••• 4821": "المرجع •••• 4821",
  "Clear, valid to Nov 2027": "سليم، صالح حتى نوفمبر 2027",
  "A small reel frame with a caption bar and an Export button":
    "إطار ريل صغير فيه شريط تعليق وزر «تصدير»",
  "Week 6 reel": "ريل الأسبوع 6",
  "Portrait, 0:12": "عمودي، 0:12",
  "A product tile for a training top in sizes 6 to 13 and a basket with a count of 2":
    "مربع منتج لقميص تدريب بمقاسات من 6 إلى 13 وسلة فيها قطعتان",
  "Basket, 2 items": "السلة، قطعتان",
  "A staff checklist with two tasks done and one waiting, and the person on duty":
    "قائمة مهام للموظفين فيها مهمتان منجزتان وواحدة قيد الانتظار، مع اسم المناوب",
  "Open the hall": "افتح الصالة",
  "Set out the cones": "رتّب المخاريط",
  "Lock up": "أغلق المكان",
  "On duty: Mariam Saleh": "المناوب: Mariam Saleh",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "A bill you can read first": "تقرؤها",
  "Every extra, one honest price": "سعر واحد صريح",
};
