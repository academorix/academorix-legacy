/**
 * Arabic for the "company" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
import { ABOUT_PARAGRAPH, ABOUT_PARAGRAPH_AR } from "../../about-paragraph";
import { REGISTRY_SPORT_COUNT } from "../../sport-counts";
import { DATA_LOCATION } from "@academorix/domain/company-facts";

const DL_EN = DATA_LOCATION.en;
const DL_AR = DATA_LOCATION.ar;

/** The title of the About facts' sport count: "10 رياضات" (the registry's count, Arabic number agreement). */
function arSports(n: number): string {
  if (n === 1) return "رياضة واحدة";
  if (n === 2) return "رياضتان";
  return n % 100 >= 3 && n % 100 <= 10 ? `${n} رياضات` : `${n} رياضة`;
}

export const STRINGS: Record<string, string> = {
  "Hosted in Doha, Qatar": "مستضافة في الدوحة، قطر",
  "Our mission, and the Academorix team by role": "مهمتنا، وفريق Academorix حسب الدور",
  "Our mission": "مهمتنا",
  Founder: "المؤسس",
  "Product and design": "المنتج والتصميم",
  Engineering: "الهندسة",
  "Academy onboarding": "تهيئة الأكاديميات",
  "Based in the UAE": "مقرّنا في الإمارات",
  "English, Arabic, Russian": "الإنجليزية والعربية والروسية",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices. We think the people responsible for children's sport deserve software made for exactly that.":
    "تُدار الأكاديميات اليوم بجداول بيانات ومجموعات دردشة وروابط دفع متفرقة. وينجح ذلك إلى أن يحدث الخطأ: طفل لم يُستلم في موعده، أو ملاحظة طبية ضاعت، أو فصل كامل من الفواتير غير المدفوعة. نؤمن بأن من يتحمّل مسؤولية رياضة الأطفال يستحق برنامجاً صُمّم لهذا الغرض تحديداً.",
  "Building with our first academies in the Gulf": "نبني المنصة مع أولى أكاديمياتنا في الخليج",
  "In English, Arabic and Russian from day one, with prices in UAE dirhams, Saudi riyals or US dollars.":
    "بالإنجليزية والعربية والروسية منذ اليوم الأول، وبأسعار بالدرهم الإماراتي أو الريال السعودي أو الدولار الأمريكي.",
  "United Arab Emirates, Saudi Arabia, across the Gulf":
    "الإمارات العربية المتحدة والسعودية وعموم الخليج",
  "Where our first academies train.": "حيث تتدرّب أولى أكاديمياتنا.",
  "The app, the console and this site, right to left in Arabic.":
    "التطبيق ولوحة التحكم وهذا الموقع، من اليمين إلى اليسار بالعربية.",
  "AED, SAR or USD": "AED أو SAR أو USD",
  "Family invoices follow each academy's own VAT status.":
    "فواتير العائلات تتبع وضع ضريبة القيمة المضافة لكل أكاديمية.",
  "Records, files and backups. AI processing in the EU or US is the one exception.":
    "السجلات والملفات والنسخ الاحتياطية. والاستثناء الوحيد هو معالجة الذكاء الاصطناعي في الاتحاد الأوروبي أو الولايات المتحدة.",
  "The platform speaks each sport's language, its sessions, squads, scores and cards, without special-case code.":
    "تتحدث المنصة لغة كل رياضة: حصصها وفرقها ونتائجها وبطاقاتها، دون أي استثناءات برمجية.",
  "Academies subscribe. Guardians and athletes use the app free of charge, in English, Arabic or Russian.":
    "الأكاديميات هي التي تشترك. وأولياء الأمور والرياضيون يستخدمون التطبيق مجاناً، بالإنجليزية أو العربية أو الروسية.",
  "The team": "الفريق",
  "The people behind it": "الناس وراء المنتج",
  "A small team building the product, onboarding academies and answering families' questions.":
    "فريق صغير يبني المنتج ويهيّئ الأكاديميات ويجيب عن أسئلة العائلات.",
  "Sets the direction and still runs demos with academy owners.":
    "يحدّد الاتجاه، ولا يزال يقدّم العروض بنفسه لأصحاب الأكاديميات.",
  "Turns a job at the touchline into a screen that takes seconds.":
    "يحوّل مهمة عند خط الملعب إلى شاشة تُنجَز في ثوانٍ.",
  "Builds the console, the apps and the safety checks behind them.":
    "يبني لوحة التحكم والتطبيقات وفحوصات السلامة التي تقف وراءها.",
  "Imports your families and sets up your first branch with you.":
    "يستورد عائلاتك ويجهّز معك فرعك الأول.",
  "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf. Personal data is hosted on Google Cloud in Doha, Qatar.":
    "أكاديميات في الإمارات العربية المتحدة والسعودية وعموم الخليج. والبيانات الشخصية مستضافة على Google Cloud في الدوحة، قطر.",
  Russian: "Русский",
  Places: "المناطق",
  "Questions about Academorix, a partnership or your data: write to us and a person replies.":
    "أسئلة عن Academorix أو عن شراكة أو عن بياناتك: اكتب لنا ويردّ عليك شخص حقيقي.",
  General: "عام",
  "Legal and data": "الشؤون القانونية والبيانات",
  "All the ways to reach us": "كل طرق التواصل معنا",
  "We care about craft, accessibility and getting the details right for families. Every role we open is posted here with its description, location and salary range.":
    "نهتم بإتقان الصنعة وسهولة الوصول وبأن تكون التفاصيل صحيحة للعائلات. كل وظيفة نفتحها تُنشر هنا مع وصفها وموقعها ونطاق راتبها.",
  "No open roles right now": "لا توجد وظائف مفتوحة حالياً",
  "Tell us about yourself": "عرّفنا بنفسك",
  "We read every message.": "نقرأ كل رسالة.",
  "See open roles": "شاهد الوظائف المفتوحة",
  "Our first academies shape what we build next. See it with your own squads in a demo, or start a 15-day free trial.":
    "أكاديمياتنا الأولى ترسم ما نبنيه لاحقاً. شاهد المنصة بفرقك أنت في عرض تجريبي، أو ابدأ تجربة مجانية لمدة 15 يوماً.",
  "Choose the route that fits. We'll get you to the right person, and a person replies.":
    "اختر المسار المناسب. سنوصلك إلى الشخص الصحيح، وسيردّ عليك شخص حقيقي.",
  "Write to us": "اكتب لنا",
  "We reply within one working day": "نردّ خلال يوم عمل واحد",
  "Khalid Al Mansoori": "خالد المنصوري",
  "khalid@elitesports.example": "khalid@elitesports.example",
  "I am asking about": "سؤالي عن",
  "Help for academies": "مساعدة للأكاديميات",
  "Press and partners": "الصحافة والشركاء",
  "We run football and swimming across two branches. Can we see the family billing?":
    "ندير كرة القدم والسباحة في فرعين. هل يمكننا الاطلاع على فوترة العائلات؟",
  "Send message": "أرسل الرسالة",
  "Or write to {email}": "أو اكتب إلى {email}",
  "Message sent": "تم إرسال الرسالة",
  "Thank you. A person replies to {email} within one working day.":
    "شكراً لك. سيردّ عليك شخص على {email} خلال يوم عمل واحد.",
  "Choose what you are asking about.": "اختر موضوع سؤالك.",
  "Write a few words so we know how to help.": "اكتب بضع كلمات لنعرف كيف نساعدك.",
  "Ways to reach us": "طرق التواصل معنا",
  "Single academies, multi-branch groups, schools and Enterprise plans. We show you the product with your own sports.":
    "أكاديميات مستقلة ومجموعات متعددة الفروع ومدارس وخطط المؤسسات. نعرض لك المنتج بالرياضات التي تقدّمها أنت.",
  "Already on Academorix? Search the help centre, or ask from the console's Help menu and we reply there.":
    "تستخدم Academorix بالفعل؟ ابحث في مركز المساعدة، أو اسأل من قائمة المساعدة في لوحة التحكم وسنردّ عليك هناك.",
  "Your academy is your first stop for sessions, payments and pickups. The help centre covers the app itself.":
    "أكاديميتك هي أول جهة تسألها عن الحصص والمدفوعات والاستلام. ومركز المساعدة يغطي التطبيق نفسه.",
  "DPA requests, sub-processors, data residency and requests about your own data.":
    "طلبات اتفاقية معالجة البيانات، والمعالجون الفرعيون، وموقع تخزين البيانات، والطلبات المتعلقة ببياناتك الشخصية.",
  "A concern about a child goes to their academy's designated safeguarding lead. We explain how it reaches them.":
    "أي قلق بشأن طفل يصل إلى مسؤول الحماية المعيّن في أكاديميته. ونشرح لك كيف يصل إليه.",
  "If a child is in danger now, call your local emergency number first.":
    "إذا كان طفل في خطر الآن، فاتصل أولاً برقم الطوارئ المحلي.",
  "How concerns are handled": "كيف نتعامل مع المخاوف",
  "Interviews, partnerships and pictures of the product for articles.":
    "المقابلات والشراكات وصور المنتج للمقالات.",
  "Quick questions": "أسئلة سريعة",
  "Questions about the product, plans or how something works, answered from our public pages, with links to where each answer comes from. It never sees your academy's data.":
    "أسئلة عن المنتج أو الخطط أو طريقة عمل أي ميزة، تُجاب من صفحاتنا العامة مع روابط إلى مصدر كل إجابة. ولا يطّلع أبداً على بيانات أكاديميتك.",
  "Ask a question": "اطرح سؤالاً",
  "Health or safeguarding questions get a fixed answer that points you to the right person.":
    "أسئلة الصحة أو حماية الأطفال لها إجابة ثابتة توجّهك إلى الشخص المناسب.",
  'The help chat, "Questions about Academorix", answering "Do families pay for the app?": no, academies subscribe and guardians and athletes use the app free of charge, in English, Arabic or Russian. The answer is marked as written by Academorix AI from our public pages.':
    "محادثة المساعدة «أسئلة عن Academorix» وهي تجيب عن سؤال «هل تدفع العائلات مقابل التطبيق؟»: لا، الأكاديميات هي التي تشترك، وأولياء الأمور والرياضيون يستخدمون التطبيق مجاناً بالإنجليزية أو العربية أو الروسية. والإجابة موسومة بأنها كتبها ذكاء Academorix الاصطناعي من صفحاتنا العامة.",
  "Where we work": "أين نعمل",
  "Academies in the United Arab Emirates, Saudi Arabia and across the Gulf, in English, Arabic and Russian.":
    "أكاديميات في الإمارات العربية المتحدة والسعودية وعموم الخليج، بالإنجليزية والعربية والروسية.",
  [`${DL_EN.long} ${DL_EN.processing}`]: `${DL_AR.long} ${DL_AR.processing}`,
  "Academorix is a brand of Figentra Technologies FZ-LLC, United Arab Emirates.":
    "Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، الإمارات العربية المتحدة.",
  "About us": "من نحن",
  "We care about craft, accessibility and getting the details right for families. Small team, one product, in English, Arabic and Russian.":
    "نهتم بإتقان الصنعة وسهولة الوصول وبأن تكون التفاصيل صحيحة للعائلات. فريق صغير ومنتج واحد، بالإنجليزية والعربية والروسية.",
  "What we value at Academorix: children's safety, three languages, craft and accessibility":
    "ما نقدّره في Academorix: سلامة الأطفال، وثلاث لغات، وإتقان الصنعة، وسهولة الوصول",
  "What we value": "ما نقدّره",
  "Children's safety first": "سلامة الأطفال أولاً",
  "Every role works under our safeguarding and privacy rules from week one.":
    "كل وظيفة تعمل بموجب قواعد حماية الأطفال والخصوصية لدينا منذ الأسبوع الأول.",
  "Three languages": "ثلاث لغات",
  "Everything we ship works in English, Arabic and Russian, right to left included.":
    "كل ما نطلقه يعمل بالإنجليزية والعربية والروسية، بما فيه الكتابة من اليمين إلى اليسار.",
  Craft: "إتقان الصنعة",
  "We get the details right, from the register at the poolside to the receipt.":
    "نضبط التفاصيل، من سجل الحضور بجانب المسبح إلى الإيصال.",
  "Accessible by default": "سهل الوصول افتراضياً",
  "Labels, contrast and focus order are checked on every screen.":
    "نتحقق من التسميات والتباين وترتيب التركيز في كل شاشة.",
  "Open roles": "الوظائف المفتوحة",
  "{count} roles open now": "{count} وظائف مفتوحة الآن",
  "Every role shows its location and salary range. Apply on the role's page; you hear from a person within five working days.":
    "كل وظيفة تعرض موقعها ونطاق راتبها. قدّم طلبك من صفحة الوظيفة، وسيتواصل معك شخص خلال خمسة أيام عمل.",
  "All teams": "كل الفرق",
  "Show roles for": "اعرض الوظائف في",
  "{min} to {max} a month": "من {min} إلى {max} شهرياً",
  "Updated 14 Nov 2026. Salaries are before tax, paid monthly in UAE dirhams, with UAE visa and health cover for the role holder and family.":
    "حُدّث في 14 نوفمبر 2026. الرواتب قبل الضريبة وتُدفع شهرياً بالدرهم الإماراتي، مع تأشيرة إماراتية وتأمين صحي لشاغل الوظيفة وعائلته.",
  "No roles open right now": "لا توجد وظائف مفتوحة حالياً",
  "Every role we open is posted here with its description, location and salary range. Until one fits, tell us about yourself through the contact page. We read every message.":
    "كل وظيفة نفتحها تُنشر هنا مع وصفها وموقعها ونطاق راتبها. وإلى أن تظهر وظيفة تناسبك، عرّفنا بنفسك عبر صفحة التواصل. نقرأ كل رسالة.",
  "Checked 14 Nov 2026.": "روجع في 14 نوفمبر 2026.",
  "How we hire": "كيف نوظّف",
  "Three conversations and a paid task": "ثلاث محادثات ومهمة مدفوعة",
  "The same steps for every role, so you know what comes next.":
    "الخطوات نفسها لكل وظيفة، لتعرف ما التالي.",
  "A first call, 30 minutes.": "مكالمة أولى، 30 دقيقة.",
  "What you want to work on, and what the role really is.":
    "ما الذي تريد العمل عليه، وما حقيقة الوظيفة.",
  "A paid task, half a day.": "مهمة مدفوعة، نصف يوم.",
  "Real work on a fictional academy, paid at the role's day rate.":
    "عمل حقيقي على أكاديمية افتراضية، يُدفع بأجر اليوم المحدد للوظيفة.",
  "Meet the team.": "تعرّف على الفريق.",
  "Talk through your task with the people you would work with.":
    "ناقش مهمتك مع الأشخاص الذين ستعمل معهم.",
  "An answer within a week.": "جواب خلال أسبوع.",
  "Yes or no, with the reasons either way.": "نعم أو لا، مع الأسباب في الحالتين.",
  "What you get": "ما تحصل عليه",
  "Work that families notice": "عمل تلحظه العائلات",
  "Health and visa": "الصحة والتأشيرة",
  "UAE visa and health cover for you and your family.": "تأشيرة إماراتية وتأمين صحي لك ولعائلتك.",
  "30 days off": "30 يوم إجازة",
  "Plus UAE public holidays, and time to watch your own children play.":
    "إضافة إلى العطل الرسمية في الإمارات، ووقت لمشاهدة أطفالك وهم يلعبون.",
  "Logos, colours, type, drawings, product pictures, the facts and a paragraph about Academorix, free to use in articles.":
    "الشعارات والألوان والخطوط والرسوم وصور المنتج والحقائق وفقرة تعريفية عن Academorix، متاحة للاستخدام في المقالات مجاناً.",
  "Everything you need to write about Academorix": "كل ما تحتاجه للكتابة عن Academorix",
  "The logo, colours, type, drawings, product pictures, the facts and a paragraph about us, free to use in articles about Academorix. For an interview or a question, write to us and a person answers within one working day.":
    "الشعار والألوان والخطوط والرسوم وصور المنتج والحقائق وفقرة تعريفية عنا، متاحة للاستخدام مجاناً في المقالات عن Academorix. لطلب مقابلة أو لطرح سؤال، اكتب لنا وسيردّ عليك شخص خلال يوم عمل واحد.",
  "Download the full kit": "نزّل المجموعة كاملة",
  "Contact the press team": "تواصل مع فريق الصحافة",
  "ZIP · {mb} MB · updated {date}": "ZIP · {mb} MB · حُدّث في {date}",
  "Logo pack": "حزمة الشعارات",
  "ZIP · {mb} MB": "ZIP · {mb} MB",
  "Brand guide": "دليل الهوية",
  PDF: "PDF",
  "Fact sheet": "صحيفة الحقائق",
  Page: "صفحة",
  Downloads: "التنزيلات",
  "Take only what you need": "خذ ما تحتاجه فقط",
  "Wordmark and mark in SVG and PNG, for light and dark grounds, in English and Arabic.":
    "الشعار النصي والرمز بصيغتي SVG وPNG، للخلفيات الفاتحة والداكنة، بالإنجليزية والعربية.",
  "Product pictures": "صور المنتج",
  "{files} screens as PNG: the console, the family app in Arabic, an academy website, Coach Studio, the front desk and a register.":
    "{files} شاشات بصيغة PNG: لوحة التحكم، وتطبيق العائلة بالعربية، وموقع أكاديمية، وCoach Studio، والاستقبال، وسجل الحضور.",
  "Colours, type, the slash and how to place the logo, on this page.":
    "الألوان والخطوط والشرطة المائلة وطريقة وضع الشعار، في هذه الصفحة.",
  "Open the guide": "افتح الدليل",
  "One page: what Academorix does, where data is kept and who it is for.":
    "صفحة واحدة: ماذا تفعل Academorix، وأين تُحفظ البيانات، ولمن صُمّمت.",
  "Open the page": "افتح الصفحة",
  "The logo": "الشعار",
  "One wordmark, two grounds": "شعار نصي واحد، وخلفيتان",
  Do: "افعل",
  "Write Academorix with one capital letter": "اكتب Academorix بحرف كبير واحد",
  "Use the product pictures as they are, with their caption": "استخدم صور المنتج كما هي، مع وصفها",
  "Say that sample academies and people in pictures are fictional":
    "اذكر أن الأكاديميات والأشخاص في الصور أمثلة افتراضية",
  "Don't": "لا تفعل",
  "Show the logo beside another company's logo as if we were partners":
    "لا تضع الشعار بجانب شعار شركة أخرى وكأننا شركاء",
  "Crop a picture so a child's name or medical detail shows":
    "لا تقصّ صورة بحيث يظهر اسم طفل أو تفصيل طبي",
  "Use the lime for text on a white ground": "لا تستخدم اللون الليموني للنص على خلفية بيضاء",
  "The product as academies see it": "المنتج كما تراه الأكاديميات",
  "Fictional academy and people: every name and figure in these pictures is sample data.":
    "أكاديمية وأشخاص افتراضيون: كل اسم ورقم في هذه الصور هو بيانات تجريبية.",
  "The console's schedule for Thursday 7 January, three registers taken: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo taken, U12 Volleyball at 5:30 pm in hall A still open":
    "جدول لوحة التحكم ليوم الخميس 7 يناير، وقد سُجّل الحضور في ثلاث حصص: سباحة الفريق عند 16:30 في المسار 3 وكاراتيه الحزام البرتقالي عند 17:00 في قاعة الدوجو، والكرة الطائرة تحت 12 سنة عند 17:30 في القاعة A لا يزال سجلها مفتوحاً",
  "Console overview, light": "نظرة عامة على لوحة التحكم، النمط الفاتح",
  "The family app in Arabic, right to left: this week's swimming, karate and volleyball sessions with their day, time and place":
    "تطبيق العائلة بالعربية، من اليمين إلى اليسار: حصص السباحة والكاراتيه والكرة الطائرة لهذا الأسبوع مع يومها ووقتها ومكانها",
  "Family app, week view, Arabic": "تطبيق العائلة، عرض الأسبوع، بالعربية",
  "Elite Sports Academy's own website: term 2 registration is open for swimming, karate, volleyball and football, ages 5 to 16, with a Register button":
    "موقع Elite Sports Academy الخاص: التسجيل مفتوح للفصل الثاني في السباحة والكاراتيه والكرة الطائرة وكرة القدم، للأعمار من 5 إلى 16 سنة، مع زر تسجيل",
  "An academy website": "موقع أكاديمية",
  "Coach Studio's Tuesday swim set, 1,200 m: a 200 m mixed warm-up, a main set of 4 by 100 m freestyle on 2:00 and a kick set, each with its lane":
    "تمرين السباحة ليوم الثلاثاء في Coach Studio، 1,200 م: إحماء مختلط 200 م، ومجموعة رئيسية 4 × 100 م حرة على 2:00، ومجموعة ركل، ولكل منها مساره",
  "Coach Studio on iPad, a swim set": "Coach Studio على iPad، تمرين سباحة",
  "Front desk check-in at 5:40 pm, six arrived: Hana from gymnastics level 4 and Zayd from orange belts are in, Maya from squad swim is due":
    "تسجيل الوصول عند الاستقبال في 17:40، وصل ستة: هناء من الجمباز المستوى 4 وزيد من الحزام البرتقالي حضرا، ومايا من سباحة الفريق في الطريق",
  "Front desk check-in": "تسجيل الوصول عند الاستقبال",
  "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late":
    "سجل الكرة الطائرة تحت 12 سنة عند 17:30 في القاعة A: ليلى ولينا حاضرتان، وهناء متأخرة",
  "Register in the sports hall": "سجل الحضور في القاعة الرياضية",
  Facts: "حقائق",
  "Academorix in short": "Academorix باختصار",
  "Academorix, software that runs sports academies": "Academorix، برنامج يدير الأكاديميات الرياضية",
  "Figentra Technologies FZ-LLC, United Arab Emirates":
    "Figentra Technologies FZ-LLC، الإمارات العربية المتحدة",
  "Sports built in": "رياضات مدمجة",
  // Keyed from the registry's count, as the English line is, so it never falls back to English.
  [`${REGISTRY_SPORT_COUNT}, from football and swimming to karate and padel`]: `${REGISTRY_SPORT_COUNT} ${REGISTRY_SPORT_COUNT <= 10 ? "رياضات" : "رياضة"}، من كرة القدم والسباحة إلى الكاراتيه والبادل`,
  "Web console, Mac and Windows, iPhone and Android":
    "لوحة تحكم على الويب، وMac وWindows، وiPhone وAndroid",
  "Where data is hosted": "أين تُستضاف البيانات",
  "About Academorix, {count} words": "عن Academorix، {count} كلمة",
  [ABOUT_PARAGRAPH]: ABOUT_PARAGRAPH_AR,
  "Copy text": "انسخ النص",
  "For articles in another language": "لمقالات بلغة أخرى",
  "Colour and type sheet": "ورقة الألوان والخطوط",
  "Every brand colour with its HEX, RGB and OKLCH values, the lime scale, and each face with its weights and licence, on one page.":
    "كل ألوان العلامة بقيم HEX وRGB وOKLCH، ودرجات الليموني، وكل خط بأوزانه وترخيصه، في صفحة واحدة.",
  "SVG · one page": "SVG · صفحة واحدة",
  Copied: "تم النسخ",
  "Press contact": "جهة الاتصال للصحافة",
  "Interviews, product questions and pictures for articles. A person answers within one working day, Monday to Friday.":
    "المقابلات وأسئلة المنتج وصور المقالات. يردّ عليك شخص خلال يوم عمل واحد، من الاثنين إلى الجمعة.",
  "Thanks, {name}. Your message is with us.": "شكراً يا {name}. رسالتك وصلت إلينا.",
  "A person on our team replies within one working day, to {email}.":
    "سيردّ عليك شخص من فريقنا خلال يوم عمل واحد على {email}.",
  "Reference {ref}": "المرجع {ref}",
  "We couldn't send that just now.": "تعذر الإرسال الآن.",
  "Your message is still here. Try again in a moment.":
    "رسالتك ما زالت هنا. حاول مرة أخرى بعد قليل.",
  "Still stuck? Write to {email}.": "ما زالت المشكلة قائمة؟ اكتب إلى {email}.",
  "Too many tries.": "محاولات كثيرة.",
  "Please wait a minute, then try again. Your message is kept.":
    "انتظر دقيقة ثم حاول مرة أخرى. رسالتك محفوظة.",
  "Try again in {time}": "حاول مرة أخرى بعد {time}",
  "Sending your message": "جارٍ إرسال رسالتك",
  // About as a story (ACA-2336). DRAFT for a native read; the parents' wording waits for the owner.
  "As parents, we felt it first": "شعرنا بها أولاً لأننا أولياء أمور",
  "Before Academorix was software, it was something every academy family knows: the message you missed, the pickup you weren't sure about, the payment you couldn't trace. We built the place we wanted as parents, and then for everyone who runs the session.":
    "قبل أن تصبح Academorix برنامجاً، كانت شيئاً تعرفه كل عائلة في أكاديمية رياضية: رسالة فاتتك، واستلام لم تكن متأكداً منه، ودفعة لم تعرف إن وصلت. بنينا المكان الذي تمنّيناه كأولياء أمور، ثم لكل من يدير الحصة.",
  "Read the story": "اقرأ القصة",
  "Our mission, in six chapters": "مهمتنا في ستة فصول",
  "Front desk and finance": "الاستقبال والمالية",
  "The problem": "المشكلة",
  "One academy, five tools and a group chat": "أكاديمية واحدة، وخمس أدوات، ومجموعة دردشة",
  "Academies run on a patchwork of spreadsheets, group chats and payment links. It works until it doesn't: a missed pickup, a lost medical note, a term of unpaid invoices.":
    "تُدار الأكاديميات اليوم بجداول بيانات ومجموعات دردشة وروابط دفع متفرقة. وينجح ذلك إلى أن يحدث الخطأ: طفل لم يُستلم في موعده، أو ملاحظة طبية ضاعت، أو فصل كامل من الفواتير غير المدفوعة.",
  "Before: five places to look": "قبل: خمسة أماكن للبحث",
  "Group chat": "مجموعة الدردشة",
  "Is training still on today?": "هل التدريب قائم اليوم؟",
  "Spreadsheet · Term fees": "جدول البيانات · رسوم الفصل",
  "Row 48: paid?": "الصف 48: هل دُفع؟",
  "Who is collecting the U10s?": "من سيستلم فريق تحت 10 سنوات؟",
  "Payment link": "رابط الدفع",
  "Did it go through?": "هل تمّت الدفعة؟",
  "No receipt": "لا إيصال",
  "Paper form": "نموذج ورقي",
  "Medical note, filed somewhere": "ملاحظة طبية، محفوظة في مكان ما",
  "With Academorix: one place": "مع Academorix: مكان واحد",
  "Today · Thursday": "اليوم · الخميس",
  "U12 Volleyball, 5:30 pm": "الكرة الطائرة تحت 12 سنة، 17:30",
  "Hall A": "القاعة A",
  Confirmed: "مؤكّدة",
  "Approved people only": "الأشخاص المعتمدون فقط",
  "Term fees": "رسوم الفصل",
  "Card payment": "دفع بالبطاقة",
  "Coach on duty only": "المدرّب المناوب فقط",
  Protected: "محمية",
  "Sample academy and data.": "أكاديمية وبيانات نموذجية.",
  "Why we started": "لماذا بدأنا",
  "The worry was never the sport": "لم يكن القلق يوماً من الرياضة",
  "It was everything around it. We knew that side as parents. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.":
    "بل من كل ما يحيط بها. عرفنا هذا الجانب كأولياء أمور. ووراء كل وليّ أمر قلق مدرّبٌ وموظف استقبال وصاحب أكاديمية يمسكون الطرف الآخر من المشكلة نفسها.",
  "It was everything around it. And behind every worried parent there is a coach, a desk and an owner holding the other end of the same problem.":
    "بل من كل ما يحيط بها. ووراء كل وليّ أمر قلق مدرّبٌ وموظف استقبال وصاحب أكاديمية يمسكون الطرف الآخر من المشكلة نفسها.",
  "So we wrote down the pain of each person at the academy, one seat at a time, and built for it. The six chapters below are that list: the pain, what we built, and where you can see it in the product today.":
    "لذلك كتبنا وجع كل شخص في الأكاديمية، دوراً بعد دور، وبنينا له. الفصول الستة أدناه هي تلك القائمة: الوجع، وما بنيناه، وأين تراه في المنتج اليوم.",
  "As parents, we felt this ourselves.": "كأولياء أمور، عشنا هذا بأنفسنا.",
  "Six seats, six pains": "ستة أدوار، ستة أوجاع",
  "Each person at the academy carries a different load": "كل شخص في الأكاديمية يحمل عبئاً مختلفاً",
  "The pain of each seat, what we built for it, and where it shows in the product.":
    "وجع كل دور، وما بنيناه له، وأين يظهر في المنتج.",
  "What we built": "ما بنيناه",
  "Families and guardians": "العائلات وأولياء الأمور",
  "Where is the session, who is collecting, and did the payment go through?":
    "أين الحصة؟ من سيستلم طفلي؟ وهل وصلت الدفعة؟",
  "The answers live in a group chat, a payment link and a paper form, and a parent at work can't check any of them quickly.":
    "الإجابات موزّعة بين مجموعة دردشة ورابط دفع ونموذج ورقي، ووليّ الأمر في عمله لا يستطيع التحقق من أيٍّ منها بسرعة.",
  "One free account for all your children: the week, one-tap replies and payments":
    "حساب مجاني واحد لكل أطفالك: الأسبوع، والردّ بلمسة واحدة، والمدفوعات",
  "A one-time pickup code for whoever collects, checked at the gate":
    "رمز استلام لمرة واحدة لمن يستلم الطفل، يُتحقَّق منه عند البوابة",
  "A log of every staff member who opened your child's data": "سجلّ بكل موظف فتح بيانات طفلك",
  "The family app on a phone: a notification that Zayd was collected by an approved person, and a one-time pickup code, 731 594, that works once and expires in 3 hours 12 minutes. Sample data.":
    "تطبيق العائلة على الهاتف: إشعار بأن زيد استلمه شخص معتمد، ورمز استلام لمرة واحدة، 731 594، يعمل مرة واحدة وتنتهي صلاحيته بعد 3 ساعات و12 دقيقة. بيانات نموذجية.",
  "The family app, with a one-time pickup code. Sample academy and people.":
    "تطبيق العائلة، مع رمز استلام لمرة واحدة. أكاديمية وأشخاص نموذجيون.",
  "Collected by an approved person": "استلمه شخص معتمد",
  "Zayd · Orange belts · 6:05 pm": "زيد · الأحزمة البرتقالية · 18:05",
  "Pickup code for today": "رمز الاستلام لليوم",
  "Pickup code 7 3 1 5 9 4": "رمز الاستلام 7 3 1 5 9 4",
  "Works once": "يعمل مرة واحدة",
  "Expires in 3 h 12 min": "تنتهي صلاحيته بعد 3 س 12 د",
  "The register is on paper, the plan is in your head, and the questions arrive during the warm-up":
    "الحضور على الورق، والخطة في رأسك، والأسئلة تصل أثناء الإحماء",
  "Coaching time leaks into admin: chasing replies, copying lists, answering the same message twice.":
    "وقت التدريب يتسرّب إلى الأعمال الإدارية: ملاحقة الردود، ونسخ القوائم، والإجابة عن الرسالة نفسها مرتين.",
  "A register that works offline and sends once the phone is back online":
    "سجلّ حضور يعمل دون اتصال ويُرسَل حين يعود الهاتف إلى الإنترنت",
  "Session plans drawn once in Coach Studio": "خطط الحصص تُرسم مرة واحدة في Coach Studio",
  "A player card shaped by each sport": "بطاقة لاعب تتشكّل حسب كل رياضة",
  "The U12 Volleyball register at 5:30 pm in hall A: Layla and Lina present, Hana late, 12 of 14 marked, saved on the phone and waiting to send. Sample data.":
    "سجل الكرة الطائرة تحت 12 سنة عند 17:30 في القاعة A: ليلى ولينا حاضرتان، وهناء متأخرة، و12 من 14 مسجَّلون، محفوظ على الهاتف وينتظر الإرسال. بيانات نموذجية.",
  "A coach's register, working offline. Sample academy and people.":
    "سجلّ حضور المدرّب، يعمل دون اتصال. أكاديمية وأشخاص نموذجيون.",
  "U12 Volleyball · Hall A": "الكرة الطائرة تحت 12 سنة · القاعة A",
  "5:30 pm": "17:30",
  Present: "حاضر",
  Late: "تأخّر",
  "12 of 14 marked": "12 من 14 مسجَّلون",
  "Saved on the phone": "محفوظ على الهاتف",
  "You find out on Friday what went wrong on Monday": "تعرف يوم الجمعة ما الذي تعطّل يوم الاثنين",
  "An empty slot, a register nobody took, a term of unpaid fees: by the time the spreadsheet shows it, the week has gone.":
    "موعد شاغر، وسجلّ حضور لم يأخذه أحد، وفصل من الرسوم غير المدفوعة: حين يُظهرها جدول البيانات يكون الأسبوع قد مضى.",
  "One screen, live from the registers, the front desk and the family app":
    "شاشة واحدة، مباشرة من سجلات الحضور والاستقبال وتطبيق العائلة",
  "Every sport and every venue run the same way": "كل رياضة وكل منشأة تُدار بالطريقة نفسها",
  "Branches, and an organization above them, when you grow": "فروع، ومؤسسة فوقها، حين تكبر",
  "The console's schedule for Thursday 7 January: Squad swim at 4:30 pm in lane 3 and Orange belts at 5:00 pm in the dojo, registers taken; U12 Volleyball at 5:30 pm in hall A still open. Sample data.":
    "جدول لوحة التحكم ليوم الخميس 7 يناير: سباحة الفريق عند 16:30 في المسار 3 والأحزمة البرتقالية عند 17:00 في قاعة الدوجو، وقد سُجّل حضورهما؛ والكرة الطائرة تحت 12 سنة عند 17:30 في القاعة A لا يزال سجلها مفتوحاً. بيانات نموذجية.",
  "The console's day, live from the registers. Sample academy.":
    "يوم لوحة التحكم، مباشرة من سجلات الحضور. أكاديمية نموذجية.",
  "console.academorix.com": "console.academorix.com",
  "Thursday 7 January": "الخميس 7 يناير",
  "3 registers": "3 سجلات حضور",
  "4:30 pm · Lane 3": "16:30 · المسار 3",
  Taken: "سُجّل",
  "5:00 pm · Dojo": "17:00 · الدوجو",
  "U12 Volleyball": "الكرة الطائرة تحت 12 سنة",
  "5:30 pm · Hall A": "17:30 · القاعة A",
  "Still open": "لا يزال مفتوحاً",
  "Month end means chasing fees one message at a time":
    "نهاية الشهر تعني ملاحقة الرسوم رسالةً تلو الأخرى",
  "Payments arrive by link, by transfer and in cash, and payroll lives in yet another spreadsheet.":
    "تصل المدفوعات عبر رابط وتحويل ونقداً، والرواتب في جدول بيانات آخر.",
  "Family invoices in AED, SAR or USD, following each academy's own VAT status":
    "فواتير العائلات بالدرهم أو الريال أو الدولار، وفق وضع ضريبة القيمة المضافة لكل أكاديمية",
  "Payroll, with bank and WPS files, from the same records":
    "الرواتب، مع ملفات البنك وWPS، من السجلات نفسها",
  "For the front desk": "لموظفي الاستقبال",
  "Closing time on Thursday: AED 3,375.00 overdue across 11 invoices, with a button to send polite reminders. Below, one invoice of AED 450.00 goes from due, to reminded, to paid. Sample data.":
    "وقت الإغلاق يوم الخميس: AED 3,375.00 متأخرة عبر 11 فاتورة، مع زر لإرسال تذكيرات لطيفة. وفي الأسفل فاتورة واحدة بقيمة AED 450.00 تنتقل من مستحقة، إلى مُذكَّر بها، إلى مدفوعة. بيانات نموذجية.",
  "Overdue fees with one reminder button. Sample academy and amounts.":
    "رسوم متأخرة وزر تذكير واحد. أكاديمية ومبالغ نموذجية.",
  "Closing time, Thursday": "وقت الإغلاق، الخميس",
  "{amount} overdue across 11 invoices": "{amount} متأخرة عبر 11 فاتورة",
  "Send polite reminders": "أرسل تذكيرات لطيفة",
  "Invoice 0142 · Term 2": "الفاتورة 0142 · الفصل 2",
  Due: "مستحقة",
  Reminded: "تم التذكير",
  "You train all term, and nobody can show you what changed":
    "تتدرّب طوال الفصل، ولا أحد يريك ما الذي تغيّر",
  "Progress lives in a coach's memory, so a good term feels the same as a great one.":
    "التقدّم محفوظ في ذاكرة المدرّب، فيبدو الفصل الجيد مثل الفصل الممتاز.",
  "A player card laid out for each sport, with assessments and goals":
    "بطاقة لاعب مصمّمة لكل رياضة، مع التقييمات والأهداف",
  "Coach notes, shared when the coach chooses": "ملاحظات المدرّب، تُشارَك حين يختار المدرّب",
  "Free to use, in English, Arabic or Russian": "مجاني الاستخدام، بالإنجليزية أو العربية أو الروسية",
  "Noura's basketball player card, laid out by the sport, with her ratings on the front and her personal bests on the back. Sample data.":
    "بطاقة نورة في كرة السلة، مصمّمة حسب الرياضة، تقييماتها على الوجه وأفضل أرقامها الشخصية على الظهر. بيانات نموذجية.",
  "A player card, shaped by the sport. Sample athlete.":
    "بطاقة لاعب تتشكّل حسب الرياضة. رياضية نموذجية.",
  "A concern arrives as a word in the corridor, and nobody is sure who has seen it":
    "يصل البلاغ كلمةً في الممر، ولا أحد يعرف من اطّلع عليه",
  "In a chat or an inbox, it can be forwarded, lost or read by the wrong person.":
    "في دردشة أو بريد وارد، قد يُعاد توجيهه أو يضيع أو يقرؤه الشخص الخطأ.",
  "Staff, guardians and older athletes raise a concern in two taps":
    "الموظفون وأولياء الأمور والرياضيون الأكبر سناً يرفعون البلاغ بلمستين",
  "It goes straight to the Designated Safeguarding Lead and the people they add":
    "يصل مباشرة إلى مسؤول الحماية المعيَّن والأشخاص الذين يضيفهم",
  "Every read is logged, and notifications never carry a child's name or detail":
    "كل اطّلاع مسجَّل، والإشعارات لا تحمل أبداً اسم طفل أو أي تفصيل",
  "Safety and safeguarding": "السلامة وحماية الأطفال",
  "How a concern travels: raised in two taps, sent only to the safeguarding lead rota, and the notification says a new concern needs attention with no name or detail. The person who raised it can't read it back, and every read is logged.":
    "مسار البلاغ: يُرفع بلمستين، ويُرسَل فقط إلى مناوبي مسؤولي الحماية، ويقول الإشعار إن بلاغاً جديداً يحتاج إلى الاهتمام دون اسم أو تفصيل. ولا يستطيع رافع البلاغ قراءته مجدداً، وكل اطّلاع مسجَّل.",
  "How a concern reaches the right person. No real case shown.":
    "كيف يصل البلاغ إلى الشخص المناسب. لا تُعرض أي حالة حقيقية.",
  "Concern raised": "رُفع البلاغ",
  "Two taps, from the app": "بلمستين، من التطبيق",
  "Sent to the safeguarding lead rota": "أُرسل إلى مناوبي مسؤولي الحماية",
  "And the people they add, nobody else": "والأشخاص الذين يضيفونهم، لا أحد غيرهم",
  "“A new concern needs your attention”": "«بلاغ جديد يحتاج إلى اهتمامك»",
  "No child's name, no detail": "لا اسم طفل، ولا تفصيل",
  "The person who raised it can't read it back · every read is logged":
    "رافع البلاغ لا يستطيع قراءته مجدداً · كل اطّلاع مسجَّل",
  "What we have built so far": "ما أنجزناه حتى الآن",
  "Where Academorix stands today": "أين تقف Academorix اليوم",
  "Building with our first academies in the Gulf.": "نبني المنصة مع أولى أكاديمياتنا في الخليج.",
  // The sport count is the registry's (../../sport-counts.ts), so the title follows it.
  [`${REGISTRY_SPORT_COUNT} sports`]: arSports(REGISTRY_SPORT_COUNT),
  "Coded in the sport registry, each with its own words. Any other sport runs on the universal profile.":
    "مبرمجة في سجل الرياضات، لكلٍّ منها مصطلحاتها. وأي رياضة أخرى تعمل على الملف العام.",
  "English · العربية · Русский": "English · العربية · Русский",
  "Web, desktop, phone": "الويب وسطح المكتب والهاتف",
  QA: "QA",
  "Four promises shape every screen": "أربعة التزامات تشكّل كل شاشة",
  // Contact page revamp (ACA-2339).
  "Tell us who you are and we'll show you who to talk to. A person on our team reads every message.":
    "أخبرنا من أنت، وسنريك بمن تتواصل. يقرأ كل رسالة شخصٌ من فريقنا.",
  "We reply within one working day, Monday to Friday": "نردّ خلال يوم عمل واحد، من الاثنين إلى الجمعة",
  "I am…": "أنا…",
  "Your choice sets the topic of the form below. You can change it any time.":
    "اختيارك يحدّد موضوع رسالتك أدناه. يمكنك تغييره في أي وقت.",
  "Running an academy": "أدير أكاديمية",
  "See it with your own sports, then talk plans with a person, not a script.":
    "شاهد المنصة برياضاتك أنت، ثم تحدّث عن الباقات مع شخص من فريقنا.",
  "A coach or staff at an academy": "مدرّب أو موظف في أكاديمية",
  "Most answers are in the help centre. Ask from the console and the reply comes back there.":
    "معظم الإجابات في مركز المساعدة. اسأل من لوحة التحكم وسيصلك الرد هناك.",
  "A parent or guardian": "وليّ أمر",
  "Your academy answers questions about sessions, payments and pickups. For help with the app, we're here.":
    "أكاديميتك تجيب عن أسئلة الحصص والمدفوعات والاستلام. ولمساعدتك في التطبيق، نحن هنا.",
  "Press or a partner": "صحافة أو شريك",
  "Pictures, logos and facts are ready in the press kit. Write for interviews and partnerships.":
    "الصور والشعارات والحقائق جاهزة في الملف الصحفي. اكتب لنا للمقابلات والشراكات.",
  "Asking about data or privacy": "أسأل عن البيانات أو الخصوصية",
  "Write to legal@ for anything about data. The Trust centre answers most questions first.":
    "اكتب إلى legal@ لأي أمر يخص البيانات. ومركز الثقة يجيب عن معظم الأسئلة أولاً.",
  "Worried about a child": "قلق على طفل",
  "Your route and the contact form": "طريقك ونموذج التواصل",
  "Your route": "طريقك",
  "Every route": "كل الطرق",
  "Choose who you are above and we'll show the route that fits. Or pick from here:":
    "اختر من أنت في الأعلى لنُظهر لك الطريق المناسب. أو اختر من هنا:",
  "Safeguarding and Data and privacy are always below.":
    "حماية الأطفال والبيانات والخصوصية في الأسفل، دائماً.",
  "Your full name": "اسمك الكامل",
  "What would you like to ask?": "ما الذي تودّ أن تسألنا عنه؟",
  "Set from your choice above.": "حُدّد من اختيارك في الأعلى.",
  "Always here": "متاحون دائماً",
  "Safety and privacy, whatever you asked": "الحماية والخصوصية، أياً كان سؤالك",
  "From the Emirates to the Gulf's academies": "من الإمارات إلى أكاديميات الخليج",
  "Figentra Technologies FZ-LLC. Visits by appointment.":
    "Figentra Technologies FZ-LLC. الزيارات بموعد مسبق.",
  "GMT+4": "GMT+4",
  "When we reply": "متى نردّ",
  "Within one working day. Our working week is Monday to Friday.":
    "خلال يوم عمل واحد. أسبوع عملنا من الاثنين إلى الجمعة.",
  "Working days: Monday to Friday": "أيام العمل: من الاثنين إلى الجمعة",
  // ACA-2941: the night-flight map on the Contact page (board ContactMap B).
  "From the Emirates to academies everywhere": "من الإمارات إلى أكاديميات العالم",
  "Academies anywhere in the world, with the apps and this site in 15 languages.":
    "أكاديميات في أي مكان في العالم، والتطبيقات وهذا الموقع بـ 15 لغة.",
  "Local options for the UAE and Saudi Arabia: billed in AED or SAR; VAT added where the law requires it.":
    "خيارات محلية للإمارات والسعودية: الفوترة بعملة AED أو SAR، وتُضاف ضريبة القيمة المضافة حيث يقتضي القانون ذلك.",
  "Where we are: a flight map to our office in Dubai": "أين نحن: خريطة رحلة إلى مكتبنا في دبي",
  "Map of the Gulf: our office in Dubai and academy data stored in Doha, Qatar.":
    "خريطة الخليج: مكتبنا في دبي، وبيانات الأكاديميات المخزّنة في الدوحة بقطر.",
  "Flight map from {origin}, your time zone, to our office in Dubai, {distance} km away.":
    "خريطة رحلة من {origin}، منطقتك الزمنية، إلى مكتبنا في دبي، على بُعد {distance} كم.",
  "Our office": "مكتبنا",
  Doha: "الدوحة",
  "Academy data stored": "تُخزَّن هنا بيانات الأكاديميات",
  "Your time zone": "منطقتك الزمنية",
  "Gulf time, GMT+4": "توقيت الخليج، GMT+4",
  "Working day in Dubai": "يوم عمل في دبي",
  "Weekend in Dubai: we reply on Monday": "عطلة نهاية الأسبوع في دبي: نردّ يوم الاثنين",
  Destination: "الوجهة",
  "Dubai, United Arab Emirates": "دبي، الإمارات العربية المتحدة",
  "Time in Dubai": "الوقت في دبي",
  "Your time": "وقتك",
  "Ahead of you": "نسبقك بـ",
  "Behind you": "نتأخر عنك بـ",
  "Same time as you": "التوقيت نفسه",
  "{n} h": "{n} س",
  "{n} km": "{n} كم",
  "Our reply": "ردّنا",
  "Within one working day": "خلال يوم عمل واحد",
  "The route starts from your device's time zone. It stays on your device.":
    "يبدأ المسار من المنطقة الزمنية في جهازك، ولا يغادر جهازك.",
  "The Academorix wordmark on paper and on night, the two grounds the brand allows":
    "شعار Academorix النصي على الخلفية الورقية والخلفية الليلية، الخلفيتان اللتان تسمح بهما الهوية",
  Night: "ليلي",
  "The wordmark sits on paper with graphite text and a grass-green mark, or on night with chalk text and a lime mark. Use the symbol alone where the wordmark does not fit.":
    "الشعار النصي على الورقي بنص داكن ورمز أخضر، وعلى الليلي بنص فاتح ورمز ليموني. استخدم الرمز وحده حين لا يتسع الشعار النصي.",
  Wordmark: "الشعار النصي",
  "Arabic wordmark": "الشعار النصي بالعربية",
  Symbol: "الرمز",
  "SVG, paper": "SVG، ورقي",
  "SVG, night": "SVG، ليلي",
  "Clear space": "المساحة الفارغة",
  "Leave one slash width clear on every side of the wordmark. Around the symbol alone, leave one x: {x} of the symbol's height.":
    "اترك حول الشعار النصي عرض شرطة مائلة واحدة من كل جهة، وحول الرمز وحده وحدة x واحدة، وهي {x} من ارتفاع الرمز.",
  "1 slash": "شرطة واحدة",
  x: "x",
  "Minimum size": "أصغر مقاس",
  "{px} px · {mm} mm": "{px} بكسل · {mm} مم",
  "The wordmark is never narrower than {px} px on screen or {mm} mm in print. Smaller than that, use the symbol.":
    "لا يقل عرض الشعار النصي عن {px} بكسل على الشاشة أو {mm} مم في الطباعة. أصغر من ذلك، استخدم الرمز.",
  "Stretch, recolour or put the logo on a busy photo":
    "لا تمدّد الشعار ولا تغيّر ألوانه ولا تضعه على صورة مزدحمة",
  // Press kit brand guide: colours and type (ACA-2340). Type samples stay in their own script.
  "Register taken, Hall A": "Register taken, Hall A",
  "Squad swim at **4:30 pm** in lane 3. Orange belts at 5:00 pm in the dojo. Reading text in Barlow, upright, 16 to 18 px.":
    "Squad swim at **4:30 pm** in lane 3. Orange belts at 5:00 pm in the dojo. Reading text in Barlow, upright, 16 to 18 px.",
  "Coach Studio by Academorix": "Coach Studio by Academorix",
  "4 × 100 m · lane 3 · 2:00": "4 × 100 m · lane 3 · 2:00",
  "سُجّل الحضور في القاعة A": "سُجّل الحضور في القاعة A",
  Colours: "الألوان",
  "Lime on night, ink on paper": "الليموني على الليلي، والحبر على الورقي",
  "Lime is our signature. Use it for marks and fills, never for text on white.":
    "الليموني توقيعنا. استخدمه للعلامات والمساحات الملوّنة، ولا تستخدمه أبداً للنص على الأبيض.",
  Volt: "فولت",
  "Signature lime: marks, fills, the highlighted word":
    "الليموني المميز: العلامات والمساحات والكلمة المبرزة",
  "Grass volt": "فولت العشبي",
  "The mark and links on light grounds": "الرمز والروابط على الخلفيات الفاتحة",
  "The dark ground": "الخلفية الداكنة",
  Graphite: "غرافيت",
  "Text on light grounds": "النص على الخلفيات الفاتحة",
  Chalk: "طباشيري",
  "Text on dark grounds": "النص على الخلفيات الداكنة",
  "The light ground": "الخلفية الفاتحة",
  "The lime scale, light to dark": "درجات الليموني، من الفاتح إلى الداكن",
  "500 volt": "500 فولت",
  "700 grass": "700 عشبي",
  "Graphite on volt": "غرافيت على فولت",
  "Volt on night": "فولت على الليلي",
  "Grass volt on paper": "فولت العشبي على الورقي",
  "Volt on paper": "فولت على الورقي",
  "fine for text": "مناسب للنص",
  "never for text": "لا يُستخدم للنص أبداً",
  "Copy HEX": "انسخ HEX",
  Type: "الخطوط",
  "Type for Latin, Arabic and Cyrillic": "خطوط للاتينية والعربية والسيريلية",
  "Headings lean forward; reading text stands straight. Every face is open source.":
    "العناوين اللاتينية تميل إلى الأمام، ونص القراءة يقف مستقيماً. كل الخطوط مفتوحة المصدر.",
  "Display and titles, italic capitals": "العناوين الكبيرة، بأحرف كبيرة مائلة",
  "Reading text, labels and data": "نص القراءة والتسميات والبيانات",
  "The endorsement line and captions; numbers and code in the mono":
    "سطر التبنّي والتعليقات؛ والأرقام والرموز بالخط أحادي المسافة",
  "Arabic titles stand upright, never leaning; reading text; the endorsement line":
    "العناوين العربية تقف مستقيمة ولا تميل أبداً؛ ونص القراءة؛ وسطر التبنّي",
  "Cyrillic only: Barlow has no Cyrillic, so Russian falls through to these":
    "للسيريلية فقط: لا يتضمن Barlow أحرفاً سيريلية، فيُعرض النص الروسي بهذين الخطين",
  "{family} on Google Fonts": "{family} على Google Fonts",
  // Press kit brand guide: the guide's head, the slash and the drawings (ACA-2340).
  "The brand guide, on this page": "دليل الهوية، في هذه الصفحة",
  "The logo, colours, type, the slash and the drawings, with the rules for each. Every colour and size below is read from the product's own brand files.":
    "الشعار والألوان والخطوط والشرطة المائلة والرسوم، مع قواعد كل منها. كل لون ومقاس أدناه مأخوذ من ملفات الهوية في المنتج نفسه.",
  Logo: "الشعار",
  "The slash": "الشرطة المائلة",
  Drawings: "الرسوم",
  Pictures: "الصور",
  "The slash means speed": "الشرطة المائلة تعني السرعة",
  "It leans 12 degrees, and only titles, the current-page tick, the speed bar and the slash itself lean. The slash field belongs to stages: sign-in, the kiosk, empty dashboards.":
    "تميل 12 درجة، ولا يميل سوى العناوين اللاتينية وعلامة الصفحة الحالية وشريط السرعة والشرطة نفسها. وحقل الشرطات للمنصات وحدها: تسجيل الدخول والكشك واللوحات الفارغة.",
  "The slash in lime on a night stage, leaning 12 degrees":
    "الشرطة المائلة باللون الليموني على منصة ليلية، بميل 12 درجة",
  "Slash field": "حقل الشرطات",
  "Stages only: sign-in, the kiosk, empty dashboards":
    "للمنصات فقط: تسجيل الدخول والكشك واللوحات الفارغة",
  Lanes: "المسارات",
  "Behind bands and tables, faded": "خلف الأشرطة والجداول، باهتاً",
  "Tick rows": "صفوف العلامات",
  "The edge of a section, faded": "حافة لقسم، باهتة",
  "Programme field": "حقل البرامج",
  "Programme pictograms, faded": "رموز البرامج، باهتة",
  "Drawings and pictograms": "الرسوم والرموز التوضيحية",
  "{count} drawings in light and dark that lean 10 degrees, and pictograms on a 24 px grid. Free to use beside an article about Academorix.":
    "{count} رسماً بنسختين فاتحة وداكنة تميل 10 درجات، ورموز على شبكة 24 بكسل. مجانية للاستخدام بجانب مقال عن Academorix.",
  "An academy": "أكاديمية",
  "A payment": "دفعة",
  "A win": "فوز",
  "A goal": "هدف",
  "A venue": "منشأة",
  Pictograms: "الرموز",
  "The AI mark": "علامة الذكاء الاصطناعي",
  "One mark, in brand lime. Never a sparkle, purple or a glow.":
    "علامة واحدة باللون الليموني. لا نجوم لامعة ولا بنفسجي ولا توهج.",
  // Press kit pictures, downloads and closing band (ACA-2340).
  "The full kit": "الحزمة الكاملة",
  "The logo pack and the product pictures in one file, {files} files in all.":
    "حزمة الشعارات وصور المنتج في ملف واحد، {files} ملفاً في المجموع.",
  "Writing a story?": "تكتب قصة؟",
  "For an interview, a picture or a fact, write to us and a person answers within one working day.":
    "لمقابلة أو صورة أو معلومة، راسلنا ويرد عليك شخص خلال يوم عمل واحد.",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "From the Emirates to academies everywhere": "الإمارات",
  "Safety and privacy, whatever you asked": "أياً كان",
  "From the Emirates to the Gulf's academies": "الإمارات",
  "Building with our first academies in the Gulf": "الخليج",
  "As parents, we felt it first": "أولياء أمور",
  "One academy, five tools and a group chat": "مجموعة دردشة",
  "The worry was never the sport": "الرياضة",
  "Each person at the academy carries a different load": "عبئاً مختلفاً",
  "Where Academorix stands today": "اليوم",
  "Four promises shape every screen": "كل شاشة",
  "Lime on night, ink on paper": "الليموني",
  "The slash means speed": "الشرطة المائلة",
};
