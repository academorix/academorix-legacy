/**
 * Arabic for the "trust" area of the 2026-11 redesign. See `../index.ts` for the voice and the
 * rules. Only strings no other part of the dictionary has: the same English text never gets two
 * translations.
 */
export const STRINGS: Record<string, string> = {
  "Expo and Google Analytics 4 in the United States; Footbar, Better Stack and Sanity in the European Union; Unifonic in Saudi Arabia":
    "Expo وGoogle Analytics 4 في الولايات المتحدة؛ وFootbar وBetter Stack وSanity في الاتحاد الأوروبي؛ وUnifonic في السعودية",
  "Trust centre: security, residency and privacy": "مركز الثقة: الأمان والإقامة والخصوصية",
  "How Academorix protects academy and family data: security, hosting, sub-processors, DPAs, SOC 2 status and responsible disclosure.":
    "كيف تحمي Academorix بيانات الأكاديميات والعائلات: الأمان، والاستضافة، والمعالجون الفرعيون، واتفاقيات معالجة البيانات، وحالة SOC 2، والإبلاغ المسؤول عن الثغرات.",
  "Know who sees your data": "اعرف من يرى بياناتك",
  "Academies trust us with children's records. This page sets out how we protect them, where they live, who helps us run the service, and what we are working towards. Academorix is a brand of Figentra Technologies LLC.":
    "تأتمننا الأكاديميات على سجلات الأطفال. تشرح هذه الصفحة كيف نحميها، وأين تحفظ، ومن يساعدنا في تشغيل الخدمة، وما الذي نعمل عليه. Academorix علامة تابعة لشركة Figentra Technologies LLC.",
  "Isolated per academy": "معزولة لكل أكاديمية",
  "A map of where data lives and who touches it: the academy's records are hosted on Google Cloud in Doha, Qatar; families, coaches, medical staff, academy staff and Academorix support read them within their role; Resend, Twilio and PostHog help run the service; Anthropic and Amazon Bedrock process Assistant questions only when it is on":
    "خريطة توضح أين تعيش البيانات ومن يصل إليها: سجلات الأكاديمية مستضافة على Google Cloud في الدوحة، قطر؛ والعائلات والمدربون والطاقم الطبي وموظفو الأكاديمية ودعم Academorix يقرؤونها ضمن أدوارهم؛ وتساعد Resend وTwilio وPostHog في تشغيل الخدمة؛ وتعالج Anthropic وAmazon Bedrock أسئلة المساعد فقط حين يكون مفعلا",
  "Who reads it": "من يقرؤها",
  "Who helps run it": "من يساعد في التشغيل",
  "Their own child's records, and who opened them": "سجلات طفلهم فقط، ومن فتحها",
  "Their athletes; the medical card only while on duty":
    "لاعبوهم؛ والبطاقة الطبية فقط أثناء المناوبة",
  "Clearances and clinical notes, by medical role":
    "التصاريح الطبية والملاحظات السريرية، بحسب الدور الطبي",
  "By role, branch or team, never more": "بحسب الدور أو الفرع أو الفريق، ولا شيء أكثر",
  "Only after the academy allows it, for a set time": "فقط بعد أن تسمح به الأكاديمية، ولمدة محددة",
  "Your academy's data": "بيانات أكاديميتك",
  "Records, files, photos, video and backups. Google Cloud, Doha, Qatar (me-central1).":
    "السجلات والملفات والصور والفيديو والنسخ الاحتياطية. Google Cloud، الدوحة، قطر (me-central1).",
  Encrypted: "مشفرة",
  US: "الولايات المتحدة",
  "United States": "الولايات المتحدة",
  "Email and texts": "البريد والرسائل النصية",
  Twilio: "Twilio",
  "European Union": "الاتحاد الأوروبي",
  "Product analytics, with consent": "تحليلات المنتج، بموافقة",
  "AI processing, only when the Assistant is on":
    "معالجة الذكاء الاصطناعي، فقط حين يكون المساعد مفعلا",
  "Processed, not used to train models. Never medical or safeguarding records.":
    "تعالج ولا تستخدم لتدريب النماذج. لا تشمل السجلات الطبية ولا سجلات الحماية أبدا.",
  Anthropic: "Anthropic",
  "Amazon Bedrock": "Amazon Bedrock",
  "Data is backed up automatically in the same hosting region, with point-in-time recovery, and restores are rehearsed rather than assumed.":
    "تنسخ البيانات احتياطيا تلقائيا داخل منطقة الاستضافة نفسها مع استعادة إلى أي لحظة، ونتدرب على الاستعادة بدل أن نفترض نجاحها.",
  "Accounts support two-step sign-in and passkeys, and academies can require two-step sign-in for every admin.":
    "تدعم الحسابات تسجيل الدخول بخطوتين ومفاتيح المرور، ويمكن للأكاديميات إلزام كل إداري بالخطوتين.",
  "Academy data, including backups, is hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move it to Amazon Web Services in the United Arab Emirates (region me-central-1) when that environment is ready, and we give academies at least 14 days' written notice before we move their data to another hosting region. If an academy turns the Assistant on, its questions are processed in the United States or the EU. They are not used to train models.":
    "تُستضاف بيانات الأكاديميات، بما فيها النسخ الاحتياطية، على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات العربية المتحدة (المنطقة me-central-1) عندما تصبح تلك البيئة جاهزة، ونُقدّم للأكاديميات إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بياناتها إلى منطقة استضافة أخرى. وإذا فعلت الأكاديمية المساعد، تعالج أسئلته في الولايات المتحدة أو الاتحاد الأوروبي، ولا تستخدم لتدريب النماذج.",
  "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs":
    "سجلات اللاعبين والعائلات والموظفين، والملفات والصور والوسائط، والفيديو وتحليله، والنسخ الاحتياطية، وسجلات النشاط",
  "No silent moves.": "لا نقل خفيا.",
  "Analytics without children.": "تحليلات بلا بيانات الأطفال.",
  "One region per academy.": "منطقة واحدة لكل أكاديمية.",
  "Each region has its own databases, files and backups. Only a list of web addresses and their region is shared, with no names and no people.":
    "لكل منطقة قواعد بياناتها وملفاتها ونسخها الاحتياطية. يشارك فقط قائمة بعناوين الويب ومنطقة كل منها، دون أسماء ودون أشخاص.",
  "Yours to take.": "بياناتك لك.",
  "Export all academy data, or download the data report, at any time.":
    "صدر كل بيانات الأكاديمية، أو نزل تقرير البيانات، في أي وقت.",
  "Map: where academy data is stored and processed": "خريطة: أين تخزن بيانات الأكاديمية وأين تعالج",
  "Processed, not used to train models": "تعالج ولا تستخدم لتدريب النماذج",
  "The console, the apps and your academy website.": "وحدة التحكم والتطبيقات وموقع أكاديميتك.",
  "What you enter is hosted on Google Cloud in Doha, Qatar":
    "ما تدخله يُستضاف على Google Cloud في الدوحة، قطر",
  "Assistant questions leave the hosting region only if your academy turns the Assistant on":
    "أسئلة المساعد لا تغادر منطقة الاستضافة إلا إذا فعلت أكاديميتك المساعد",
  "Switch the Assistant off at any time: all AI processing outside the hosting region stops and everything else keeps working":
    "أوقف المساعد في أي وقت: تتوقف كل معالجة الذكاء الاصطناعي خارج منطقة الاستضافة ويستمر كل شيء آخر بالعمل",
  "Stored here": "مخزنة هنا",
  UAE: "الإمارات",
  "Encrypted in transit and at rest": "مشفرة أثناء النقل وعند التخزين",
  "Each academy isolated in the app, and again by the database":
    "كل أكاديمية معزولة في التطبيق، ومرة أخرى في قاعدة البيانات",
  "Backed up automatically in the same hosting region, with point-in-time recovery":
    "نسخ احتياطي تلقائي داخل منطقة الاستضافة نفسها مع استعادة إلى أي لحظة",
  "Athlete, family and staff records, files, photos, video and video analysis, backups, activity logs":
    "سجلات اللاعبين والعائلات والموظفين، والملفات والصور والفيديو وتحليله، والنسخ الاحتياطية، وسجلات النشاط",
  "Each academy isolated, and again by the database":
    "كل أكاديمية معزولة، ومرة أخرى في قاعدة البيانات",
  "Encore deploys into Figentra's own Google Cloud project":
    "تنشر Encore داخل مشروع Google Cloud الخاص بـ Figentra",
  "AI processing: Anthropic, through its API":
    "معالجة الذكاء الاصطناعي: Anthropic، عبر واجهتها البرمجية",
  "Only when an academy turns AI on. Off until an owner or admin switches it on":
    "فقط حين تفعل الأكاديمية الذكاء الاصطناعي. يبقى مغلقا إلى أن يفعله المالك أو الإداري",
  "Email addresses and ID numbers removed before sending; never medical or safeguarding records":
    "تحذف عناوين البريد وأرقام الهوية قبل الإرسال؛ ولا ترسل السجلات الطبية ولا سجلات الحماية أبدا",
  "A child's data only with their family's AI consent":
    "بيانات الطفل فقط بموافقة عائلته على الذكاء الاصطناعي",
  "Not used to train models by the provider": "لا يستخدمها المزود لتدريب النماذج",
  "The answer comes back. Your academy's records stay in the hosting region. Turning the Assistant off stops all AI processing outside it.":
    "تعود الإجابة. وتبقى سجلات أكاديميتك في منطقة الاستضافة. وإيقاف المساعد يوقف كل معالجة الذكاء الاصطناعي خارجها.",
  "Only when an academy turns the Assistant on": "فقط حين تفعل الأكاديمية المساعد",
  "Contact details removed; never medical or safeguarding records":
    "تحذف بيانات التواصل؛ ولا ترسل السجلات الطبية ولا سجلات الحماية أبدا",
  "Sweden, EU": "السويد، الاتحاد الأوروبي",
  Sweden: "السويد",
  "AI processing: Amazon Bedrock in Stockholm, used for the Z.ai GLM-5 model":
    "معالجة الذكاء الاصطناعي: Amazon Bedrock في ستوكهولم، لنموذج Z.ai GLM-5",
  "Same rules as the US: contact details removed, never medical or safeguarding records":
    "القواعد نفسها كما في الولايات المتحدة: تحذف بيانات التواصل، ولا ترسل السجلات الطبية ولا سجلات الحماية أبدا",
  "AI processing: Amazon Bedrock in Stockholm, for the Z.ai GLM-5 model":
    "معالجة الذكاء الاصطناعي: Amazon Bedrock في ستوكهولم، لنموذج Z.ai GLM-5",
  "Resend and Twilio": "Resend وTwilio",
  "Resend: email delivery. Recipient email address and message":
    "Resend: إرسال البريد الإلكتروني. عنوان المستلم والرسالة",
  "Twilio: text messages, when an academy turns them on. Recipient phone number and message":
    "Twilio: الرسائل النصية، حين تفعلها الأكاديمية. رقم هاتف المستلم والرسالة",
  "Resend: email delivery": "Resend: إرسال البريد الإلكتروني",
  "Twilio: text messages, when an academy turns them on":
    "Twilio: الرسائل النصية، حين تفعلها الأكاديمية",
  "PostHog: product analytics, with consent. Opaque ids and usage events, never children's personal data":
    "PostHog: تحليلات المنتج، بموافقة. معرفات مبهمة وأحداث استخدام، ولا بيانات شخصية للأطفال أبدا",
  "PostHog: product analytics with consent, opaque ids only":
    "PostHog: تحليلات المنتج بموافقة، بمعرفات مبهمة فقط",
  "A region of its own: an academy there keeps its records, files and backups in that region. It opens after its storage, its outside services and a privacy assessment are signed off. Academies can ask to be told.":
    "منطقة خاصة بها: تحتفظ الأكاديمية هناك بسجلاتها وملفاتها ونسخها الاحتياطية في تلك المنطقة. تفتح بعد اعتماد تخزينها وخدماتها الخارجية وتقييم الخصوصية. يمكن للأكاديميات أن تطلب إبلاغها.",
  "A region of its own": "منطقة خاصة بها",
  "An academy there keeps its records, files and backups in that region":
    "تحتفظ الأكاديمية هناك بسجلاتها وملفاتها ونسخها الاحتياطية في تلك المنطقة",
  "Opens after its storage, its outside services and a privacy assessment are signed off. Academies can ask to be told":
    "تفتح بعد اعتماد تخزينها وخدماتها الخارجية وتقييم الخصوصية. يمكن للأكاديميات أن تطلب إبلاغها",
  "EU region": "منطقة الاتحاد الأوروبي",
  "A region of its own: an academy there keeps its records, files and backups in that region.":
    "منطقة خاصة بها: تحتفظ الأكاديمية هناك بسجلاتها وملفاتها ونسخها الاحتياطية في تلك المنطقة.",
  Demo: "تجريبية",
  "Fake data only": "بيانات وهمية فقط",
  "Sales demos and screenshots": "عروض المبيعات ولقطات الشاشة",
  "A real academy can never be created there": "لا يمكن إنشاء أكاديمية حقيقية هناك أبدا",
  "Hosted in Doha, Qatar: records, files, backups":
    "مستضافة في الدوحة، قطر: السجلات والملفات والنسخ الاحتياطية",
  "AI processing: processed, not used to train models":
    "معالجة الذكاء الاصطناعي: تعالج ولا تستخدم لتدريب النماذج",
  "Sub-processor location": "موقع المعالج الفرعي",
  "Future region": "منطقة مستقبلية",
  "Use Tab to move between places": "استخدم Tab للتنقل بين الأماكن",
  "Pause animation": "أوقف الحركة",
  "Play animation": "شغل الحركة",
  "Every place on the map, as a list": "كل مكان على الخريطة، في قائمة",
  "Global network:": "الشبكة العالمية:",
  "Cloudflare, website delivery, no academy data":
    "Cloudflare، لتسليم الموقع، دون بيانات أكاديميات",
  "Deployment platform:": "منصة النشر:",
  "Encore Cloud, deploying into Figentra's own Google Cloud project":
    "Encore Cloud، تنشر داخل مشروع Google Cloud الخاص بـ Figentra",
  "Also outside the hosting region:": "خارج منطقة الاستضافة أيضا:",
  "Stripe, Expo and Google Analytics 4 in the United States; Footbar, Better Stack and Sanity in the European Union; Unifonic in Saudi Arabia":
    "Stripe وExpo وGoogle Analytics 4 في الولايات المتحدة؛ وFootbar وBetter Stack وSanity في الاتحاد الأوروبي؛ وUnifonic في السعودية",
  "Off for now:": "متوقفة حاليا:",
  "reading scanned documents (Amazon Textract) and Google Wallet passes":
    "قراءة المستندات الممسوحة (Amazon Textract) وبطاقات Google Wallet",
  "All sub-processors": "كل المعالجين الفرعيين",
  "Who can see what": "من يرى ماذا",
  "Every look is limited, and logged": "كل اطلاع محدود، ومسجل",
  Roles: "الأدوار",
  "People see what their role allows": "يرى كل شخص ما يسمح به دوره",
  "Owners choose each person's role and the branches or teams it covers. A coach sees the athletes they coach; a medical record needs a medical role, which an owner or admin does not get by default.":
    "يختار المالك دور كل شخص والفروع أو الفرق التي يشملها. يرى المدرب اللاعبين الذين يدربهم؛ أما السجل الطبي فيحتاج دورا طبيا، ولا يحصل عليه المالك ولا الإداري افتراضيا.",
  "Roles scoped to the academy, a branch, a team or a person":
    "أدوار تشمل الأكاديمية أو فرعا أو فريقا أو شخصا",
  "Medical and safeguarding records only for the roles that need them":
    "السجلات الطبية وسجلات الحماية فقط للأدوار التي تحتاجها",
  "Academorix support can see an academy only after the academy allows it, for a set time":
    "لا يرى دعم Academorix أي أكاديمية إلا بعد أن تسمح بذلك، ولمدة محددة",
  "Confirm it's you before a sensitive action: exporting November pay with full bank details asks for a passkey or an authenticator code, and is recorded in the audit log.":
    "تأكد أنك أنت قبل أي إجراء حساس: تصدير رواتب نوفمبر مع تفاصيل الحسابات البنكية الكاملة يطلب مفتاح مرور أو رمز تطبيق المصادقة، ويسجل في سجل التدقيق.",
  "Before an export with bank details, staff confirm it's them.":
    "قبل تصدير يضم تفاصيل بنكية، يؤكد الموظف هويته.",
  "Changes recorded, values masked": "التغييرات مسجلة والقيم مخفية",
  "Every change is written to the audit log with who made it and when. Personal and special-category values stay hidden in the list; revealing them needs the right permission and a reason, and the reveal is logged too.":
    "كل تغيير يكتب في سجل التدقيق مع من أجراه ومتى. تبقى القيم الشخصية والحساسة مخفية في القائمة؛ وكشفها يحتاج الصلاحية المناسبة وسببا، ويسجل الكشف أيضا.",
  "Owners and admins read the audit log": "يقرأ المالكون والإداريون سجل التدقيق",
  "Families read who opened their own child's medical card, photos and reports":
    "تقرأ العائلات من فتح البطاقة الطبية لطفلها وصوره وتقاريره",
  "Log lines can't be edited or deleted": "لا يمكن تعديل أسطر السجل ولا حذفها",
  "An audit log entry for a safeguarding case update: status, assigned to and readers are hidden as special category, with a Reveal values button.":
    "إدخال في سجل التدقيق عن تحديث قضية حماية: الحالة والمكلف والقراء مخفية بوصفها بيانات حساسة، مع زر كشف القيم.",
  "Special-category values stay hidden until someone gives a reason.":
    "تبقى القيم الحساسة مخفية إلى أن يذكر أحدهم سببا.",
  "Every provider that touches personal data, grouped by purpose, with the data each one sees and where it is processed. It matches Annex C of our DPA.":
    "كل مزود يتعامل مع بيانات شخصية، مصنفا بحسب الغرض، مع البيانات التي يراها كل منهم وأين تعالج. وتطابق القائمة الملحق (ج) من اتفاقية معالجة البيانات الخاصة بنا.",
  Data: "البيانات",
  Location: "الموقع",
  Provider: "المزود",
  "Core infrastructure": "البنية التحتية الأساسية",
  "Amazon Web Services": "Amazon Web Services",
  "Service logs and traces": "سجلات الخدمات وتتبعها",
  "Set out in our DPA": "مبينة في اتفاقية معالجة البيانات لدينا",
  Encore: "Encore",
  "Website traffic; forms pass through to our hosting region":
    "حركة الموقع؛ وتمر النماذج إلى منطقة الاستضافة لدينا",
  "Contact details removed. Not used to train models":
    "تحذف بيانات التواصل. لا تستخدم لتدريب النماذج",
  "Same rules. Not used to train models": "القواعد نفسها. لا تستخدم لتدريب النماذج",
  "Card payments": "المدفوعات بالبطاقة",
  "Payer billing details, payout details": "بيانات فوترة الدافع وبيانات التحويل",
  "Email, SMS and push": "البريد والرسائل النصية والإشعارات",
  "Recipient address and message": "عنوان المستلم والرسالة",
  "Recipient phone number and message": "رقم هاتف المستلم والرسالة",
  Unifonic: "Unifonic",
  "Device token and notification text": "رمز الجهاز ونص الإشعار",
  Reliability: "الموثوقية",
  "Email address, if you subscribe": "البريد الإلكتروني، إذا اشتركت",
  "Product and website": "المنتج والموقع",
  "Opaque ids and usage events, no personal data": "معرفات مبهمة وأحداث استخدام، دون بيانات شخصية",
  Wearables: "الأجهزة القابلة للارتداء",
  "Independent certification is next. We are preparing for SOC 2 Type I, starting with an independent review of how our controls are designed. Until then, our security questionnaire and DPA are available on request.":
    "الشهادة المستقلة هي الخطوة التالية. نستعد للحصول على SOC 2 النوع الأول، بدءا بمراجعة مستقلة لكيفية تصميم ضوابطنا. وإلى ذلك الحين، يتوفر استبيان الأمان واتفاقية معالجة البيانات عند الطلب.",
  "An independent auditor reviews how our controls are designed. This page shows the report date once it is issued.":
    "يراجع مدقق مستقل كيفية تصميم ضوابطنا. تعرض هذه الصفحة تاريخ التقرير فور صدوره.",
  Preparing: "قيد الإعداد",
  "Academies are the data controller; we process data on their behalf. Our DPA sets out how, including the UAE and Saudi personal data protection laws and GDPR-style terms.":
    "الأكاديميات هي المتحكم بالبيانات، ونحن نعالجها نيابة عنها. تبين اتفاقية معالجة البيانات كيف نفعل ذلك، بما في ذلك قوانين حماية البيانات الشخصية في الإمارات والسعودية وشروط على نمط GDPR.",
  "Takes a minute. We send the DPA to your work email.":
    "يستغرق دقيقة. نرسل الاتفاقية إلى بريد عملك.",
  "Security: how one academy is kept apart from another": "الأمان: كيف نفصل أكاديمية عن أخرى",
  "Tenant isolation, encryption, roles, sign-in, staff checks, the audit log and support access at Academorix, and what comes next for certification.":
    "عزل المستأجرين، والتشفير، والأدوار، وتسجيل الدخول، وفحوص الموظفين، وسجل التدقيق، والوصول للدعم في Academorix، وما يأتي بعد ذلك في الشهادات.",
  "For IT, procurement and data protection officers":
    "لفرق التقنية والمشتريات ومسؤولي حماية البيانات",
  "One bug must never open another academy's records":
    "لا يجوز لخلل واحد أن يفتح سجلات أكاديمية أخرى",
  "Academies trust us with children's records. This is how they are protected, who can open them, and how you can check. We say what is built, and what comes next.":
    "تأتمننا الأكاديميات على سجلات الأطفال. هذه طريقة حمايتها، ومن يستطيع فتحها، وكيف تتحقق بنفسك. نقول ما هو مبني، وما يأتي لاحقا.",
  "Request our security pack": "اطلب حزمة الأمان لدينا",
  "The layers a request passes through: sign-in, session, roles, database, encryption and log":
    "الطبقات التي يمر بها الطلب: تسجيل الدخول، والجلسة، والأدوار، وقاعدة البيانات، والتشفير، والسجل",
  "Sign-in": "تسجيل الدخول",
  "Your own sign-in, or UAE PASS. Admins also need a second step.":
    "تسجيل دخولك الخاص، أو UAE PASS. ويحتاج الإداريون خطوة ثانية أيضا.",
  "Second step required": "الخطوة الثانية مطلوبة",
  Session: "الجلسة",
  "The academy comes from your signed-in session, never from a request.":
    "تأتي الأكاديمية من جلسة تسجيل دخولك، لا من الطلب أبدا.",
  "Each person sees only what their role opens. Owners and admins cannot read safeguarding cases.":
    "يرى كل شخص ما يفتحه دوره فقط. ولا يستطيع المالكون والإداريون قراءة قضايا الحماية.",
  "Rota only": "للمناوبين فقط",
  Database: "قاعدة البيانات",
  "Row-level security on every academy table. A forgotten filter returns nothing.":
    "أمان على مستوى الصف في كل جدول أكاديمية. أي مرشح منسي لا يعيد شيئا.",
  "Checked on every row": "يفحص في كل صف",
  "Encryption and log": "التشفير والسجل",
  "TLS in transit, encrypted at rest. Every read of a child's sensitive record is logged.":
    "TLS أثناء النقل، وتشفير عند التخزين. وكل اطلاع على سجل حساس لطفل يسجل.",
  "Logged with a reason": "يسجل مع السبب",
  "The access log: every staff read of a child's sensitive records, with who, what and when. Dr Leila Farouk opened a medical card, Sara Nasser a safeguarding record and Omar Haddad a medical card; the reason given for the first is a pre-session check before U14 Basketball at 16:30.":
    "سجل الوصول: كل اطلاع من موظف على سجلات الطفل الحساسة، مع من وماذا ومتى. فتحت د. ليلى فاروق بطاقة طبية، وسارة ناصر سجل حماية، وعمر حداد بطاقة طبية؛ والسبب المذكور للأولى فحص قبل حصة كرة السلة تحت 14 سنة عند 16:30.",
  "Sample data: the access log of an invented academy.":
    "بيانات تجريبية: سجل الوصول لأكاديمية مختلقة.",
  "Walled twice": "محصنة مرتين",
  "The application and the database each keep academies apart.":
    "يفصل التطبيق وقاعدة البيانات كل منهما بين الأكاديميات.",
  "Opened on the record": "يفتح بتسجيل رسمي",
  "Every read of a child's sensitive records is logged, with a reason.":
    "كل اطلاع على سجلات الطفل الحساسة يسجل مع السبب.",
  "Kept in one hosting region": "محفوظة في منطقة استضافة واحدة",
  "Records, files, video and backups.": "السجلات والملفات والفيديو والنسخ الاحتياطية.",
  "Where, exactly": "أين بالضبط",
  "One academy never sees another": "لا ترى أي أكاديمية أخرى",
  "Children's records are the point of the product, so the wall between academies is built twice. A mistake in one layer is caught by the other.":
    "سجلات الأطفال هي جوهر المنتج، لذلك بني الجدار بين الأكاديميات مرتين. وأي خطأ في طبقة تلتقطه الأخرى.",
  "Academy comes from the session, never from a request": "تأتي الأكاديمية من الجلسة، لا من الطلب",
  "Row-level security on every academy table": "أمان على مستوى الصف في كل جدول أكاديمية",
  "A forgotten filter returns nothing": "أي مرشح منسي لا يعيد شيئا",
  "Tested on every service before it ships": "يختبر في كل خدمة قبل إطلاقها",
  "A request": "طلب",
  "Open the U12 Girls register": "افتح سجل الحضور لبنات تحت 12 سنة",
  "The application asks who you are": "يسأل التطبيق: من أنت؟",
  "The academy comes from your signed-in session. A request can name an academy, but it is never believed.":
    "تأتي الأكاديمية من جلسة تسجيل دخولك. يمكن للطلب أن يذكر أكاديمية، لكنه لا يصدق أبدا.",
  "The database checks every row again": "قاعدة البيانات تفحص كل صف مرة أخرى",
  "Row-level security is on for every academy table. A filter that someone forgets returns nothing, not someone else's rows.":
    "الأمان على مستوى الصف مفعل في كل جدول أكاديمية. المرشح الذي ينساه أحدهم لا يعيد شيئا، لا صفوف غيرك.",
  "Its own rows": "صفوفها هي",
  "Another academy": "أكاديمية أخرى",
  "No rows. Not even a count.": "لا صفوف. ولا حتى عدد.",
  "Two checks.": "فحصان.",
  "The second one is in the database, so it holds even when application code is wrong.":
    "والثاني في قاعدة البيانات، فيصمد حتى لو أخطأ كود التطبيق.",
  Encryption: "التشفير",
  "Encrypted on the way and at rest": "مشفرة أثناء النقل وعند التخزين",
  "Everything that moves is wrapped in TLS, and everything stored is encrypted: databases, backups and the files families upload.":
    "كل ما يتحرك مغلف بـ TLS، وكل ما يخزن مشفر: قواعد البيانات والنسخ الاحتياطية والملفات التي ترفعها العائلات.",
  "TLS for every connection to the console, apps and website":
    "TLS لكل اتصال بوحدة التحكم والتطبيقات والموقع",
  "Databases, backups and file storage encrypted at rest":
    "قواعد البيانات والنسخ الاحتياطية وتخزين الملفات مشفرة عند التخزين",
  "Files kept in a private store, opened by short-lived signed links, never public addresses":
    "الملفات في مخزن خاص، تفتح بروابط موقعة قصيرة العمر، ولا عناوين عامة أبدا",
  "Uploads scanned before anyone can open them": "تفحص الملفات المرفوعة قبل أن يتمكن أحد من فتحها",
  "Bank details masked everywhere; a full value leaves only in an audited export":
    "التفاصيل البنكية مخفية في كل مكان؛ ولا تخرج القيمة الكاملة إلا في تصدير مدقق",
  "Backups in the console's data settings: automatic backups of databases and files in the UAE, point-in-time recovery on, restore rehearsal scheduled, and encryption in transit and at rest.":
    "النسخ الاحتياطية في إعدادات البيانات بوحدة التحكم: نسخ احتياطي تلقائي لقواعد البيانات والملفات في الإمارات، واستعادة إلى أي لحظة مفعلة، وتدريب على الاستعادة مجدول، وتشفير أثناء النقل وعند التخزين.",
  "sit in the same hosting region as the records, with point-in-time recovery.":
    "تقع في منطقة الاستضافة نفسها التي تقع فيها السجلات، مع استعادة إلى أي لحظة.",
  "Access control and roles": "التحكم بالوصول والأدوار",
  "Each person sees what their job needs": "يرى كل شخص ما تحتاجه مهمته",
  "Roles say what a person can do, and a team or branch says where. Medical notes and safeguarding cases sit behind their own restricted permissions that no role inherits by default.":
    "الدور يحدد ما يستطيع الشخص فعله، والفريق أو الفرع يحدد أين. الملاحظات الطبية وقضايا الحماية خلف صلاحيات مقيدة خاصة بها لا يرثها أي دور افتراضيا.",
  "Owner, admin, coach, front desk, finance and medical, or a custom role":
    "مالك، إداري، مدرب، استقبال، مالية، طبي، أو دور مخصص",
  "Reach by academy, branch or team": "نطاق الوصول بحسب الأكاديمية أو الفرع أو الفريق",
  "Preview the app as any role before you grant it": "عاين التطبيق بأي دور قبل منحه",
  "Changes to a role are written to the audit log": "تغييرات الأدوار تكتب في سجل التدقيق",
  "Roles and permissions: admin, coach, front desk and finance against seeing athletes, editing after the day, refunding a payment, and reading clinical notes or safeguarding cases, which no role has. Coaches see their own teams.":
    "الأدوار والصلاحيات: الإداري والمدرب والاستقبال والمالية مقابل رؤية اللاعبين، والتعديل بعد انتهاء اليوم، واسترداد دفعة، وقراءة الملاحظات السريرية أو قضايا الحماية، وهذه لا يملكها أي دور. يرى المدربون فرقهم فقط.",
  "The app hides what you cannot do, and the server answers anyway.":
    "التطبيق يخفي ما لا تستطيع فعله، والخادم يجيب على أي حال.",
  "Permissions are decided by the server.": "الصلاحيات يقررها الخادم.",
  "Strong sign-in without a wall of rules": "دخول قوي دون جدار من القواعد",
  "Email first, then a passkey or an authenticator code. Academies can require a second step for every admin, and sensitive actions ask again.":
    "البريد أولا، ثم مفتاح مرور أو رمز من تطبيق المصادقة. يمكن للأكاديميات إلزام كل إداري بخطوة ثانية، وتطلب الإجراءات الحساسة تأكيدا جديدا.",
  "Passkeys, email, Google, Apple and UAE PASS": "مفاتيح المرور والبريد وGoogle وApple وUAE PASS",
  "Second step required for admins when you choose": "خطوة ثانية إلزامية للإداريين متى اخترت",
  "Step-up before sensitive actions": "تأكيد إضافي قبل الإجراءات الحساسة",
  "Sessions end on sign-out, and the device key is cleared":
    "تنتهي الجلسات عند تسجيل الخروج، ويمسح مفتاح الجهاز",
  "Sign in to Elite Sports Academy: an email field, continue with email, use a passkey, Google, Apple and UAE PASS, and a second step required for admins.":
    "تسجيل الدخول إلى Elite Sports Academy: حقل بريد إلكتروني، ومتابعة بالبريد، واستخدام مفتاح مرور، وGoogle وApple وUAE PASS، وخطوة ثانية إلزامية للإداريين.",
  "Sample sign-in.": "نموذج لتسجيل الدخول.",
  "Know who is working with children": "اعرف من يعمل مع الأطفال",
  "Every staff member has one approved official photo and credentials with dates. Families and athletes keep drawn avatars, so a child's face is never the face of the product.":
    "لكل موظف صورة رسمية معتمدة واحدة ومستندات اعتماد بتواريخ. وتحتفظ العائلات واللاعبون بصور رمزية مرسومة، فلا يكون وجه طفل هو وجه المنتج أبدا.",
  "One approved official photo shown with a verified mark":
    "صورة رسمية معتمدة واحدة تظهر مع علامة توثيق",
  "Background check, coaching licence and first aid with expiry dates":
    "فحص خلفية ورخصة تدريب وإسعافات أولية بتواريخ انتهاء",
  "Assignment warns or blocks when a credential lapses":
    "التكليف ينبه أو يمنع عند انتهاء صلاحية مستند",
  "Identity checks for adults are coming as an add-on, {{price:meter.checks.identity}} a check":
    "فحوص هوية البالغين قادمة كإضافة، بسعر {{price:meter.checks.identity}} للفحص",
  "UAE background checks follow as an add-on, {{price:meter.checks.background}} a check":
    "فحوص الخلفية في الإمارات تأتي لاحقا كإضافة، بسعر {{price:meter.checks.background}} للفحص",
  "Staff record of Omar Haddad, head coach at Downtown Sports Park, with his official photo approved, a valid background check and coaching licence, and first aid expiring on 22 November.":
    "سجل الموظف عمر حداد، المدرب الرئيسي في Downtown Sports Park، بصورته الرسمية المعتمدة، وفحص خلفية ساري، ورخصة تدريب، وإسعافات أولية تنتهي في 22 نوفمبر.",
  "Identity and background checks are Coming.": "فحوص الهوية والخلفية قريبا.",
  "Sample staff record.": "نموذج لسجل موظف.",
  "Every opening is on the record": "كل اطلاع مسجل",
  "The audit log is tamper-evident and written by the server. Personal and special-category values stay masked until someone with permission gives a reason, and that reveal is logged too.":
    "سجل التدقيق مقاوم للتلاعب ويكتبه الخادم. تبقى القيم الشخصية والحساسة مخفية إلى أن يذكر صاحب الصلاحية سببا، ويسجل الكشف أيضا.",
  "Who, what, when and the reason, with before and after for changes":
    "من ومتى وماذا والسبب، مع القيمة قبل التغيير وبعده",
  "Masked values, revealed only with a reason": "قيم مخفية، لا تكشف إلا بسبب",
  "Families read every staff view of their own child's records":
    "تقرأ العائلات كل اطلاع من الموظفين على سجلات طفلها",
  "Safeguarding reads are logged and hidden from the family's view":
    "اطلاعات سجلات الحماية مسجلة ومخفية عن عرض العائلة",
  "Kept for seven years": "محفوظ سبع سنوات",
  "Read the access log": "اقرأ سجل الوصول",
  "The access log: Dr Leila Farouk opened a medical card for a pre-session check, Sara Nasser a safeguarding record for case evidence (rota only), Omar Haddad a medical card while on duty, and Mariam Saleh updated a pay profile with the values hidden.":
    "سجل الوصول: فتحت د. ليلى فاروق بطاقة طبية لفحص قبل الحصة، وسارة ناصر سجل حماية لأدلة قضية (للمناوبين فقط)، وعمر حداد بطاقة طبية أثناء مناوبته، وحدثت مريم صالح ملف راتب مع إخفاء القيم.",
  "a family reads for its own child, and an admin reads for the academy.":
    "تقرأه العائلة لطفلها، ويقرؤه الإداري للأكاديمية.",
  "The access log": "سجل الوصول",
  "Support access": "الوصول للدعم",
  "We see your academy only when you say so": "لا نرى أكاديميتك إلا حين تقول ذلك",
  "Academorix staff have no standing access to an academy's records. You allow it, for a set time and a stated reason, and every request made in the session is recorded.":
    "لا يملك موظفو Academorix وصولا دائما إلى سجلات أي أكاديمية. أنت تسمح به، لمدة محددة وبسبب معلن، ويسجل كل طلب يجرى خلال الجلسة.",
  "Time-boxed grants you can withdraw at any moment": "منح محدد المدة يمكنك سحبه في أي لحظة",
  "Each request logged with method, page and outcome": "كل طلب مسجل بطريقته وصفحته ونتيجته",
  "Special-category pages redacted in the activity view":
    "صفحات البيانات الحساسة تحجب في عرض النشاط",
  "Our support chat runs on our own servers and receives only a user id, role, academy name, plan and language":
    "تعمل دردشة الدعم لدينا على خوادمنا، ولا تستلم سوى معرف المستخدم والدور واسم الأكاديمية والباقة واللغة",
  "Support access settings: a grant for a support ticket that ends in 2 hours, allowed by Mariam Saleh with a reason, with buttons to withdraw it now or see what was opened, and the support session lines.":
    "إعدادات الوصول للدعم: منح لتذكرة دعم ينتهي خلال ساعتين، سمحت به مريم صالح مع سبب، مع أزرار لسحبه الآن أو لرؤية ما فتح، وأسطر جلسة الدعم.",
  "The session lines are shown to your owners and admins.":
    "تظهر أسطر الجلسة لمالكي أكاديميتك وإدارييها.",
  "Sample grant.": "نموذج لمنح وصول.",
  "Incident response": "الاستجابة للحوادث",
  "If something goes wrong, you hear it from us first": "إن حدث خلل، تسمع منا أولا",
  "A written plan, practised, with one rule: the academy is told directly, and told the truth.":
    "خطة مكتوبة ومجربة بقاعدة واحدة: تبلغ الأكاديمية مباشرة، وتبلغ بالحقيقة.",
  "Detect and contain": "الرصد والاحتواء",
  "Alerts reach the engineers on call, and the affected service is isolated first.":
    "تصل التنبيهات إلى المهندسين المناوبين، وتعزل الخدمة المتأثرة أولا.",
  "Tell the academy": "إبلاغ الأكاديمية",
  "Affected academies hear from us directly, with what happened and what it touched.":
    "تسمع الأكاديميات المتأثرة منا مباشرة، بما حدث وما طاله.",
  "Fix and verify": "الإصلاح والتحقق",
  "We repair the cause, restore from backup if needed and check the result.":
    "نصلح السبب، ونستعيد من النسخ الاحتياطي عند الحاجة، ونتحقق من النتيجة.",
  "Learn in the open": "نتعلم علنا",
  "A written review follows, and the fix goes into the tests so it stays fixed.":
    "تتبعها مراجعة مكتوبة، ويدخل الإصلاح في الاختبارات حتى يبقى مصلحا.",
  "Found something? Tell us": "وجدت شيئا؟ أخبرنا",
  "We welcome good-faith research and answer every report. Our security contact is published in a security.txt file on the site, with the details of how to reach us and how we reply.":
    "نرحب بالأبحاث بحسن نية ونرد على كل بلاغ. جهة الاتصال الأمنية لدينا منشورة في ملف security.txt على الموقع، مع تفاصيل كيفية الوصول إلينا وكيف نرد.",
  "Read security.txt": "اقرأ security.txt",
  "Report it privately": "أبلغ عنه بسرية",
  "Send what you found and how to repeat it. Please do not read or change other people's data.":
    "أرسل ما وجدته وكيف يمكن تكراره. ونرجو ألا تقرأ بيانات الآخرين أو تغيرها.",
  "We reply and fix": "نرد ونصلح",
  "You get an acknowledgement, updates while we work, and credit when the fix ships if you want it.":
    "تصلك إفادة بالاستلام، وتحديثات أثناء العمل، وذكر اسمك عند صدور الإصلاح إن رغبت.",
  "Certification roadmap": "خارطة الشهادات",
  "Independent certification is next": "الشهادة المستقلة هي الخطوة التالية",
  "We are preparing for SOC 2 Type I, followed by an independent penetration test. We will claim each one on the day it exists, and not before.":
    "نستعد للحصول على SOC 2 النوع الأول، ثم اختبار اختراق مستقل. وسنعلن عن كل منهما يوم يتحقق، لا قبله.",
  "Working practices": "ممارسات العمل",
  "Data processing agreement signed on request": "اتفاقية معالجة البيانات توقع عند الطلب",
  "Security questionnaires answered during onboarding": "نجيب عن استبيانات الأمان أثناء الانضمام",
  "Isolation, audit log and backups tested": "العزل وسجل التدقيق والنسخ الاحتياطية مختبرة",
  "Child safety commitments written down": "التزامات سلامة الأطفال مكتوبة",
  "We are preparing for SOC 2 Type I, the first independent report on how we run security":
    "نستعد للحصول على SOC 2 النوع الأول، أول تقرير مستقل عن كيفية إدارتنا للأمان",
  "Policies and evidence are being collected now": "تجمع السياسات والأدلة الآن",
  "The trust centre will say the day the report exists":
    "سيذكر مركز الثقة اليوم الذي يصدر فيه التقرير",
  Then: "ثم",
  "Independent penetration test": "اختبار اختراق مستقل",
  "A test by an independent firm, with findings summarised for customers":
    "اختبار تجريه شركة مستقلة، مع ملخص للنتائج للعملاء",
  "A sub-processor list you can subscribe to": "قائمة معالجين فرعيين يمكنك الاشتراك فيها",
  "A public status page with incident history": "صفحة حالة عامة مع سجل للحوادث",
  "Who helps us run it": "من يساعدنا في التشغيل",
  "Our providers, by name": "مزودونا بالاسم",
  "Each provider does one job and receives only what that job needs. A full, subscribable list is coming, and the data residency page shows where each one sits.":
    "يؤدي كل مزود مهمة واحدة ولا يتلقى إلا ما تحتاجه تلك المهمة. وقائمة كاملة يمكن الاشتراك فيها قادمة، وتبين صفحة إقامة البيانات مكان كل منهم.",
  "Send us your security questionnaire": "أرسل لنا استبيان الأمان الخاص بك",
  "Data residency: where your children's data lives": "إقامة البيانات: أين تعيش بيانات أطفالك",
  "Academy records, files, video and backups are hosted on Google Cloud in Doha, Qatar, with a planned move to AWS in the UAE. What leaves the hosting region, and why.":
    "سجلات الأكاديمية وملفاتها وفيديوهاتها ونسخها الاحتياطية مستضافة على Google Cloud في الدوحة، قطر، مع نقل مخطّط له إلى AWS في الإمارات. ما الذي يغادر منطقة الاستضافة ولماذا.",
  "For procurement and data protection officers": "لفرق المشتريات ومسؤولي حماية البيانات",
  "Records, files, video and backups are hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move them to Amazon Web Services in the UAE (region me-central-1), with at least 14 days' written notice. A few things leave the hosting region for a stated reason, and this page names every one.":
    "تُستضاف السجلات والملفات والفيديو والنسخ الاحتياطية على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات (المنطقة me-central-1)، مع إشعار كتابي قبل 14 يوماً على الأقل. وتغادر منطقة الاستضافة أشياء قليلة لسبب معلن، وتسمي هذه الصفحة كل واحدة منها.",
  "Read the security page": "اقرأ صفحة الأمان",
  "A map of where data lives: Doha, Qatar is live, Saudi Arabia is coming, and the Assistant processes in the United States or the EU only when an academy turns it on":
    "خريطة توضح أين تعيش البيانات: الدوحة، قطر تعمل، والسعودية قادمة، ويعالج المساعد في الولايات المتحدة أو الاتحاد الأوروبي فقط حين تفعله الأكاديمية",
  "Google Cloud me-central1. Records, files, video and backups.":
    "Google Cloud me-central1. السجلات والملفات والفيديو والنسخ الاحتياطية.",
  "Its own cell. Target: December 2026.": "خلية خاصة بها. الموعد المستهدف: ديسمبر 2026.",
  "EU, Stockholm": "الاتحاد الأوروبي، ستوكهولم",
  "The Assistant only, when it is on.": "للمساعد فقط، حين يكون مفعلا.",
  "The Assistant only, when it is on. Not used to train models.":
    "للمساعد فقط، حين يكون مفعلا. لا يستخدم لتدريب النماذج.",
  "US and EU": "الولايات المتحدة والاتحاد الأوروبي",
  "The Assistant only, when on": "للمساعد فقط، حين يكون مفعلا",
  "Product analytics receive opaque ids. Names, photos and medical notes never leave the product.":
    "تتلقى تحليلات المنتج معرفات مبهمة. أما الأسماء والصور والملاحظات الطبية فلا تغادر المنتج أبدا.",
  "Yours to take": "بياناتك لك",
  "Where each kind is kept": "أين يحفظ كل نوع",
  "Shown in your own settings, checked daily": "يظهر في إعداداتك، ويفحص يوميا",
  "You do not have to take this page's word for it. The console lists each kind of data, where it is stored and where it is processed.":
    "لا يلزمك أن تصدق كلام هذه الصفحة. تعرض وحدة التحكم كل نوع من البيانات، وأين يخزن وأين يعالج.",
  "Hosted in Doha, Qatar: records, files, video, backups and logs":
    "مستضافة في الدوحة، قطر: السجلات والملفات والفيديو والنسخ الاحتياطية والسجلات",
  "One exception, switched off by one toggle": "استثناء واحد، يغلق بمفتاح واحد",
  "Where each kind of data is kept, checked today: athlete, family and staff records, attendance, schedule and money, documents, photos and files, video and video analysis, and backups and activity logs are stored and processed in the UAE; Assistant questions are processed in the United States or European Union as the one exception, with a switch to turn the Assistant off.":
    "أين يحفظ كل نوع من البيانات، وقد فحص اليوم: سجلات اللاعبين والعائلات والموظفين، والحضور والجدول والمال، والمستندات، والصور والملفات، والفيديو وتحليله، والنسخ الاحتياطية وسجلات النشاط، كلها مخزنة ومعالجة في الإمارات؛ وأسئلة المساعد تعالج في الولايات المتحدة أو الاتحاد الأوروبي بوصفها الاستثناء الوحيد، مع مفتاح لإيقاف المساعد.",
  "Every academy sees where each kind of its data is kept, checked every day. Sample data.":
    "ترى كل أكاديمية أين يحفظ كل نوع من بياناتها، ويفحص ذلك يوميا. بيانات تجريبية.",
  "In your settings.": "في إعداداتك.",
  "Your region: United Arab Emirates, covering all 3 branches, chosen at sign-up by the owner and changed only by migration with us; links to export all academy data, download the data report and see who viewed what.":
    "منطقتك: الإمارات العربية المتحدة، وتشمل 3 فروع، اختارها المالك عند التسجيل ولا تتغير إلا بنقل نجريه معك؛ مع روابط لتصدير كل بيانات الأكاديمية وتنزيل تقرير البيانات ومعرفة من اطلع على ماذا.",
  "Regional cells": "الخلايا الإقليمية",
  "One region per academy, a cell of its own": "منطقة واحدة لكل أكاديمية، وخلية خاصة بها",
  "Each region has its own databases, files and backups. Between regions we share only a list of web addresses and the region each belongs to, with no names and no people.":
    "لكل منطقة قواعد بياناتها وملفاتها ونسخها الاحتياطية. وبين المناطق نشارك فقط قائمة بعناوين الويب ومنطقة كل منها، دون أسماء ودون أشخاص.",
  "Google Cloud me-central1. Records, files, video, backups and the audit log for every academy, with its own databases.":
    "Google Cloud me-central1. السجلات والملفات والفيديو والنسخ الاحتياطية وسجل التدقيق لكل أكاديمية، بقواعد بياناتها الخاصة.",
  "Where new academies are created": "أين تنشأ الأكاديميات الجديدة",
  "A cell of its own, so an academy there keeps its records, files and backups in the Kingdom.":
    "خلية خاصة بها، فتحتفظ الأكاديمية هناك بسجلاتها وملفاتها ونسخها الاحتياطية داخل المملكة.",
  "Target: December 2026": "الموعد المستهدف: ديسمبر 2026",
  "Opens when its storage, outside services and privacy assessment are signed off":
    "تفتح عند اعتماد تخزينها وخدماتها الخارجية وتقييم الخصوصية",
  "ZATCA e-invoices follow with it": "وتتبعها فواتير ZATCA الإلكترونية",
  "A cell of its own for academies that need to be kept in the EU.":
    "خلية خاصة بها للأكاديميات التي تحتاج إلى البقاء داخل الاتحاد الأوروبي.",
  "Same design as the Doha cell": "التصميم نفسه كما في خلية الدوحة",
  "Academies can ask to be told when it opens": "يمكن للأكاديميات أن تطلب إبلاغها عند افتتاحها",
  "What leaves the hosting region, and why": "ما يغادر منطقة الاستضافة، ولماذا",
  "A short list, each with a reason": "قائمة قصيرة، لكل بند سبب",
  "Everything else stays in the cell. These are the services that need a piece of data to do their job, and what each one receives.":
    "كل شيء آخر يبقى في الخلية. هذه هي الخدمات التي تحتاج قطعة من البيانات لتؤدي عملها، وما يتلقاه كل منها.",
  "A question with contact details and ID numbers removed. Never medical or safeguarding records, and a child's data only with the family's AI consent. The answer comes back and nothing is stored there.":
    "سؤال بعد حذف بيانات التواصل وأرقام الهوية منه. لا سجلات طبية ولا سجلات حماية أبدا، وبيانات الطفل فقط بموافقة العائلة على الذكاء الاصطناعي. تعود الإجابة ولا يخزن هناك شيء.",
  "United States or EU (Stockholm)": "الولايات المتحدة أو الاتحاد الأوروبي (ستوكهولم)",
  "Payments are made through Stripe, to the academy's own account.":
    "تتم المدفوعات عبر Stripe، إلى حساب الأكاديمية نفسها.",
  "Payment details, never stored by us": "بيانات الدفع، ولا نخزنها نحن أبدا",
  "Email and text messages": "البريد والرسائل النصية",
  "The recipient's address or number and the message, to deliver it. Academies can connect their own provider.":
    "عنوان المستلم أو رقمه والرسالة، لتسليمها. ويمكن للأكاديميات ربط مزودها الخاص.",
  "Own provider free to connect": "ربط مزودك الخاص مجاني",
  "Opaque ids and usage events with consent; children's personal data never.":
    "معرفات مبهمة وأحداث استخدام بموافقة؛ ولا بيانات شخصية للأطفال أبدا.",
  "Consent first": "الموافقة أولا",
  "Wearables, football only": "الأجهزة القابلة للارتداء، كرة القدم فقط",
  "Measured session data from Footbar, only after a guardian's recorded consent.":
    "بيانات جلسات مقاسة من Footbar، فقط بعد موافقة مسجلة من ولي الأمر.",
  "Guardian consent": "موافقة ولي الأمر",
  "Only people with a role in your academy": "فقط من له دور في أكاديميتك",
  "Each person opens only what their role allows, and every read of a child's sensitive record is logged with a reason. Academorix staff open an academy only through a support session that the academy grants.":
    "يفتح كل شخص ما يسمح به دوره فقط، وكل اطلاع على سجل حساس لطفل يسجل مع السبب. ولا يفتح موظفو Academorix أكاديمية إلا عبر جلسة دعم تمنحها الأكاديمية.",
  "Access by role, inside your academy and your branches":
    "الوصول بحسب الدور، داخل أكاديميتك وفروعك",
  "Support access only when your owner or admin grants it, and what was opened is listed":
    "وصول الدعم فقط حين يمنحه المالك أو الإداري، وما فتح يظهر في قائمة",
  "Owners and admins cannot read safeguarding cases or clinical notes":
    "لا يستطيع المالكون والإداريون قراءة قضايا الحماية ولا الملاحظات السريرية",
  "Families can read who viewed their child's data":
    "تستطيع العائلات قراءة من اطلع على بيانات طفلها",
  "The Assistant thinks elsewhere. Your records stay put.":
    "المساعد يفكر في مكان آخر. وسجلاتك تبقى في مكانها.",
  "AI is on from day one for every academy, and one switch turns it off. Processing runs in the US or EU, and is not used to train models.":
    "الذكاء الاصطناعي مفعل من اليوم الأول لكل أكاديمية، ومفتاح واحد يوقفه. تجري المعالجة في الولايات المتحدة أو الاتحاد الأوروبي، ولا تستخدم لتدريب النماذج.",
  "A question": "سؤال",
  "Someone asks the Assistant something in the app, in one of nine places.":
    "يسأل أحدهم المساعد شيئا في التطبيق، في واحد من تسعة أماكن.",
  "Contact details removed": "حذف بيانات التواصل",
  "Email addresses and ID numbers are stripped before anything leaves the hosting region.":
    "تحذف عناوين البريد وأرقام الهوية قبل أن يغادر أي شيء منطقة الاستضافة.",
  "Processed, not stored": "تعالج ولا تخزن",
  "The model reads the facts it needs in the US or EU, and keeps nothing.":
    "يقرأ النموذج الوقائع التي يحتاجها في الولايات المتحدة أو الاتحاد الأوروبي، ولا يحتفظ بشيء.",
  "The answer comes back": "تعود الإجابة",
  "It appears in the app with its sources. Your records never moved.":
    "تظهر في التطبيق مع مصادرها. وسجلاتك لم تتحرك.",
  "The rules": "القواعد",
  "Contact details and ID numbers removed before sending":
    "تحذف بيانات التواصل وأرقام الهوية قبل الإرسال",
  "Never medical or safeguarding records": "لا سجلات طبية ولا سجلات حماية أبدا",
  "A child's data only with the family's AI consent":
    "بيانات الطفل فقط بموافقة العائلة على الذكاء الاصطناعي",
  "Under-18 athletes never use the Assistant": "اللاعبون دون 18 سنة لا يستخدمون المساعد أبدا",
  "Not used to train models, by us or by the provider":
    "لا تستخدم لتدريب النماذج، لا منا ولا من المزود",
  "Switch it off and all processing outside the hosting region stops":
    "أوقفه فتتوقف كل معالجة خارج منطقة الاستضافة",
  "Your data, your tools": "بياناتك وأدواتك",
  "Take it, check it, or close it": "خذها، أو تحقق منها، أو أغلقها",
  "After an academy closes, records are kept only for the periods the law and good practice ask: money records five years, safeguarding seven years, the audit log seven years.":
    "بعد إغلاق الأكاديمية، لا تحفظ السجلات إلا للمدد التي يطلبها القانون والممارسة الجيدة: السجلات المالية خمس سنوات، وسجلات الحماية سبع سنوات، وسجل التدقيق سبع سنوات.",
  "Export all academy data": "صدر كل بيانات الأكاديمية",
  "Everything an academy holds, in files you can keep, whenever you ask.":
    "كل ما تحتفظ به الأكاديمية، في ملفات تحتفظ بها، متى طلبت.",
  "Download the data report": "نزل تقرير البيانات",
  "A report of where each kind of data is kept, checked every day.":
    "تقرير بمكان حفظ كل نوع من البيانات، يفحص كل يوم.",
  "Who viewed what": "من اطلع على ماذا",
  "The access log for the academy, and the family's view of its own child.":
    "سجل الوصول للأكاديمية، وعرض العائلة لسجلات طفلها.",
  "Close the academy": "أغلق الأكاديمية",
  "Close it and receive an erasure certificate once the retention periods end.":
    "أغلقها واستلم شهادة محو بعد انتهاء مدد الاحتفاظ.",
  "Messages are kept seven years for a child and two years for an adult, then purged.":
    "تحفظ الرسائل سبع سنوات للطفل وسنتين للبالغ، ثم تمحى.",
  "What procurement teams ask first": "ما تسأل عنه فرق المشتريات أولا",
  "Can we choose the region?": "هل نستطيع اختيار المنطقة؟",
  "The region is chosen at sign-up by the owner. Moving later is a migration we do with you, and we tell you before any data moves.":
    "يختار المالك المنطقة عند التسجيل. والانتقال لاحقا نقل نجريه معك، ونبلغك قبل أن تتحرك أي بيانات.",
  "What if we switch the Assistant off?": "ماذا لو أوقفنا المساعد؟",
  "Nothing is processed outside the hosting region. One switch in your settings turns it off, and it is not used to train models.":
    "لا شيء يعالج خارج منطقة الاستضافة. مفتاح واحد في إعداداتك يوقفه، ولا تستخدم بياناتك لتدريب النماذج.",
  "Do you sign a data processing agreement?": "هل توقعون اتفاقية معالجة بيانات؟",
  "Yes, on request during onboarding. We also answer residency questionnaires, and if your authority has its own rules we show how we meet them.":
    "نعم، عند الطلب أثناء الانضمام. ونجيب أيضا عن استبيانات الإقامة، وإن كانت لدى جهتك قواعدها الخاصة فنبين كيف نلتزم بها.",
  "Ask us for the details": "اطلب منا التفاصيل",
  "What happens here": "ما الذي يحدث هنا",
  "Provider and region": "المزوّد والمنطقة",
  "Providers on the Trust page": "المزوّدون في صفحة الثقة",
  "Read the Trust page": "اقرأ صفحة الثقة",
  "Stored here: records, files, video, backups and activity logs.":
    "تُخزَّن هنا: السجلات والملفات والفيديو والنسخ الاحتياطية وسجلات النشاط.",
  "Amazon Web Services, me-central-1": "Amazon Web Services، me-central-1",
  "Processed only, not kept: the question is answered and the records stay in the hosting region.":
    "تُعالَج فقط ولا يُحتفظ بها: يُجاب عن السؤال وتبقى السجلات في منطقة الاستضافة.",
  "Anthropic, through its API, United States": "Anthropic، عبر واجهتها البرمجية، الولايات المتحدة",
  "Amazon Bedrock, Stockholm": "Amazon Bedrock، ستوكهولم",
  "Processed only for this one job: delivering the message. Records stay in the hosting region.":
    "تُعالَج لمهمة واحدة فقط: إيصال الرسالة. وتبقى السجلات في منطقة الاستضافة.",
  "Resend and Twilio, United States": "Resend وTwilio، الولايات المتحدة",
  "Processed only for this one job: product analytics, with consent and opaque ids.":
    "تُعالَج لمهمة واحدة فقط: تحليلات المنتج، بموافقة ومعرّفات مبهمة.",
  "PostHog, European Union": "PostHog، الاتحاد الأوروبي",
  "Nothing is stored here yet. It opens after its sign-off.":
    "لا شيء مخزّن هنا بعد. تُفتح بعد اعتمادها.",
  "Data centre: Google Cloud in Doha, Qatar (region me-central1).":
    "مركز البيانات: Google Cloud في الدوحة، قطر (المنطقة me-central1).",
  "Athlete, family and staff records, files, photos and media, video and video analysis, backups, activity logs.":
    "سجلات اللاعبين والعائلات والموظفين، والملفات والصور والوسائط، والفيديو وتحليل الفيديو، والنسخ الاحتياطية، وسجلات النشاط.",
  "AI processing: Amazon Bedrock in Stockholm, used for the Z.ai GLM-5 model.":
    "معالجة الذكاء الاصطناعي: Amazon Bedrock في ستوكهولم، لنموذج Z.ai GLM-5.",
  "AI processing: Anthropic, through its API.":
    "معالجة الذكاء الاصطناعي: Anthropic، عبر واجهتها البرمجية.",
  "Error reports": "تقارير الأخطاء",
  "What went wrong, with no personal data attached.": "ما الذي حدث من خطأ، دون أي بيانات شخصية.",
  Sentry: "Sentry",
  "No personal data": "لا بيانات شخصية",
  // ACA-2108: hosting on Google Cloud in Doha, Qatar; sub-processors as DPA v1.0 Annex C
  "Your data is hosted in Doha, Qatar": "بياناتك مستضافة في الدوحة، قطر",
  "A customer's data moves to another region only after at least 14 days' written notice.":
    "لا تنتقل بيانات أي عميل إلى منطقة أخرى إلا بعد إشعار كتابي قبل 14 يوماً على الأقل.",
  Qatar: "قطر",
  "Hosted here": "مستضافة هنا",
  "Hosted here: records, files, photos, video, backups and activity logs. Nothing else keeps a copy.":
    "مستضافة هنا: السجلات والملفات والصور والفيديو والنسخ الاحتياطية وسجلات النشاط. ولا يحتفظ أي مكان آخر بنسخة.",
  "Google Cloud, Doha (me-central1)": "Google Cloud، الدوحة (me-central1)",
  "Data centre: Google Cloud in Doha, Qatar (region me-central1). Encore deploys into Figentra's own Google Cloud project.":
    "مركز البيانات: Google Cloud في الدوحة، قطر (المنطقة me-central1). تنشر Encore داخل مشروع Google Cloud الخاص بـ Figentra.",
  "We give every academy at least 14 days' written notice before its data moves to another region.":
    "نُقدّم لكل أكاديمية إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بياناتها إلى منطقة أخرى.",
  "Hosted here: Google Cloud, Doha (me-central1)":
    "مستضافة هنا: Google Cloud، الدوحة (me-central1)",
  "Nothing is stored here yet. Our planned home for academy data, when that environment is ready.":
    "لا يُخزَّن هنا شيء بعد. هذه هي الاستضافة المخطّط لها لبيانات الأكاديميات، عندما تصبح تلك البيئة جاهزة.",
  "Planned: Amazon Web Services in the UAE (region me-central-1). We move academy data here only after at least 14 days' written notice, and delete the copies in the old region, backups included, within 90 days.":
    "مخطّط لها: Amazon Web Services في الإمارات (المنطقة me-central-1). لا ننقل بيانات الأكاديميات إلى هنا إلا بعد إشعار كتابي قبل 14 يوماً على الأقل، ونحذف النسخ في المنطقة السابقة، بما فيها النسخ الاحتياطية، خلال 90 يوماً.",
  "Planned: Amazon Web Services, me-central-1": "مخطّط لها: Amazon Web Services، me-central-1",
  "At least 14 days' written notice before any move": "إشعار كتابي قبل 14 يوماً على الأقل من أي نقل",
  "Copies in the old region, backups included, deleted within 90 days of a move":
    "تُحذف النسخ في المنطقة السابقة، بما فيها النسخ الاحتياطية، خلال 90 يوماً من النقل",
  "Doha, Qatar · me-central1": "الدوحة، قطر · me-central1",
  "Google Cloud": "Google Cloud",
  "Provisions and deploys the application into our Google Cloud project and receives tracing metadata. It stores no academy data":
    "يُجهّز التطبيق وينشره في مشروعنا لدى Google Cloud، ويتلقى بيانات التتبّع الوصفية. ولا يخزّن أي بيانات للأكاديميات",
  "Our planned hosting in its UAE region. It receives academy data only after we move, with the notice our DPA sets out":
    "الاستضافة المخطّط لها في منطقته في الإمارات. ولا يتلقى بيانات الأكاديميات إلا بعد النقل، ومع الإشعار المنصوص عليه في اتفاقية معالجة البيانات الخاصة بنا",
  "No academy data until the move": "لا بيانات للأكاديميات قبل النقل",
  "UAE · me-central-1 (planned)": "الإمارات · me-central-1 (مخطّط لها)",
  "Card and other online payments: plan fees, and, for academies that switch on online payments, family payments and payouts (Stripe Connect)":
    "المدفوعات بالبطاقات وغيرها من المدفوعات الإلكترونية: رسوم الخطط، وكذلك، للأكاديميات التي تفعّل المدفوعات الإلكترونية، مدفوعات العائلات وصرف المستحقات (Stripe Connect)",
  "Delivery of transactional email": "إرسال رسائل البريد الإلكتروني الخاصة بالمعاملات",
  "Delivery of SMS messages and sign-in verification codes":
    "إرسال الرسائل النصية القصيرة ورموز التحقق لتسجيل الدخول",
  "Delivery of SMS messages": "إرسال الرسائل النصية القصيرة",
  "Delivery of push notifications to the mobile apps":
    "إرسال الإشعارات الفورية إلى تطبيقات الهاتف المحمول",
  "Hosting and delivery of our websites, protection against attacks, and routing of traffic to the Service, including academies' own web addresses":
    "استضافة مواقعنا الإلكترونية وتوصيلها، والحماية من الهجمات، وتوجيه حركة البيانات إلى الخدمة، بما في ذلك عناوين الويب الخاصة بالأكاديميات",
  "Content management for our website": "إدارة محتوى موقعنا الإلكتروني",
  "Product analytics and masked session replay, only with consent":
    "تحليلات المنتج وإعادة عرض الجلسات مع إخفاء البيانات، بموافقة فقط",
  "Website analytics on academorix.com only, only with consent":
    "تحليلات الموقع الإلكتروني على academorix.com فقط، بموافقة فقط",
  "Optional wearables integration, only when a guardian consents":
    "تكامل اختياري مع الأجهزة القابلة للارتداء، فقط عند موافقة ولي الأمر",
  "Our status page (status.academorix.com)": "صفحة الحالة الخاصة بنا (status.academorix.com)",
  "Academorix AI (the Claude API), only when an academy turns it on. Not used to train AI models":
    "Academorix AI (واجهة Claude البرمجية)، فقط عندما تفعّله الأكاديمية. ولا يُستخدم لتدريب نماذج الذكاء الاصطناعي",
  "Academorix AI, only when an academy turns it on and only if Academorix switches to it from the Claude API":
    "Academorix AI، فقط عندما تفعّله الأكاديمية، وفقط إذا انتقلت Academorix إليه بدلاً من واجهة Claude البرمجية",
  "Where is your children's data? In Doha, Qatar, for now.":
    "أين بيانات أطفالكم؟ في الدوحة، قطر، حالياً.",
  "Hosting region": "منطقة الاستضافة",
  "Doha, Qatar": "الدوحة، قطر",
  "Google Cloud today; AWS in the UAE is the planned move":
    "Google Cloud حالياً؛ والنقل المخطّط له إلى AWS في الإمارات",
  "We give an academy at least 14 days' written notice before its data moves to another region.":
    "نُقدّم للأكاديمية إشعاراً كتابياً قبل 14 يوماً على الأقل من نقل بياناتها إلى منطقة أخرى.",
  "Amazon Web Services, me-central-1: our planned home for academy data, when that environment is ready.":
    "Amazon Web Services، me-central-1: الاستضافة المخطّط لها لبيانات الأكاديميات، عندما تصبح تلك البيئة جاهزة.",
  // ACA-2108: hosting on Google Cloud in Doha, Qatar; sub-processors as DPA v1.0 Annex C
  "Data is backed up automatically in the same hosting region.":
    "تُنسخ البيانات احتياطياً تلقائياً في منطقة الاستضافة نفسها.",
  "Academy records, files and backups are hosted on Google Cloud in Doha, Qatar (region me-central1). We intend to move them to Amazon Web Services in the UAE (region me-central-1), with at least 14 days' written notice. If an academy turns AI on, AI requests are processed outside the hosting region: by Anthropic's Claude API in the United States, or by Amazon Bedrock in the EU (Sweden) if Academorix switches to it. Enterprise customers can discuss other data locations with us.":
    "تُستضاف سجلات الأكاديمية وملفاتها ونسخها الاحتياطية على Google Cloud في الدوحة، قطر (المنطقة me-central1). ونعتزم نقلها إلى Amazon Web Services في الإمارات (المنطقة me-central-1)، مع إشعار كتابي قبل 14 يوماً على الأقل. وإذا فعّلت الأكاديمية الذكاء الاصطناعي، تُعالَج طلباته خارج منطقة الاستضافة: لدى واجهة Claude البرمجية من Anthropic في الولايات المتحدة، أو لدى Amazon Bedrock في الاتحاد الأوروبي (السويد) إذا انتقلت إليه Academorix. ويمكن لعملاء Enterprise مناقشة مواقع أخرى للبيانات معنا.",
  "Doha, Qatar (me-central1)": "الدوحة، قطر (me-central1)",
  "Planned hosting, after at least 14 days' written notice":
    "استضافة مخطّط لها، بعد إشعار كتابي قبل 14 يوماً على الأقل",
  "UAE (me-central-1), planned": "الإمارات (me-central-1)، مخطّط لها",
  "Doha, Qatar (Google Cloud)": "الدوحة، قطر (Google Cloud)",
};

/** English title → the translated word painted on the lime slab (a substring of the translated title). */
export const MARKS: Record<string, string> = {
  "Know who sees your data": "بياناتك",
  "One bug must never open another academy's records": "سجلات أكاديمية أخرى",
  "Your data is hosted in Doha, Qatar": "في الدوحة، قطر",
  "Where is your children's data? In Doha, Qatar, for now.": "في الدوحة، قطر",
};
