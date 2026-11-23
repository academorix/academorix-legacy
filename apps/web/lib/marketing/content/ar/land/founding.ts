/**
 * Arabic for the "founding" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  // Meta
  "Be one of our first 10 academies: 12 months free on Pro, by invitation. Then the Pro list price, with 30 days' notice before the first charge.":
    "كن من أول 10 أكاديميات: 12 شهرا مجانا على الخطة الاحترافية، بدعوة. ثم سعر القائمة للخطة الاحترافية، بإشعار قبل 30 يوما من أول تحصيل.",

  // Hero
  "Be one of our first {places} academies": "كن واحدة من أول {places} أكاديميات",
  "Run your academy on Academorix from the start, with {months} months of the {plan} plan free.":
    "أدِر أكاديميتك على Academorix من البداية، مع {months} شهرا مجانا على خطة {plan}.",
  "{places} places": "{places} مقاعد",
  "{months} months of {plan} free, with nothing charged until then":
    "{months} شهرا مجانا على {plan}، دون أي رسوم حتى انتهائها",
  "Then the {plan} list price, with {noticeDays} days' notice before the first charge":
    "ثم سعر القائمة لخطة {plan}، بإشعار قبل {noticeDays} يوما من أول تحصيل",
  "At most {places} academies, by invitation only": "{places} أكاديميات على الأكثر، بدعوة فقط",
  "Compare the plans": "قارن الخطط",
  "months free on {plan}": "شهرا مجانا على {plan}",
  "Then {list} a month, no VAT charged": "ثم {list} شهريا، دون ضريبة القيمة المضافة",
  "Free for": "مجانا لمدة",
  "{months} months from the day you create your academy": "{months} شهرا من يوم إنشاء أكاديميتك",
  "{list} a month, monthly or yearly": "{list} شهريا، بفوترة شهرية أو سنوية",
  Notice: "الإشعار",
  "{noticeDays} days before the first charge": "قبل {noticeDays} يوما من أول تحصيل",
  "By invitation only": "بدعوة فقط",
  "{left} of {places} places left": "بقي {left} من {places} مقاعد",
  "Counted by our system": "يحسبها نظامنا",
  "Starts with the {trialDays}-day free trial. No card needed.":
    "تبدأ بتجربة مجانية لمدة {trialDays} يوما. لا حاجة إلى بطاقة.",
  "Evening session": "حصة مسائية",
  "Swim school lanes": "مسارات مدرسة السباحة",
  "Indoor court": "ملعب مغطى",
  "Academies like yours": "أكاديميات مثل أكاديميتك",

  // Closed states
  Closed: "مغلق",
  "All {places} founding places are taken": "اكتملت المقاعد التأسيسية الـ{places}",
  "Thank you to the academies that joined. Applications are closed, and {plan} is at its list price of {list} a month.":
    "شكرا للأكاديميات التي انضمت. أُغلق التقديم، وخطة {plan} الآن بسعر القائمة {list} شهريا.",
  "Already invited?": "وصلتك دعوة؟",
  "An invitation you received before the places ran out still works. Create your academy from it as usual.":
    "الدعوة التي وصلتك قبل اكتمال المقاعد تبقى سارية. أنشئ أكاديميتك منها كالمعتاد.",
  "Founding academies keep their {months} free months in full.":
    "تحتفظ الأكاديميات المؤسسة بأشهرها المجانية الـ{months} كاملة.",

  // Announcement bar and pricing callout
  Founding: "تأسيسي",
  "Founding academies: {months} months free on {plan}, by invitation.":
    "الأكاديميات المؤسسة: {months} شهرا مجانا على {plan}، بدعوة.",
  "{left} places left.": "بقي {left} من المقاعد.",
  "See the offer": "شاهد العرض",
  Announcement: "إعلان",
  "Dismiss the founding academies announcement": "إخفاء إعلان الأكاديميات المؤسسة",
  "{months} months free on {plan}": "{months} شهرا مجانا على {plan}",
  "By invitation, then the list price with {noticeDays} days' notice.":
    "بدعوة، ثم سعر القائمة بإشعار قبل {noticeDays} يوما.",

  // What you get
  "What you get": "ما تحصل عليه",
  "What founding academies get": "ما تحصل عليه الأكاديميات المؤسسة",
  "Only what we can promise today. Nothing here depends on features still to come.":
    "فقط ما نستطيع الوعد به اليوم. لا شيء هنا يعتمد على ميزات لم تصدر بعد.",
  "{months} months of {plan} free": "{plan} مجانا لمدة {months} شهرا",
  "Nothing is charged during the free months. Then {plan} is at its list price of {list} a month. No VAT charged.":
    "لا تُحصَّل أي رسوم خلال الأشهر المجانية. ثم تكون {plan} بسعر القائمة {list} شهريا. دون ضريبة القيمة المضافة.",
  "The whole {plan} plan": "خطة {plan} كاملة",
  "{athletes} athletes, {branches} branches, {staff} staff logins, {credits} AI credits a month, {storage} GB of storage and chat support.":
    "{athletes} رياضي و{branches} فروع و{staff} حسابات للموظفين و{credits} نقطة ذكاء اصطناعي شهريا و{storage} جيجابايت تخزين ودعم بالمحادثة.",
  "A personal invitation": "دعوة شخصية",
  "Our team sends your academy its own invitation with the offer already on it. No code to type.":
    "يرسل فريقنا إلى أكاديميتك دعوة خاصة بها والعرض مضاف إليها. لا حاجة إلى إدخال رمز.",
  "{trialDays} days to try it first": "{trialDays} يوما لتجربته أولا",
  "Start with the free trial and no card. You add a card when you subscribe, and the first charge comes only after your free months.":
    "ابدأ بالتجربة المجانية دون بطاقة. تضيف بطاقة عند اشتراكك، ولا يأتي أول تحصيل إلا بعد أشهرك المجانية.",
  "Then monthly or yearly": "ثم شهريا أو سنويا",
  "After the free months, {plan} is billed at its list price in your currency, monthly or yearly. Yearly billing keeps its {freeMonths} months free.":
    "بعد الأشهر المجانية، تُحاسب {plan} بسعر القائمة بعملتك، شهريا أو سنويا. وتحتفظ الفوترة السنوية بأشهرها المجانية الـ{freeMonths}.",
  "Your data in the UAE": "بياناتك في الإمارات",
  "Your academy's records, files and backups are stored in the UAE, like every academy's.":
    "سجلات أكاديميتك وملفاتها ونسخها الاحتياطية تُحفظ في الإمارات، مثل كل الأكاديميات.",
  "The plan step in set-up: Pro with your founding offer, 12 months free before the first charge":
    "خطوة اختيار الخطة في الإعداد: خطة Pro مع عرضك التأسيسي، 12 شهرا مجانا قبل أول تحصيل",
  "Your invitation carries the offer, so the plan step shows your free months before you pay anything.":
    "دعوتك تحمل العرض، فتعرض خطوة اختيار الخطة أشهرك المجانية قبل أن تدفع أي شيء.",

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
  "from the day you create your academy with your invitation.": "من يوم إنشاء أكاديميتك بدعوتك.",
  "After {months} months": "بعد {months} شهرا",
  "{plan} moves to its list price of {list} a month.": "تنتقل {plan} إلى سعر القائمة {list} شهريا.",
  "No VAT charged. We email you {noticeDays} days before the first charge, so you can change plan or cancel first.":
    "دون ضريبة القيمة المضافة. نراسلك قبل {noticeDays} يوما من أول تحصيل، لتتمكن من تغيير الخطة أو الإلغاء أولا.",
  "Monthly or yearly.": "شهريا أو سنويا.",
  "You choose after the free months. Yearly billing keeps its {freeMonths} months free.":
    "تختار بعد الأشهر المجانية. وتحتفظ الفوترة السنوية بأشهرها المجانية الـ{freeMonths}.",
  Plan: "الخطة",
  "The offer covers {plan} only.": "يشمل العرض {plan} فقط.",
  "Starter, Business and Enterprise stay at their list prices.":
    "تبقى Starter وBusiness وEnterprise بأسعار القائمة.",
  "At most {places} academies.": "{places} أكاديميات على الأكثر.",
  "Open invitations count as places until they are used.":
    "تُحتسب الدعوات المفتوحة مقاعد إلى أن تُستخدم.",
  "Closing date": "تاريخ الإغلاق",
  "None.": "لا يوجد.",
  "We send invitations while places remain.": "نرسل الدعوات ما دامت هناك مقاعد متاحة.",
  "How to join": "كيف تنضم",
  "By invitation only.": "بدعوة فقط.",
  "Apply below. If there is a place, we send your invitation by email.":
    "قدّم طلبك أدناه. إن توفر مقعد، نرسل دعوتك بالبريد الإلكتروني.",

  // Apply
  Apply: "قدّم طلبك",
  "Tell us about your academy. It takes two minutes, and applying commits you to nothing.":
    "حدثنا عن أكاديميتك. يستغرق الأمر دقيقتين، والتقديم لا يلزمك بشيء.",
  "Someone from the team reads your application.": "يقرأ أحد أفراد الفريق طلبك.",
  "If there is a place, we email you an invitation with the founding offer on it.":
    "إن توفر مقعد، نرسل إليك دعوة عليها العرض التأسيسي.",
  "You create your academy from the invitation and start the {trialDays}-day free trial.":
    "تنشئ أكاديميتك من الدعوة وتبدأ التجربة المجانية لمدة {trialDays} يوما.",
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
    "يجوز لـ Academorix التواصل معي بشأن العرض التأسيسي. لا نشرات بريدية ما لم أطلبها.",
  "We need your permission to contact you about the founding offer.":
    "نحتاج إلى إذنك للتواصل معك بشأن العرض التأسيسي.",
  "Send application": "أرسل الطلب",
  "You will get an email with your reference.": "ستصلك رسالة بريد إلكتروني برقم مرجعك.",
  "Your application reaches our team as a request in our own system, stored in the UAE. We use it only to reply about the founding offer. Read the {link}.":
    "يصل طلبك إلى فريقنا كطلب في نظامنا الخاص، ويُحفظ في الإمارات. نستخدمه فقط للرد بشأن العرض التأسيسي. اقرأ {link}.",
  "Application received": "استلمنا الطلب",
  "Reference {ref}": "المرجع {ref}",
  "Thanks, we have your application": "شكرا، وصلنا طلبك",
  "We sent a copy to {email}. If there is a place, your invitation comes from the same address.":
    "أرسلنا نسخة إلى {email}. إن توفر مقعد، تصلك الدعوة من العنوان نفسه.",

  // Questions
  "Before you apply": "قبل أن تقدّم طلبك",
  "Something else?": "سؤال آخر؟",
  "What happens after the {months} months?": "ماذا يحدث بعد الأشهر الـ{months}؟",
  "Your academy moves to {plan} at its list price of {list} a month. We email you {noticeDays} days before the first charge, so you can change plan or cancel before then.":
    "تنتقل أكاديميتك إلى {plan} بسعر القائمة {list} شهريا. نراسلك قبل {noticeDays} يوما من أول تحصيل، لتتمكن من تغيير الخطة أو الإلغاء قبل ذلك.",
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
  "Then applications close and this page says so. If your application is still open when that happens, we tell you by email. {plan} stays at its list price, and every plan still starts with the {trialDays}-day free trial.":
    "عندها يُغلق التقديم وتذكر هذه الصفحة ذلك. وإن كان طلبك مفتوحا حينها، نخبرك بالبريد الإلكتروني. تبقى {plan} بسعر القائمة، وتبدأ كل خطة بتجربة مجانية لمدة {trialDays} يوما.",
  "Do I need a card to start?": "هل أحتاج إلى بطاقة للبدء؟",
  "No. You start with the {trialDays}-day free trial and no card. You add a card when you subscribe, and nothing is charged until your free months end.":
    "لا. تبدأ بتجربة مجانية لمدة {trialDays} يوما ودون بطاقة. تضيف بطاقة عند الاشتراك، ولا تُحصَّل أي رسوم حتى تنتهي أشهرك المجانية.",

  // Demo band
  "Rather see it first?": "تفضّل أن تراه أولا؟",
  "Book a 30-minute demo with our team. If you would like a founding place, say so on the call.":
    "احجز عرضا توضيحيا لمدة 30 دقيقة مع فريقنا. وإن رغبت في مقعد تأسيسي، أخبرنا بذلك أثناء المكالمة.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Be one of our first {places} academies": "أكاديميات",
  "All {places} founding places are taken": "اكتملت",
  "Apply to be a founding academy": "أكاديمية",
  "Thanks, we have your application": "طلبك",
};
