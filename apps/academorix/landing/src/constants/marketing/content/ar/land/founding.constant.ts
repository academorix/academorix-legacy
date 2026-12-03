/**
 * Arabic for the "founding" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Meta
  "Be one of our first {{plan:founding.founding_2026.max_grants}} academies: {{plan:founding.founding_2026.lock_months}} months free on Pro, no card needed. Then the Pro list price; we ask for a card {{plan:founding.founding_2026.notice_days}} days before the first charge.":
    "كن من أول {{plan:founding.founding_2026.max_grants}} أكاديميات: {{plan:founding.founding_2026.lock_months}} شهرا مجانا على خطة Pro، دون بطاقة. ثم سعر القائمة لخطة Pro؛ نطلب بطاقة قبل {{plan:founding.founding_2026.notice_days}} يوما من أول تحصيل.",

  // Hero
  "Be one of our first {places} academies": "كن واحدة من أول {places} أكاديميات",
  "Run your academy on Academorix from the start, with {months} months of the {plan} plan free.":
    "أدِر أكاديميتك على أكاديموريكس من البداية، مع {months} شهرا مجانا على خطة {plan}.",
  "{places} places": "{places} مقاعد",
  "{months} months of {plan} free, with nothing charged until then":
    "{months} شهرا مجانا على {plan}، دون أي رسوم حتى انتهائها",
  "Then the {plan} list price, with {noticeDays} days' notice before the first charge":
    "ثم سعر القائمة لخطة {plan}، بإشعار قبل {noticeDays} يوما من أول تحصيل",
  "At most {places} academies: the first to sign up": "{places} أكاديميات على الأكثر: أول من يسجّل",
  "Compare the plans": "قارن الخطط",
  "months free on {plan}": "شهرا مجانا على {plan}",
  "Then {list} a month, excluding VAT": "ثم {list} شهريا، غير شامل ضريبة القيمة المضافة",
  "Free for": "مجانا لمدة",
  "{months} months from the day you create your academy": "{months} شهرا من يوم إنشاء أكاديميتك",
  "{list} a month, monthly or yearly": "{list} شهريا، بفوترة شهرية أو سنوية",
  Notice: "الإشعار",
  "{noticeDays} days before the first charge": "قبل {noticeDays} يوما من أول تحصيل",
  "Sign up, no card needed": "سجّل، دون بطاقة",
  "{left} of {places} places left": "بقي {left} من {places} مقاعد",
  "Counted by our system": "يحسبها نظامنا",
  "No card needed. We ask for one {noticeDays} days before the first charge.":
    "لا حاجة إلى بطاقة. نطلبها قبل {noticeDays} يوما من أول تحصيل.",
  "Evening session": "حصة مسائية",
  "Swim school lanes": "مسارات مدرسة السباحة",
  "Indoor court": "ملعب مغطى",
  "Academies like yours": "أكاديميات مثل أكاديميتك",

  // Closed states
  Closed: "مغلق",
  "All {places} founding places are taken": "اكتملت المقاعد التأسيسية الـ{places}",
  "Thank you to the academies that joined. New academies start with the free trial, and {plan} is at its list price of {list} a month.":
    "شكرا للأكاديميات التي انضمت. تبدأ الأكاديميات الجديدة بالتجربة المجانية، وخطة {plan} الآن بسعر القائمة {list} شهريا.",
  "Already invited?": "وصلتك دعوة؟",
  "An invitation you received before the places ran out still works. Create your academy from it as usual.":
    "الدعوة التي وصلتك قبل اكتمال المقاعد تبقى سارية. أنشئ أكاديميتك منها كالمعتاد.",
  "Founding academies keep their {months} free months in full.":
    "تحتفظ الأكاديميات المؤسسة بأشهرها المجانية الـ{months} كاملة.",

  // Announcement bar and pricing callout
  Founding: "تأسيسي",
  "Founding academies: {months} months free on {plan}, no card needed.":
    "الأكاديميات المؤسسة: {months} شهرا مجانا على {plan}، دون بطاقة.",
  "{left} places left.": "بقي {left} من المقاعد.",
  "See the offer": "شاهد العرض",
  Announcement: "إعلان",
  "Dismiss the founding academies announcement": "إخفاء إعلان الأكاديميات المؤسسة",
  "{months} months free on {plan}": "{months} شهرا مجانا على {plan}",
  "No card needed, then the list price with {noticeDays} days' notice.":
    "دون بطاقة، ثم سعر القائمة بإشعار قبل {noticeDays} يوما.",

  // What you get
  "What you get": "ما تحصل عليه",
  "What founding academies get": "ما تحصل عليه الأكاديميات المؤسسة",
  "Only what we can promise today. Nothing here depends on features still to come.":
    "فقط ما نستطيع الوعد به اليوم. لا شيء هنا يعتمد على ميزات لم تصدر بعد.",
  "{months} months of {plan} free": "{plan} مجانا لمدة {months} شهرا",
  "Nothing is charged during the free months. Then {plan} is at its list price of {list} a month. Prices exclude VAT.":
    "لا تُحصَّل أي رسوم خلال الأشهر المجانية. ثم تكون {plan} بسعر القائمة {list} شهريا. الأسعار لا تشمل ضريبة القيمة المضافة.",
  "The whole {plan} plan": "خطة {plan} كاملة",
  "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.":
    "{athletes} رياضي و{branches} فروع و{staff} حسابات للموظفين و{credits} نقطة ذكاء اصطناعي شهريا و{storage} جيجابايت تخزين ودعم بالمحادثة.",
  "No card to start": "دون بطاقة للبدء",
  "Create your academy and, while places remain, it is a founding academy at once. No invitation, no code to type.":
    "أنشئ أكاديميتك، وما دامت هناك مقاعد متاحة تصبح أكاديمية مؤسسة فورا. دون دعوة ودون إدخال رمز.",
  "A card only before the first charge": "بطاقة قبل أول تحصيل فقط",
  "We ask for a card {noticeDays} days before your free months end. Without one, nothing is charged: the academy turns read-only until you choose a plan.":
    "نطلب بطاقة قبل {noticeDays} يوما من انتهاء أشهرك المجانية. ومن دونها لا يُحصَّل أي شيء: تصبح الأكاديمية للقراءة فقط إلى أن تختار خطة.",
  "Then monthly or yearly": "ثم شهريا أو سنويا",
  "After the free months, {plan} is billed at its list price in your currency, monthly or yearly. Yearly billing keeps its {freeMonths} months free.":
    "بعد الأشهر المجانية، تُحاسب {plan} بسعر القائمة بعملتك، شهريا أو سنويا. وتحتفظ الفوترة السنوية بأشهرها المجانية الـ{freeMonths}.",
  "Your data in Milan, Italy": "بياناتك في ميلانو، إيطاليا",
  "The plan step in set-up: Pro with your founding offer, {{plan:founding.founding_2026.lock_months}} months free before the first charge":
    "خطوة اختيار الخطة في الإعداد: خطة Pro مع عرضك التأسيسي، {{plan:founding.founding_2026.lock_months}} شهرا مجانا قبل أول تحصيل",
  "The plan step shows your free months as soon as you create your academy, before you pay anything.":
    "تعرض خطوة اختيار الخطة أشهرك المجانية فور إنشاء أكاديميتك، قبل أن تدفع أي شيء.",

  // Terms
  "The plain terms": "الشروط بوضوح",
  "No small print": "بلا بنود صغيرة",
  "Everything that applies to the founding offer, in one list. It is the same list our system enforces.":
    "كل ما ينطبق على العرض التأسيسي في قائمة واحدة. وهي القائمة نفسها التي يطبّقها نظامنا.",
  "Free.": "مجانا.",
  "Nothing is charged for the {plan} plan during the free months.":
    "لا تُحصَّل أي رسوم على خطة {plan} خلال الأشهر المجانية.",
  "How long": "المدة",
  "{months} months": "{months} شهرا",
  "from the day you create your academy.": "من يوم إنشاء أكاديميتك.",
  "After {months} months": "بعد {months} شهرا",
  "{plan} moves to its list price of {list} a month.": "تنتقل {plan} إلى سعر القائمة {list} شهريا.",
  "Prices exclude VAT. We ask for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only.":
    "الأسعار لا تشمل ضريبة القيمة المضافة. نطلب بطاقة قبل {noticeDays} يوما من أول تحصيل. ومن دونها لا يُحصَّل أي شيء وتصبح الأكاديمية للقراءة فقط.",
  "Monthly or yearly.": "شهريا أو سنويا.",
  "You choose after the free months. Yearly billing keeps its {freeMonths} months free.":
    "تختار بعد الأشهر المجانية. وتحتفظ الفوترة السنوية بأشهرها المجانية الـ{freeMonths}.",
  Plan: "الخطة",
  "The offer covers {plan} only.": "يشمل العرض {plan} فقط.",
  "Starter, Business and Enterprise stay at their list prices.":
    "تبقى Starter وBusiness وEnterprise بأسعار القائمة.",
  "At most {places} academies.": "{places} أكاديميات على الأكثر.",
  "The first academies to sign up take them. Open invitations from our team count as places too.":
    "تذهب إلى أول الأكاديميات التي تسجّل. وتُحتسب الدعوات المفتوحة من فريقنا مقاعد أيضا.",
  "Closing date": "تاريخ الإغلاق",
  "None.": "لا يوجد.",
  "New academies are founding academies while places remain.":
    "تكون الأكاديميات الجديدة مؤسسة ما دامت هناك مقاعد متاحة.",
  "How to join": "كيف تنضم",
  "Sign up.": "سجّل.",
  "Create your academy with no card. While places remain, it is a founding academy at once.":
    "أنشئ أكاديميتك دون بطاقة. وما دامت هناك مقاعد متاحة، تصبح أكاديمية مؤسسة فورا.",

  // Apply
  Apply: "قدّم طلبك",
  "Tell us about your academy. It takes two minutes, and applying commits you to nothing.":
    "حدثنا عن أكاديميتك. يستغرق الأمر دقيقتين، والتقديم لا يلزمك بشيء.",
  "Someone from the team reads your application.": "يقرأ أحد أفراد الفريق طلبك.",
  "If there is a place, we email you an invitation with the founding offer on it.":
    "إن توفر مقعد، نرسل إليك دعوة عليها العرض التأسيسي.",
  "You create your academy from the invitation, with no card.":
    "تنشئ أكاديميتك من الدعوة، دون بطاقة.",
  "Your {months} free months start the day you create your academy.":
    "تبدأ أشهرك المجانية الـ{months} من يوم إنشاء أكاديميتك.",
  "If the places run out before we reply, we tell you by email.":
    "إن اكتملت المقاعد قبل أن نرد عليك، نخبرك بالبريد الإلكتروني.",
  "{left} of {places} places left.": "بقي {left} من {places} مقاعد.",
  "Not ready to apply?": "لست جاهزا للتقديم؟",
  "Athletes today": "عدد الرياضيين اليوم",
  "What do you use today?": "ماذا تستخدم اليوم؟",
  "Spreadsheets and messaging apps": "جداول البيانات وتطبيقات المراسلة",
  "Another academy system": "نظام آخر للأكاديميات",
  "Nothing yet, we are opening": "لا شيء بعد، نحن في طور الافتتاح",
  "Why now?": "لماذا الآن؟",
  "For example: opening a second branch in January": "مثلا: افتتاح فرع ثان في يناير",
  "Up to {max} characters.": "حتى {max} حرف.",
  "(optional)": "(اختياري)",
  "Academorix may contact me about the founding offer. No newsletters unless I ask.":
    "يجوز لأكاديموريكس التواصل معي بشأن العرض التأسيسي. لا نشرات بريدية ما لم أطلبها.",
  "We need your permission to contact you about the founding offer.":
    "نحتاج إلى إذنك للتواصل معك بشأن العرض التأسيسي.",
  "Send application": "أرسل الطلب",
  "You will get an email with your reference.": "ستصلك رسالة بريد إلكتروني برقم مرجعك.",
  "Your application reaches our team as a request in our own system, hosted on Amazon Web Services in Milan, Italy. We use it only to reply about the founding offer. Read the {link}.":
    "يصل طلبك إلى فريقنا كطلب في نظامنا الخاص، ويُستضاف على Amazon Web Services في ميلانو، إيطاليا. نستخدمه فقط للرد بشأن العرض التأسيسي. اقرأ {link}.",
  "Application received": "استلمنا الطلب",
  "Reference {ref}": "المرجع {ref}",
  "Thanks, we have your application": "شكرا، وصلنا طلبك",
  "We sent a copy to {email}. If there is a place, your invitation comes from the same address.":
    "أرسلنا نسخة إلى {email}. إن توفر مقعد، تصلك الدعوة من العنوان نفسه.",

  // Questions
  "Before you apply": "قبل أن تقدّم طلبك",
  "Something else?": "سؤال آخر؟",
  "What happens after the {months} months?": "ماذا يحدث بعد الأشهر الـ{months}؟",
  "Your academy moves to {plan} at its list price of {list} a month. We ask you for a card {noticeDays} days before the first charge. Without one, nothing is charged and the academy turns read-only until you choose a plan.":
    "تنتقل أكاديميتك إلى {plan} بسعر القائمة {list} شهريا. نطلب منك بطاقة قبل {noticeDays} يوما من أول تحصيل. ومن دونها لا يُحصَّل أي شيء وتصبح الأكاديمية للقراءة فقط إلى أن تختار خطة.",
  "Can I pay yearly?": "هل أستطيع الدفع سنويا؟",
  "Yes, after the free months. You choose monthly or yearly billing at the list price, and yearly billing keeps its {freeMonths} months free.":
    "نعم، بعد الأشهر المجانية. تختار الفوترة الشهرية أو السنوية بسعر القائمة، وتحتفظ الفوترة السنوية بأشهرها المجانية الـ{freeMonths}.",
  "Does the offer cover another plan?": "هل يشمل العرض خطة أخرى؟",
  "No. The free months are for {plan} only. Starter, Business and Enterprise stay at their list prices, and the offer applies only while you are on {plan} within your {months} months.":
    "لا. الأشهر المجانية لخطة {plan} فقط. تبقى Starter وBusiness وEnterprise بأسعار القائمة، ولا يسري العرض إلا ما دمت على {plan} خلال أشهرك الـ{months}.",
  "We bill in another currency. Does the offer apply?": "نحاسب بعملة أخرى. هل ينطبق العرض؟",
  "Yes. The free months are the same in every currency we bill. After them, {plan} is charged at its list price in your currency.":
    "نعم. الأشهر المجانية نفسها في كل عملة نحاسب بها. وبعدها تُحاسب {plan} بسعر القائمة بعملتك.",
  "What if all {places} places are taken?": "ماذا لو اكتملت المقاعد الـ{places}؟",
  "Then this page says so, and new academies start with the {trialDays}-day free trial at the list price. Founding academies keep their free months in full.":
    "عندها تذكر هذه الصفحة ذلك، وتبدأ الأكاديميات الجديدة بتجربة مجانية لمدة {trialDays} يوما بسعر القائمة. وتحتفظ الأكاديميات المؤسسة بأشهرها المجانية كاملة.",
  "Do I need a card to start?": "هل أحتاج إلى بطاقة للبدء؟",
  "No. Your academy is a founding academy from the day you create it, with no card. We ask for one {noticeDays} days before the first charge.":
    "لا. تكون أكاديميتك مؤسسة من يوم إنشائها، دون بطاقة. نطلب بطاقة قبل {noticeDays} يوما من أول تحصيل.",

  "Start as a founding academy": "ابدأ كأكاديمية مؤسسة",

  // Demo band
  "Rather see it first?": "تفضّل أن تراه أولا؟",
  "Book a 30-minute demo with our team, or create your academy now: while places remain, it is a founding academy.":
    "احجز عرضا توضيحيا لمدة 30 دقيقة مع فريقنا، أو أنشئ أكاديميتك الآن: ما دامت هناك مقاعد متاحة تكون أكاديمية مؤسسة.",
  "Your academy's records, files and backups are hosted on Amazon Web Services in Milan, Italy, like every academy's. We give academies at least 14 days' written notice before a planned move to another location, naming the location and the date. If an outage or the impairment of a region forces a move, we tell them in writing within 72 hours after the move starts, naming the location and the reason.":
    "تُستضاف سجلات أكاديميتك وملفاتها ونسخها الاحتياطية على Amazon Web Services في ميلانو، إيطاليا، مثل كل الأكاديميات. نُرسل إلى الأكاديميات إشعاراً كتابياً قبل ١٤ يوماً على الأقل من أي نقل مخطّط له إلى موقع آخر، نذكر فيه الموقع والتاريخ. وإذا فرض انقطاعٌ أو خللٌ في إحدى المناطق نقلَ البيانات، نُبلغها كتابياً خلال ٧٢ ساعة من بدء النقل، مع ذكر الموقع والسبب.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Be one of our first {places} academies": "أكاديميات",
  "All {places} founding places are taken": "اكتملت",
  "Apply to be a founding academy": "أكاديمية",
  "Thanks, we have your application": "طلبك",
};
