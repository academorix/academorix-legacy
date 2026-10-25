/**
 * Arabic (legal): the four legal drafts (terms, privacy, DPA, cookies), 2026-09-29, and the
 * delete-account page. A faithful
 * translation of the English drafts for counsel review; the English version prevails, and every
 * Arabic legal page shows the "Pending legal review" notice (`arabicDoc` keeps legal documents
 * `translationPending`). The seed (`pnpm --filter @academorix/studio seed`) checks every entry is
 * used and every English string has one. See `./index.ts` for the voice and the rules.
 */
export const STRINGS: Record<string, string> = {
  // terms
  Contents: "المحتويات",
  "Pending legal review — English prevails":
    "بانتظار المراجعة القانونية — النص الإنجليزي هو المعتمد",
  "This document is a draft prepared for review by our legal counsel. We publish it so academies and families can see how we intend to work. It may change before it takes effect on [effective date — to be set on approval].":
    "هذه الوثيقة مسودة أُعدّت لمراجعتها من قِبل مستشارنا القانوني. ونحن ننشرها ليتمكّن الأكاديميات والعائلات من الاطلاع على الطريقة التي نعتزم العمل بها. وقد تتغيّر قبل سريانها في [تاريخ السريان — يُحدَّد عند الاعتماد].",
  "Until then, any signed order form or agreement between your academy and us governs. If a translation differs from the English version, the English version prevails. Last updated: 29 September 2026.":
    "وإلى ذلك الحين، يسري أي نموذج طلب أو اتفاقية موقّعة بين أكاديميتك وبيننا. وإذا اختلفت أي ترجمة عن النسخة الإنجليزية، تكون النسخة الإنجليزية هي المعتمدة. آخر تحديث: 29 سبتمبر 2026.",
  "The short version": "باختصار",
  "A plain summary to help you read the rest. It is not a substitute for the full text.":
    "ملخّص مبسّط يساعدك على قراءة بقية النص، وهو لا يُغني عن النص الكامل.",
  "These terms are a contract between your academy and Figentra Technologies FZ-LLC, which operates Academorix.":
    "تُشكّل هذه الشروط عقداً بين أكاديميتك وشركة Figentra Technologies FZ-LLC التي تُشغّل Academorix.",
  "Your academy owns its data. We process athlete, family and staff data only to run the service for you.":
    "تملك أكاديميتك بياناتها. ونحن لا نعالج بيانات الرياضيين والعائلات والموظفين إلا لتشغيل الخدمة لصالحك.",
  "Families and athletes use the apps free of charge. The academy pays for its plan.":
    "تستخدم العائلات والرياضيون التطبيقات مجاناً، وتدفع الأكاديمية رسوم خطّتها.",
  "A new academy gets a 15-day free trial. If no plan is chosen by then, its account becomes read-only and nothing is deleted.":
    "تحصل كل أكاديمية جديدة على تجربة مجانية لمدة 15 يوماً. وإذا لم تُختر خطة بحلول نهايتها، يصبح حسابها للقراءة فقط ولا يُحذف أي شيء.",
  "Families pay your academy through Stripe. Your academy is the merchant and sets its own refund policy.":
    "تدفع العائلات لأكاديميتك عبر Stripe. وأكاديميتك هي التاجر، وهي التي تضع سياسة الاسترداد الخاصة بها.",
  "Plans are billed monthly or yearly in advance. Prices exclude VAT, and monthly plans can be cancelled at the end of any billing month.":
    "تُحتسب رسوم الخطط شهرياً أو سنوياً مقدّماً. ولا تشمل الأسعار ضريبة القيمة المضافة، ويمكن إلغاء الخطط الشهرية في نهاية أي شهر فوترة.",
  "Use the service lawfully and safely, especially where children are involved.":
    "استخدم الخدمة بطريقة قانونية وآمنة، ولا سيما حين يتعلق الأمر بالأطفال.",
  "The laws of the UAE, as applied in Ras Al Khaimah, govern these terms.":
    "تخضع هذه الشروط لقوانين الإمارات كما تُطبَّق في رأس الخيمة.",
  "1. About these terms": "1. نبذة عن هذه الشروط",
  "These terms of service (the “Terms”) govern access to and use of Academorix. Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) under Services Licence No. 47034892, with its registered address at VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates. In these Terms, “Figentra”, “we”, “us” and “our” mean Figentra Technologies FZ-LLC.":
    "تحكم شروط الخدمة هذه (“الشروط”) الوصول إلى Academorix واستخدامها. Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في المنطقة الحرة، مرخّصة من هيئة منطقة رأس الخيمة الاقتصادية (راكز) بموجب رخصة الخدمات رقم 47034892، وعنوانها المسجّل: VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة. وفي هذه الشروط، يُقصد بـ“Figentra” و“نحن” وضمائر المتكلم شركة Figentra Technologies FZ-LLC.",
  "The Terms form a contract between us and the organisation that opens an Academorix account or signs an order form with us (the “Academy” or “you”). The person who accepts them confirms that they are authorised to bind the Academy.":
    "تُشكّل الشروط عقداً بيننا وبين الجهة التي تفتح حساباً في Academorix أو توقّع معنا نموذج طلب (“الأكاديمية” أو “أنت”). ويؤكّد الشخص الذي يقبل هذه الشروط أنه مفوَّض بإلزام الأكاديمية بها.",
  "In these Terms:": "في هذه الشروط:",
  "“Service” means the Academorix web console, the coach, family and athlete apps, and the related APIs, integrations and support.":
    "يُقصد بـ“الخدمة” لوحة التحكم الإلكترونية لـAcademorix، وتطبيقات المدرّبين والعائلات والرياضيين، وواجهات البرمجة والتكاملات والدعم ذات الصلة.",
  "“Authorised Users” means the Academy's staff and anyone else the Academy gives a console or coach account.":
    "يُقصد بـ“المستخدمون المصرّح لهم” موظفو الأكاديمية وأي شخص آخر تمنحه الأكاديمية حساباً في لوحة التحكم أو حساب مدرّب.",
  "“End Users” means guardians, athletes and other people the Academy invites to the family or athlete apps.":
    "يُقصد بـ“المستخدمون النهائيون” أولياء الأمور والرياضيون وغيرهم من الأشخاص الذين تدعوهم الأكاديمية إلى تطبيق العائلة أو تطبيق الرياضيين.",
  "“Customer Data” means data that the Academy, its Authorised Users or its End Users put into the Service, including personal data about athletes, guardians and staff.":
    "يُقصد بـ“بيانات العميل” البيانات التي تُدخلها الأكاديمية أو المستخدمون المصرّح لهم أو المستخدمون النهائيون التابعون لها إلى الخدمة، بما في ذلك البيانات الشخصية المتعلقة بالرياضيين وأولياء الأمور والموظفين.",
  "“Order Form” means an online plan selection, quote or signed order that refers to these Terms.":
    "يُقصد بـ“نموذج الطلب” أي اختيار لخطة عبر الإنترنت أو عرض سعر أو طلب موقّع يُحيل إلى هذه الشروط.",
  "The Data Processing Agreement (DPA), the Privacy Policy and any Order Form form part of these Terms. If they conflict, the Order Form prevails, then the DPA for anything about personal data, then these Terms.":
    "تُشكّل اتفاقية معالجة البيانات (DPA) وسياسة الخصوصية وأي نموذج طلب جزءاً من هذه الشروط. وفي حال التعارض بينها، يسود نموذج الطلب، ثم اتفاقية معالجة البيانات في كل ما يتعلق بالبيانات الشخصية، ثم هذه الشروط.",
  "2. Accounts and eligibility": "2. الحسابات والأهلية",
  "The Service is for businesses and organisations that run sports programmes, such as academies, clubs, schools and activity centres. It is not offered to consumers for personal use. The person who opens the Academy's account must be at least 18 years old.":
    "الخدمة مخصّصة للشركات والجهات التي تُدير برامج رياضية، مثل الأكاديميات والأندية والمدارس ومراكز الأنشطة. ولا تُقدَّم للمستهلكين للاستخدام الشخصي. ويجب ألا يقل عمر الشخص الذي يفتح حساب الأكاديمية عن 18 عاماً.",
  "You must give us accurate account and billing details and keep them up to date.":
    "يجب عليك تزويدنا ببيانات حساب وفوترة دقيقة والحرص على تحديثها باستمرار.",
  "You are responsible for your Authorised Users and for what they do in the Service. Keep sign-in details confidential, require multi-factor sign-in for administrators, and tell us promptly at the address in section 21 if you suspect unauthorised access.":
    "أنت مسؤول عن المستخدمين المصرّح لهم التابعين لك وعمّا يقومون به في الخدمة. ويجب عليك الحفاظ على سرية بيانات تسجيل الدخول، واشتراط تسجيل الدخول متعدد العوامل للمسؤولين، وإبلاغنا فوراً على العنوان الوارد في البند 21 إذا اشتبهت في أي وصول غير مصرّح به.",
  "Guardian and athlete accounts are created only by invitation from the Academy. The Academy decides who is invited and what each person can see, within the controls the Service provides.":
    "لا تُنشأ حسابات أولياء الأمور والرياضيين إلا بدعوة من الأكاديمية. وتُقرّر الأكاديمية من تتم دعوته وما يمكن لكل شخص الاطلاع عليه، في حدود أدوات التحكم التي توفّرها الخدمة.",
  "3. The Service and plans": "3. الخدمة والخطط",
  "We provide the Service under the plan you choose: Starter, Pro, Business or Enterprise. Each plan's features and limits are those described on our pricing page when you order, or in your Order Form.":
    "نُقدّم الخدمة وفق الخطة التي تختارها: Starter أو Pro أو Business أو Enterprise. وتكون مزايا كل خطة وحدودها هي تلك الموضّحة في صفحة الأسعار لدينا وقت الطلب، أو في نموذج الطلب الخاص بك.",
  "A new Academy starts with a free trial of 15 days, with the features and limits of the Pro plan (currently 200 athletes, 2 branches and 10 staff logins). The trial is free of charge, needs no payment card and comes without a service level commitment. We remind you by email and in the console on day 10 and day 14 of the trial.":
    "تبدأ كل أكاديمية جديدة بتجربة مجانية مدتها 15 يوماً، بمزايا خطة Pro وحدودها (حالياً 200 رياضي، وفرعان، و10 حسابات دخول للموظفين). والتجربة مجانية، ولا تتطلّب بطاقة دفع، ولا تتضمّن أي التزام بمستوى الخدمة. ونذكّرك عبر البريد الإلكتروني وفي لوحة التحكم في اليومين العاشر والرابع عشر من التجربة.",
  "If no plan is chosen by the end of the trial, the Academy's account becomes read-only: Customer Data is kept and can still be viewed and exported, but changes are refused until a plan is chosen. We do not delete Customer Data because a trial has ended.":
    "إذا لم تُختر خطة بحلول نهاية التجربة، يصبح حساب الأكاديمية للقراءة فقط: تُحفظ بيانات العميل ويظل بالإمكان عرضها وتصديرها، لكن تُرفض أي تعديلات إلى أن تُختار خطة. ولا نحذف بيانات العميل بسبب انتهاء التجربة.",
  "We improve the Service over time and may change it. We will not materially reduce the core functionality of a paid plan during the paid period you have already bought, and we will give reasonable notice of material changes.":
    "نعمل على تحسين الخدمة بمرور الوقت، وقد نُجري تغييرات عليها. ولن نُقلّل جوهرياً من الوظائف الأساسية لأي خطة مدفوعة خلال الفترة المدفوعة التي اشتريتها بالفعل، وسنُقدّم إشعاراً معقولاً بأي تغييرات جوهرية.",
  "Features marked “beta”, “preview” or “coming soon”, including AI features, are provided as they are, may change or be withdrawn, and are not covered by any service level commitment.":
    "تُقدَّم المزايا الموسومة بـ“تجريبية” أو “معاينة” أو “قريباً”، بما فيها مزايا الذكاء الاصطناعي، على حالتها، وقد تتغيّر أو تُسحب، ولا يشملها أي التزام بمستوى الخدمة.",
  "Support is available through the help center. We publish service status at status.academorix.com. We aim for high availability and give advance notice of planned maintenance where we can. A service level agreement applies only if your Order Form includes one.":
    "يتوفّر الدعم عبر مركز المساعدة. وننشر حالة الخدمة على status.academorix.com. ونسعى إلى تحقيق مستوى عالٍ من التوافر، ونُقدّم إشعاراً مسبقاً بأعمال الصيانة المخطّط لها متى أمكننا ذلك. ولا تسري اتفاقية مستوى الخدمة إلا إذا تضمّنها نموذج الطلب الخاص بك.",
  "4. Fees, billing and taxes": "4. الرسوم والفوترة والضرائب",
  "Plan fees are billed in advance, monthly or yearly, in the currency shown on the pricing page or in your Order Form: AED for academies in the UAE, SAR in Saudi Arabia and USD elsewhere.":
    "تُحتسب رسوم الخطط مقدّماً، شهرياً أو سنوياً، بالعملة الموضّحة في صفحة الأسعار أو في نموذج الطلب الخاص بك: AED للأكاديميات في الإمارات، و SAR في المملكة العربية السعودية، و USD في غيرهما.",
  "Yearly plans are billed once a year at a lower per-month price. Monthly plans can be cancelled at any time, effective at the end of the current billing month. A yearly plan can be cancelled with effect from the end of its term. Fees already paid are not refunded, except where these Terms or the law say otherwise.":
    "تُحتسب رسوم الخطط السنوية مرة واحدة في السنة بسعر شهري أقل. ويمكن إلغاء الخطط الشهرية في أي وقت، على أن يسري الإلغاء في نهاية شهر الفوترة الجاري. ويمكن إلغاء الخطة السنوية على أن يسري الإلغاء اعتباراً من نهاية مدتها. ولا تُسترد الرسوم المدفوعة مسبقاً، إلا إذا نصّت هذه الشروط أو القانون على خلاف ذلك.",
  "On Starter, Pro and Business, each active athlete above your plan's allowance is billed monthly at your plan's extra-athlete rate. An active athlete is one with an active membership in that month.":
    "في خطط Starter و Pro و Business، يُحتسب كل رياضي نشط يتجاوز الحد المسموح به في خطتك شهرياً وفق سعر الرياضي الإضافي المحدّد لخطتك. والرياضي النشط هو من لديه عضوية نشطة في ذلك الشهر.",
  "Prices exclude VAT and other taxes. Figentra Technologies FZ-LLC is not currently registered for VAT. If it registers, VAT will be added to fees where applicable and we will issue tax invoices. If the law requires you to withhold tax from a payment to us, you will pay the extra amount needed for us to receive the full fee, unless your Order Form says otherwise.":
    "لا تشمل الأسعار ضريبة القيمة المضافة وغيرها من الضرائب. وشركة Figentra Technologies FZ-LLC غير مسجّلة حالياً لأغراض ضريبة القيمة المضافة. وفي حال تسجيلها، ستُضاف ضريبة القيمة المضافة إلى الرسوم حيثما كان ذلك منطبقاً، وسنُصدر فواتير ضريبية. وإذا أوجب القانون عليك اقتطاع ضريبة من أي مبلغ تدفعه لنا، فستدفع المبلغ الإضافي اللازم لنتسلّم الرسوم كاملة، ما لم ينصّ نموذج الطلب الخاص بك على خلاف ذلك.",
  "Card and other online payments for plan fees are processed by Stripe. Enterprise plans can be invoiced on an annual contract, payable within 30 days of the invoice date unless the Order Form says otherwise.":
    "تُعالَج مدفوعات رسوم الخطط بالبطاقات وغيرها من وسائل الدفع الإلكترونية عبر Stripe. ويجوز إصدار فواتير لخطط Enterprise بموجب عقد سنوي، تُستحق خلال 30 يوماً من تاريخ الفاتورة ما لم ينصّ نموذج الطلب على خلاف ذلك.",
  "If a payment is overdue, we will tell you. If it is still unpaid 14 days after that notice, we may suspend paid features under section 13.":
    "إذا تأخّر سداد أي دفعة، فسنُبلغك بذلك. وإذا ظلّت غير مسدّدة بعد 14 يوماً من ذلك الإشعار، جاز لنا تعليق المزايا المدفوعة وفقاً للبند 13.",
  "We may change our prices by giving at least 30 days' notice. A new price applies from your next renewal.":
    "يجوز لنا تغيير أسعارنا بموجب إشعار مسبق لا تقل مدته عن 30 يوماً. ويسري السعر الجديد اعتباراً من التجديد التالي لاشتراكك.",
  "If you dispute an invoice in good faith, tell us within 30 days of receiving it and pay the undisputed part on time.":
    "إذا اعترضت بحسن نية على أي فاتورة، فأبلغنا بذلك خلال 30 يوماً من تسلّمها، وادفع الجزء غير المتنازع عليه في موعده.",
  "5. Payments from families": "5. مدفوعات العائلات",
  "If the Academy switches on online payments, families pay the Academy's fees through the Service using Stripe Connect.":
    "إذا فعّلت الأكاديمية المدفوعات الإلكترونية، تدفع العائلات رسوم الأكاديمية عبر الخدمة باستخدام Stripe Connect.",
  "The Academy is the merchant for these payments. It sets its fees, is responsible for the programmes and services it sells, issues any receipts or tax invoices to families, accounts for its own taxes, and handles families' questions and complaints.":
    "الأكاديمية هي التاجر في هذه المدفوعات. فهي التي تُحدّد رسومها، وتتحمّل المسؤولية عن البرامج والخدمات التي تبيعها، وتُصدر أي إيصالات أو فواتير ضريبية للعائلات، وتتولّى المحاسبة عن ضرائبها، وتتعامل مع استفسارات العائلات وشكاواها.",
  "To accept payments, the Academy must accept Stripe's terms for connected accounts and complete Stripe's identity and business checks. Payments are processed and settled by Stripe under Stripe's terms. We are not a bank or a payment service provider.":
    "لقبول المدفوعات، يجب على الأكاديمية قبول شروط Stripe الخاصة بالحسابات المرتبطة واستكمال إجراءات Stripe للتحقق من الهوية والنشاط التجاري. وتتولّى Stripe معالجة المدفوعات وتسويتها وفقاً لشروطها. ولسنا مصرفاً ولا مزوّداً لخدمات الدفع.",
  "For each online payment, we charge the Academorix payment fee for your plan: 1.5% on Starter, 1% on Pro, 0.75% on Business, and the rate agreed in the Order Form on Enterprise. The fee is deducted from the payment. Card processing fees charged by Stripe apply on top and are shown before you switch payments on.":
    "عن كل دفعة إلكترونية، نتقاضى رسوم الدفع الخاصة بـAcademorix وفقاً لخطتك: 1.5% في خطة Starter، و1% في خطة Pro، و0.75% في خطة Business، والنسبة المتفق عليها في نموذج الطلب في خطة Enterprise. وتُقتطع الرسوم من الدفعة. وتُضاف إليها رسوم معالجة البطاقات التي تتقاضاها Stripe، وتُعرض قبل تفعيلك للمدفوعات.",
  "Refunds follow the Academy's own refund and cancellation policy, which the Academy must make available to families before they pay. The following platform rules also apply:":
    "تخضع المبالغ المستردة لسياسة الاسترداد والإلغاء الخاصة بالأكاديمية، والتي يجب على الأكاديمية إتاحتها للعائلات قبل الدفع. وتسري أيضاً قواعد المنصة التالية:",
  "a refund is made to the original payment method and cannot exceed the amount paid;":
    "يُرَدّ المبلغ المسترد إلى وسيلة الدفع الأصلية، ولا يجوز أن يتجاوز المبلغ المدفوع؛",
  "refunds are recorded in the Academy's ledger and cannot be edited or deleted afterwards;":
    "تُقيَّد المبالغ المستردة في دفتر حسابات الأكاديمية، ولا يجوز تعديلها أو حذفها بعد ذلك؛",
  "chargebacks, disputes and the fees Stripe charges for them are the Academy's responsibility;":
    "تتحمّل الأكاديمية المسؤولية عن عمليات رد المبالغ المدفوعة والنزاعات والرسوم التي تتقاضاها Stripe عنها؛",
  "whether the Academorix payment fee is returned when a payment is refunded is [to be confirmed].":
    "مسألة ما إذا كانت رسوم الدفع الخاصة بـAcademorix تُرَدّ عند استرداد أي دفعة [سيُحدَّد لاحقاً].",
  "Nothing in these Terms limits the rights families have against the Academy under consumer protection law, including the UAE Federal Law No. 15 of 2020 on Consumer Protection where it applies.":
    "ليس في هذه الشروط ما يُقيّد الحقوق التي تتمتّع بها العائلات تجاه الأكاديمية بموجب قانون حماية المستهلك، بما في ذلك القانون الاتحادي رقم (15) لسنة 2020 في شأن حماية المستهلك حيثما كان سارياً.",
  "6. Acceptable use": "6. الاستخدام المقبول",
  "You must not, and must make sure your Authorised Users and End Users do not:":
    "يجب عليك ألا تقوم، وأن تضمن ألا يقوم المستخدمون المصرّح لهم والمستخدمون النهائيون التابعون لك، بما يلي:",
  "break any law, including laws on child protection, data protection, electronic communications and consumer protection;":
    "مخالفة أي قانون، بما في ذلك القوانين المتعلقة بحماية الطفل وحماية البيانات والاتصالات الإلكترونية وحماية المستهلك؛",
  "upload content that is unlawful, harassing, discriminatory or sexually explicit, or that exploits or endangers a child;":
    "رفع أي محتوى غير قانوني أو ينطوي على مضايقة أو تمييز أو محتوى جنسي صريح، أو يستغل طفلاً أو يُعرّضه للخطر؛",
  "share a child's photo or video without the guardian's consent recorded for that purpose;":
    "مشاركة صورة طفل أو مقطع فيديو له دون موافقة ولي الأمر المسجّلة لهذا الغرض؛",
  "send marketing messages to anyone who has not consented to receive them;":
    "إرسال رسائل تسويقية إلى أي شخص لم يوافق على تلقّيها؛",
  "try to access another academy's data, or scan, probe or test the Service's security without our written permission;":
    "محاولة الوصول إلى بيانات أكاديمية أخرى، أو فحص أمن الخدمة أو استكشافه أو اختباره دون إذن كتابي منّا؛",
  "interfere with or overload the Service, introduce malicious code, or get around its limits or access controls;":
    "التدخّل في الخدمة أو تحميلها فوق طاقتها، أو إدخال شيفرة خبيثة، أو التحايل على حدودها أو ضوابط الوصول فيها؛",
  "scrape, copy, reverse-engineer or resell the Service, except where the law expressly allows it;":
    "استخلاص بيانات الخدمة آلياً أو نسخها أو إجراء هندسة عكسية لها أو إعادة بيعها، إلا حيث يُجيز القانون ذلك صراحةً؛",
  "use the Service to build a competing product;": "استخدام الخدمة لبناء منتج منافس؛",
  "rely only on automated processing to make decisions about a child that have legal or similarly significant effects;":
    "الاعتماد على المعالجة الآلية وحدها في اتخاذ قرارات بشأن طفل تترتّب عليها آثار قانونية أو آثار جوهرية مماثلة؛",
  "record medical or safeguarding information anywhere other than the fields designed for it.":
    "تسجيل المعلومات الطبية أو معلومات حماية الأطفال في أي موضع غير الحقول المخصّصة لها.",
  "We may remove content or restrict access that breaches this section, as described in section 13.":
    "يجوز لنا إزالة المحتوى أو تقييد الوصول الذي يُخالف هذا البند، على النحو الموضّح في البند 13.",
  "7. Children, guardians and safeguarding": "7. الأطفال وأولياء الأمور وحماية الأطفال",
  "Many athletes are under 18. The Academy is responsible for having a lawful basis to process their data and for obtaining a guardian's consent where the law requires it.":
    "كثير من الرياضيين دون سن 18 عاماً. وتتحمّل الأكاديمية المسؤولية عن توافر أساس قانوني لمعالجة بياناتهم، وعن الحصول على موافقة ولي الأمر حيثما اشترط القانون ذلك.",
  "The Service records a guardian's consent separately for each purpose:":
    "تُسجّل الخدمة موافقة ولي الأمر بشكل مستقل لكل غرض:",
  "photos of the athlete;": "صور الرياضي؛",
  "video of the athlete;": "مقاطع الفيديو الخاصة بالرياضي؛",
  "sharing medical information;": "مشاركة المعلومات الطبية؛",
  "sharing data with others, such as a wearables provider;":
    "مشاركة البيانات مع أطراف أخرى، مثل مزوّد الأجهزة القابلة للارتداء؛",
  "marketing messages.": "الرسائل التسويقية.",
  "The Academy must respect these choices. It must not ask us to process a child's data for a purpose the guardian has declined or withdrawn.":
    "يجب على الأكاديمية احترام هذه الخيارات، ولا يجوز لها أن تطلب منّا معالجة بيانات طفل لغرض رفضه ولي الأمر أو سحب موافقته عليه.",
  "The Service includes safety tools such as safe pickup, ratio checks, access logs, concern reporting and, on Business and Enterprise, safeguarding case management. These tools support the Academy's own safeguarding policies, trained staff and legal duties, including duties to report to the authorities. They do not replace them. We do not monitor Customer Data for safeguarding purposes.":
    "تتضمّن الخدمة أدوات للسلامة مثل الاستلام الآمن، والتحقق من النسب، وسجلات الوصول، والإبلاغ عن المخاوف، وكذلك إدارة حالات حماية الأطفال في خطتي Business و Enterprise. وتدعم هذه الأدوات سياسات حماية الأطفال الخاصة بالأكاديمية وموظفيها المدرّبين والتزاماتها القانونية، بما فيها الالتزام بالإبلاغ إلى السلطات، ولا تحلّ محلّها. ولا نراقب بيانات العميل لأغراض حماية الأطفال.",
  "Medical information is kept in a separate, isolated store. The Academy is responsible for its accuracy. The Service is not a medical device and does not give medical advice. In an emergency, call the local emergency services.":
    "تُحفظ المعلومات الطبية في مخزن منفصل ومعزول. وتتحمّل الأكاديمية المسؤولية عن دقتها. والخدمة ليست جهازاً طبياً ولا تُقدّم مشورة طبية. وفي حالات الطوارئ، اتصل بخدمات الطوارئ المحلية.",
  "8. Your data": "8. بياناتك",
  "The Academy owns its Customer Data. You grant us a limited right to host, copy, process, transmit and display Customer Data only to provide, secure and support the Service, to comply with the law, and as the DPA describes.":
    "تملك الأكاديمية بيانات العميل الخاصة بها. وتمنحنا حقاً محدوداً في استضافة بيانات العميل ونسخها ومعالجتها ونقلها وعرضها، وذلك حصراً لتقديم الخدمة وتأمينها ودعمها، وللامتثال للقانون، وعلى النحو الموضّح في اتفاقية معالجة البيانات.",
  "For Customer Data, the Academy is the controller and we are the processor, as the DPA sets out. For our own account, billing, security and website data, we are the controller, as our Privacy Policy sets out.":
    "فيما يخص بيانات العميل، تكون الأكاديمية هي المتحكّم ونكون نحن المعالِج، على النحو المبيّن في اتفاقية معالجة البيانات. أما بيانات الحسابات والفوترة والأمن والموقع الإلكتروني الخاصة بنا، فنكون نحن المتحكّم فيها، على النحو المبيّن في سياسة الخصوصية لدينا.",
  "We do not sell Customer Data. We do not use children's data for advertising. We never use medical or safeguarding records for analytics or to train AI models.":
    "لا نبيع بيانات العميل. ولا نستخدم بيانات الأطفال لأغراض الإعلان. ولا نستخدم أبداً السجلات الطبية أو سجلات حماية الأطفال لأغراض التحليلات أو لتدريب نماذج الذكاء الاصطناعي.",
  "We may use service metadata and aggregated statistics that do not identify the Academy or any person to run, secure and improve the Service. These never include medical or safeguarding records.":
    "يجوز لنا استخدام البيانات الوصفية للخدمة والإحصاءات المجمّعة التي لا تُحدّد هوية الأكاديمية أو أي شخص، وذلك لتشغيل الخدمة وتأمينها وتحسينها. ولا تشمل هذه البيانات أبداً السجلات الطبية أو سجلات حماية الأطفال.",
  "You can export Customer Data at any time while your subscription is active and for 30 days after it ends.":
    "يمكنك تصدير بيانات العميل في أي وقت طوال مدة اشتراكك النشط، ولمدة 30 يوماً بعد انتهائه.",
  "You are responsible for the lawfulness and accuracy of Customer Data, for the privacy notices you give families and staff, and for obtaining the consents you need.":
    "أنت مسؤول عن مشروعية بيانات العميل ودقتها، وعن إشعارات الخصوصية التي تُقدّمها للعائلات والموظفين، وعن الحصول على الموافقات اللازمة.",
  "9. AI features (when available)": "9. مزايا الذكاء الاصطناعي (عند توفّرها)",
  "9. AI features": "9. مزايا الذكاء الاصطناعي",
  "Some features use artificial intelligence (Academorix AI). These principles apply to every one of them:":
    "بعض المزايا تستخدم الذكاء الاصطناعي (Academorix AI). وتسري هذه المبادئ على جميعها:",
  "Some features that use artificial intelligence are coming soon. When we make one available, we will describe it before you can switch it on, and these principles will apply:":
    "ستتوفّر قريباً بعض المزايا التي تستخدم الذكاء الاصطناعي. وعندما نُتيح أياً منها، سنصفها قبل أن تتمكّن من تفعيلها، وستسري المبادئ التالية:",
  "AI features are optional and stay off until an Academy administrator turns them on;":
    "مزايا الذكاء الاصطناعي اختيارية وتظل معطّلة إلى أن يُفعّلها أحد مسؤولي الأكاديمية؛",
  "we do not allow third-party AI providers to train their models on Customer Data, and we do not train general-purpose models on it;":
    "لا نسمح لمزوّدي الذكاء الاصطناعي من الأطراف الثالثة بتدريب نماذجهم على بيانات العميل، ولا ندرّب عليها نماذج عامة الأغراض؛",
  "medical and safeguarding records are excluded from AI features;":
    "تُستثنى السجلات الطبية وسجلات حماية الأطفال من مزايا الذكاء الاصطناعي؛",
  "AI output is a suggestion: a person reviews and approves anything that is sent to families, changes a record or affects an athlete;":
    "مخرجات الذكاء الاصطناعي مجرد اقتراح: إذ يُراجع شخصٌ ويعتمد كل ما يُرسَل إلى العائلات أو يُغيّر سجلاً أو يمسّ رياضياً؛",
  "an AI feature acts with the permissions of the person using it, never more;":
    "تعمل أي ميزة للذكاء الاصطناعي بصلاحيات الشخص الذي يستخدمها، ولا تتجاوزها أبداً؛",
  "any AI provider we use will be listed as a sub-processor before the feature launches.":
    "سيُدرج أي مزوّد للذكاء الاصطناعي نستعين به بوصفه معالِجاً فرعياً قبل إطلاق الميزة.",
  "every AI provider we use is listed as a sub-processor.":
    "كل مزوّد ذكاء اصطناعي نستعين به مُدرَج كمعالِج فرعي.",
  "AI output can be wrong. You are responsible for reviewing it before you rely on it.":
    "قد تكون مخرجات الذكاء الاصطناعي خاطئة. وأنت مسؤول عن مراجعتها قبل الاعتماد عليها.",
  "10. Intellectual property and third-party services": "10. الملكية الفكرية وخدمات الأطراف الثالثة",
  "We and our licensors own the Service, its software and the Academorix brand. Subject to these Terms and payment of the fees, we give the Academy a non-exclusive, non-transferable right to use the Service for its own operations during the subscription.":
    "نملك نحن والجهات المرخِّصة لنا الخدمة وبرمجياتها والعلامة التجارية Academorix. ومع مراعاة هذه الشروط وسداد الرسوم، نمنح الأكاديمية حقاً غير حصري وغير قابل للتحويل في استخدام الخدمة لعملياتها الخاصة طوال مدة الاشتراك.",
  "If you send us feedback or suggestions, we may use them without any obligation to you.":
    "إذا أرسلت إلينا ملاحظات أو اقتراحات، جاز لنا استخدامها دون أي التزام تجاهك.",
  "Third-party services you connect, such as Stripe, Footbar or a calendar provider, are governed by their own terms. We are not responsible for them, but we will pass data to them only as you or the relevant guardian instruct.":
    "تخضع خدمات الأطراف الثالثة التي تربطها بالخدمة، مثل Stripe أو Footbar أو مزوّد التقويم، لشروطها الخاصة. ولسنا مسؤولين عنها، غير أننا لن نُمرّر البيانات إليها إلا وفق تعليماتك أو تعليمات ولي الأمر المعني.",
  "11. Confidentiality": "11. السرية",
  "Each party will protect the other's confidential information with at least reasonable care and use it only for the purposes of these Terms. This does not apply to information that is public through no fault of the receiving party, was already known to it, or was developed independently.":
    "يلتزم كل طرف بحماية المعلومات السرية للطرف الآخر ببذل قدر معقول من العناية على الأقل، وباستخدامها حصراً للأغراض المتعلقة بهذه الشروط. ولا يسري ذلك على المعلومات التي أصبحت متاحة للعموم دون تقصير من الطرف المتلقّي، أو كانت معروفة له مسبقاً، أو طُوّرت بصورة مستقلة.",
  "A party may disclose confidential information when the law or a competent authority requires it. Where the law allows, it will tell the other party first.":
    "يجوز لأي طرف الإفصاح عن المعلومات السرية إذا اشترط القانون أو سلطة مختصة ذلك. وحيثما يسمح القانون، يُبلغ الطرف الآخر بذلك أولاً.",
  "12. Security and data location": "12. الأمن وموقع البيانات",
  "We maintain appropriate technical and organisational security measures, described in the DPA and our Trust Center. We do not currently hold security certifications such as ISO/IEC 27001 or SOC 2. Our Trust Center shows the ones we plan to pursue.":
    "نُطبّق تدابير أمنية فنية وتنظيمية مناسبة، موضّحة في اتفاقية معالجة البيانات وفي مركز الثقة لدينا. ولا نحمل حالياً شهادات أمنية مثل ISO/IEC 27001 أو SOC 2. ويُبيّن مركز الثقة لدينا الشهادات التي نعتزم السعي للحصول عليها.",
  "Customer Data is hosted in the European Union (Encore Cloud, Ireland region), as disclosed in our Trust Center. Enterprise customers can discuss other data locations with us.":
    "تُستضاف بيانات العميل في الاتحاد الأوروبي (Encore Cloud، منطقة أيرلندا)، على النحو المُفصح عنه في مركز الثقة لدينا. ويمكن لعملاء Enterprise مناقشة مواقع أخرى للبيانات معنا.",
  "We will notify you of a personal data breach affecting Customer Data as the DPA sets out.":
    "سنُخطرك بأي خرق للبيانات الشخصية يمسّ بيانات العميل على النحو المبيّن في اتفاقية معالجة البيانات.",
  "13. Suspension": "13. التعليق",
  "We may suspend all or part of the Service, for the Academy or for particular users, if:":
    "يجوز لنا تعليق الخدمة كلياً أو جزئياً، بالنسبة إلى الأكاديمية أو إلى مستخدمين بعينهم، في الحالات التالية:",
  "fees are still unpaid 14 days after we notified you that they are overdue;":
    "إذا ظلّت الرسوم غير مسدّدة بعد 14 يوماً من إخطارنا لك بتأخّر سدادها؛",
  "a breach of section 6 creates a risk to people, to other customers or to the Service;":
    "إذا ترتّب على مخالفة البند 6 خطر على الأشخاص أو على العملاء الآخرين أو على الخدمة؛",
  "suspension is needed to deal with a security threat;":
    "إذا كان التعليق ضرورياً للتعامل مع تهديد أمني؛",
  "the law or a competent authority requires it.": "إذا اشترط القانون أو سلطة مختصة ذلك.",
  "We will limit a suspension to what is necessary, tell you in advance where we reasonably can, and restore access promptly once the cause is resolved.":
    "سنقصر أي تعليق على القدر الضروري، ونُبلغك مسبقاً متى أمكننا ذلك على نحو معقول، ونُعيد الوصول فوراً بمجرد زوال سببه.",
  "14. Term and termination": "14. المدة والإنهاء",
  "These Terms start when you accept them and continue while you have a subscription. Monthly and yearly subscriptions renew automatically for the same period unless cancelled before the renewal date, in the console or by notice to us.":
    "تبدأ هذه الشروط عند قبولك لها، وتظل سارية ما دام لديك اشتراك. وتتجدّد الاشتراكات الشهرية والسنوية تلقائياً لمدة مماثلة ما لم تُلغَ قبل تاريخ التجديد، من خلال لوحة التحكم أو بموجب إشعار يُوجَّه إلينا.",
  "Either party may end these Terms by notice if the other commits a material breach and does not fix it within 30 days of being told, or immediately if the other becomes insolvent or stops doing business.":
    "يجوز لأي من الطرفين إنهاء هذه الشروط بموجب إشعار إذا ارتكب الطرف الآخر مخالفة جوهرية ولم يُعالجها خلال 30 يوماً من إبلاغه بها، أو فوراً إذا أصبح الطرف الآخر معسراً أو توقّف عن مزاولة نشاطه.",
  "We may end a paid plan for our convenience only by giving at least 90 days' notice, and we will refund any prepaid fees for the period after it ends. A trial that ends without a plan does not end these Terms: the account stays read-only, with Customer Data kept, until a plan is chosen or you close the account.":
    "لا يجوز لنا إنهاء أي خطة مدفوعة لدواعي ملاءمتنا إلا بموجب إشعار مسبق لا تقل مدته عن 90 يوماً، وسنردّ أي رسوم مدفوعة مقدّماً عن الفترة التالية لانتهائها. ولا يُنهي انتهاءُ التجربة دون اختيار خطة هذه الشروطَ: يبقى الحساب للقراءة فقط، مع الاحتفاظ ببيانات العميل، إلى أن تُختار خطة أو تُغلق الحساب.",
  "When these Terms end, access to the Service ends and any unpaid fees become due. You can export Customer Data for 30 days. After that, we delete it within 90 days, except for data the law requires us to keep. Copies in backups are deleted as the backups are overwritten on their normal cycle.":
    "عند انتهاء هذه الشروط، ينتهي الوصول إلى الخدمة وتُصبح أي رسوم غير مسدّدة مستحقة. ويمكنك تصدير بيانات العميل خلال 30 يوماً. وبعد ذلك، نحذفها خلال 90 يوماً، باستثناء البيانات التي يُلزمنا القانون بالاحتفاظ بها. وتُحذف النسخ الموجودة في النسخ الاحتياطية عند استبدال تلك النسخ الاحتياطية وفق دورتها المعتادة.",
  "Sections that by their nature should survive, including those on fees owed, confidentiality, liability, indemnities and governing law, survive the end of these Terms.":
    "تظل سارية بعد انتهاء هذه الشروط البنود التي يُفترض بطبيعتها أن تظل سارية، بما فيها البنود المتعلقة بالرسوم المستحقة والسرية والمسؤولية والتعويضات والقانون الواجب التطبيق.",
  "15. Warranties and disclaimers": "15. الضمانات وإخلاء المسؤولية",
  "We will provide the Service with reasonable skill and care, and it will perform materially as described in its documentation. If it does not, tell us and we will fix it. If we cannot fix it within a reasonable time, you may end the affected subscription and we will refund prepaid fees for the unused period.":
    "سنُقدّم الخدمة بمهارة وعناية معقولتين، وستعمل بصورة مطابقة جوهرياً لما هو موضّح في وثائقها. وإن لم تكن كذلك، فأبلغنا وسنُصلحها. وإذا تعذّر علينا إصلاحها خلال مدة معقولة، جاز لك إنهاء الاشتراك المتأثر، وسنردّ الرسوم المدفوعة مقدّماً عن الفترة غير المستخدمة.",
  "Each party confirms that it has the authority to enter into these Terms and will comply with the laws that apply to it.":
    "يؤكّد كل طرف أنه يتمتّع بالصلاحية اللازمة لإبرام هذه الشروط، وأنه سيلتزم بالقوانين السارية عليه.",
  "Apart from what these Terms say expressly, and to the extent the law allows, the Service is provided “as is”. We do not promise that it will be uninterrupted or error-free. The Service does not replace professional medical, legal or safeguarding advice.":
    "فيما عدا ما تنصّ عليه هذه الشروط صراحةً، وإلى الحد الذي يسمح به القانون، تُقدَّم الخدمة “على حالتها”. ولا نتعهّد بأنها ستعمل دون انقطاع أو دون أخطاء. ولا تحلّ الخدمة محلّ المشورة المهنية الطبية أو القانونية أو المتعلقة بحماية الأطفال.",
  "16. Limitation of liability": "16. تحديد المسؤولية",
  "Nothing in these Terms limits liability that cannot be limited by law, including liability for fraud, wilful misconduct, or death or personal injury caused by negligence.":
    "ليس في هذه الشروط ما يُقيّد المسؤولية التي لا يجوز تقييدها قانوناً، بما في ذلك المسؤولية عن الاحتيال أو سوء السلوك المتعمّد أو الوفاة أو الإصابة الشخصية الناجمة عن الإهمال.",
  "Neither party is liable for loss of profit, revenue, goodwill or anticipated savings, or for any indirect or consequential loss.":
    "لا يكون أي من الطرفين مسؤولاً عن خسارة الأرباح أو الإيرادات أو السمعة التجارية أو الوفورات المتوقعة، أو عن أي خسارة غير مباشرة أو تبعية.",
  "Each party's total liability arising out of or in connection with these Terms in any 12-month period is limited to the fees paid and payable by the Academy for the Service in the 12 months before the event giving rise to the claim. For an Academy in its free trial, or read-only after it, the limit is [USD 100 — for counsel to confirm].":
    "تقتصر المسؤولية الإجمالية لكل طرف، الناشئة عن هذه الشروط أو المتعلقة بها، خلال أي فترة مدتها 12 شهراً، على الرسوم المدفوعة والمستحقة الدفع من الأكاديمية مقابل الخدمة خلال الأشهر الـ12 السابقة للواقعة التي نشأت عنها المطالبة. وبالنسبة إلى الأكاديمية في فترة التجربة المجانية، أو في وضع القراءة فقط بعدها، يكون الحد الأقصى [100 USD — للتأكيد من المستشار القانوني].",
  "[For counsel to confirm: a higher cap for breaches of the DPA, and whether the payment of fees and the indemnities in section 17 sit outside the cap.]":
    "[للتأكيد من المستشار القانوني: حدّ أقصى أعلى لمخالفات اتفاقية معالجة البيانات، وما إذا كان سداد الرسوم والتعويضات الواردة في البند 17 يقعان خارج نطاق الحد الأقصى.]",
  "17. Indemnities": "17. التعويضات",
  "We will defend the Academy against any third-party claim that the Service infringes that third party's intellectual property rights, and pay the damages and costs finally awarded. If that happens, we may modify the Service, obtain a licence, or end the affected subscription and refund prepaid fees for the unused period. This does not apply to claims caused by Customer Data, third-party services or use of the Service in breach of these Terms.":
    "سنتولّى الدفاع عن الأكاديمية في مواجهة أي مطالبة من طرف ثالث بأن الخدمة تنتهك حقوق الملكية الفكرية لذلك الطرف الثالث، وسندفع التعويضات والتكاليف المحكوم بها نهائياً. وفي هذه الحالة، يجوز لنا تعديل الخدمة، أو الحصول على ترخيص، أو إنهاء الاشتراك المتأثر وردّ الرسوم المدفوعة مقدّماً عن الفترة غير المستخدمة. ولا يسري ذلك على المطالبات الناجمة عن بيانات العميل أو خدمات الأطراف الثالثة أو استخدام الخدمة بما يُخالف هذه الشروط.",
  "The Academy will defend us against any third-party claim arising from Customer Data (including a lack of lawful basis or consent to process it), from a breach of section 6 by the Academy or its users, or from the programmes and services the Academy sells to families, and pay the damages and costs finally awarded.":
    "تتولّى الأكاديمية الدفاع عنّا في مواجهة أي مطالبة من طرف ثالث تنشأ عن بيانات العميل (بما في ذلك انعدام الأساس القانوني أو الموافقة لمعالجتها)، أو عن مخالفة الأكاديمية أو مستخدميها للبند 6، أو عن البرامج والخدمات التي تبيعها الأكاديمية للعائلات، وتدفع التعويضات والتكاليف المحكوم بها نهائياً.",
  "The party claiming protection must tell the other promptly, let it control the defence and settlement, and cooperate reasonably. A settlement that admits fault on behalf of the protected party needs its consent.":
    "يجب على الطرف الذي يطلب الحماية إبلاغ الطرف الآخر فوراً، وتمكينه من تولّي إدارة الدفاع والتسوية، والتعاون معه على نحو معقول. ويستلزم أي تسوية تتضمّن إقراراً بالخطأ نيابةً عن الطرف المحمي الحصول على موافقته.",
  "18. Changes to these terms": "18. التغييرات على هذه الشروط",
  "We may update these Terms. We will give at least 30 days' notice of a material change, by email or in the console, before it takes effect. A change the law requires may take effect sooner.":
    "يجوز لنا تحديث هذه الشروط. وسنُقدّم إشعاراً لا تقل مدته عن 30 يوماً بأي تغيير جوهري، عبر البريد الإلكتروني أو في لوحة التحكم، قبل سريانه. ويجوز أن يسري التغيير الذي يقتضيه القانون في وقت أقرب.",
  "If you do not accept a material change, you may end your subscription before the change takes effect, and we will refund prepaid fees for the remaining period. If you continue to use the Service after that date, you accept the updated Terms. Terms negotiated in a signed Order Form are not changed this way.":
    "إذا لم تقبل تغييراً جوهرياً، جاز لك إنهاء اشتراكك قبل سريان التغيير، وسنردّ الرسوم المدفوعة مقدّماً عن الفترة المتبقية. وإذا واصلت استخدام الخدمة بعد ذلك التاريخ، تُعدّ قابلاً للشروط المحدّثة. ولا تتغيّر بهذه الطريقة الشروط المتفاوض عليها في نموذج طلب موقّع.",
  "19. General": "19. أحكام عامة",
  "Neither party is liable for delays or failures caused by events beyond its reasonable control.":
    "لا يكون أي من الطرفين مسؤولاً عن التأخير أو الإخفاق الناجم عن أحداث خارجة عن سيطرته المعقولة.",
  "We may assign these Terms to an affiliate or to a successor of our business by giving notice. The Academy may assign them with our written consent, which we will not unreasonably withhold. We may use subcontractors, and we remain responsible for them.":
    "يجوز لنا التنازل عن هذه الشروط لإحدى الشركات التابعة أو لخلف في أعمالنا بموجب إشعار. ويجوز للأكاديمية التنازل عنها بموافقتنا الكتابية، والتي لن نحجبها دون مبرر معقول. ويجوز لنا الاستعانة بمقاولين من الباطن، ونظل مسؤولين عنهم.",
  "Notices to the Academy go to its account administrator's email address. Notices to us go to legal@academorix.com and to our registered address.":
    "تُوجَّه الإشعارات إلى الأكاديمية على عنوان البريد الإلكتروني لمسؤول حسابها. وتُوجَّه الإشعارات إلينا على legal@academorix.com وإلى عنواننا المسجّل.",
  "These Terms, with the documents in section 1, are the entire agreement between the parties about the Service. If a provision is found unenforceable, the rest stays in force. A failure to enforce a right is not a waiver of it. The parties are independent contractors.":
    "تُشكّل هذه الشروط، مع الوثائق المشار إليها في البند 1، الاتفاق الكامل بين الطرفين بشأن الخدمة. وإذا تبيّن أن أي حكم غير قابل للتنفيذ، يظل باقي الأحكام سارياً. ولا يُعدّ عدم إعمال أي حق تنازلاً عنه. والطرفان متعاقدان مستقلان.",
  "These Terms may be accepted electronically, which has the same effect as a signature under the UAE Federal Decree-Law No. 46 of 2021 on Electronic Transactions and Trust Services.":
    "يجوز قبول هذه الشروط إلكترونياً، ويكون لذلك الأثر ذاته للتوقيع بموجب المرسوم بقانون اتحادي رقم (46) لسنة 2021 بشأن المعاملات الإلكترونية وخدمات الثقة.",
  "These Terms are written in English. If a translation differs from the English version, the English version prevails.":
    "حُرّرت هذه الشروط باللغة الإنجليزية. وإذا اختلفت أي ترجمة عن النسخة الإنجليزية، تكون النسخة الإنجليزية هي المعتمدة.",
  "20. Governing law and disputes": "20. القانون الواجب التطبيق وتسوية النزاعات",
  "These Terms, and any dispute arising out of or in connection with them, are governed by the laws of the United Arab Emirates as applied in the Emirate of Ras Al Khaimah.":
    "تخضع هذه الشروط، وأي نزاع ينشأ عنها أو يتعلق بها، لقوانين الإمارات العربية المتحدة كما تُطبَّق في إمارة رأس الخيمة.",
  "The parties will first try to resolve a dispute in good faith by negotiation between senior representatives for 30 days.":
    "يسعى الطرفان أولاً إلى تسوية أي نزاع بحسن نية من خلال التفاوض بين ممثليهما من كبار المسؤولين لمدة 30 يوماً.",
  "If the dispute is not resolved, the courts of the Emirate of Ras Al Khaimah have exclusive jurisdiction. [For counsel to confirm.]":
    "إذا لم تتم تسوية النزاع، تختص محاكم إمارة رأس الخيمة حصرياً بالنظر فيه. [للتأكيد من المستشار القانوني.]",
  "Either party may ask a competent court for urgent interim relief.":
    "يجوز لأي من الطرفين أن يطلب من محكمة مختصة اتخاذ تدابير وقتية مستعجلة.",
  "21. Contact": "21. التواصل",
  "Figentra Technologies FZ-LLC, VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.":
    "Figentra Technologies FZ-LLC، VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة.",
  "Legal notices and privacy requests: legal@academorix.com.":
    "الإشعارات القانونية وطلبات الخصوصية: legal@academorix.com.",
  // privacy
  "Figentra Technologies FZ-LLC runs Academorix. For our website and for Academorix accounts, we decide how personal data is used: we are the controller.":
    "تتولى شركة Figentra Technologies FZ-LLC تشغيل Academorix. وفيما يخص موقعنا الإلكتروني وحسابات Academorix، فإننا نحدد كيفية استخدام البيانات الشخصية، أي أننا المتحكّم.",
  "For athletes, families and staff inside an academy, the academy decides, and we process that data on its behalf. Ask your academy first.":
    "أما فيما يخص الرياضيين والعائلات والموظفين داخل الأكاديمية، فإن الأكاديمية هي التي تقرر، ونحن نعالج تلك البيانات نيابةً عنها. يُرجى التواصل مع أكاديميتك أولاً.",
  "We collect what running an academy needs. Children's data never goes to analytics or advertising.":
    "نجمع ما يتطلبه تشغيل الأكاديمية. ولا تُستخدم بيانات الأطفال مطلقاً لأغراض التحليلات أو الإعلانات.",
  "Medical and safeguarding records are kept apart, restricted, and never used for analytics or AI.":
    "تُحفظ السجلات الطبية وسجلات حماية الأطفال بصورة منفصلة ومقيّدة، ولا تُستخدم مطلقاً لأغراض التحليلات أو الذكاء الاصطناعي.",
  "Analytics and session replay run only if you say yes.":
    "لا تعمل التحليلات وإعادة عرض الجلسات إلا بعد موافقتك.",
  "You can access, correct, export or delete your data. Write to legal@academorix.com.":
    "يمكنك الاطلاع على بياناتك أو تصحيحها أو تصديرها أو حذفها. راسلنا على legal@academorix.com.",
  "1. Who we are and what this policy covers": "1. من نحن وما الذي تشمله هذه السياسة",
  "Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) under Services Licence No. 47034892, with its registered address at VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates. In this policy, “we”, “us” and “our” mean Figentra Technologies FZ-LLC.":
    "Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في المنطقة الحرة، مرخّصة من هيئة منطقة رأس الخيمة الاقتصادية (راكز) بموجب رخصة الخدمات رقم 47034892، وعنوانها المسجّل: VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة. ويُقصد بـ“نحن” وضمائر المتكلم في هذه السياسة شركة Figentra Technologies FZ-LLC.",
  "This policy explains how we handle personal data about visitors to academorix.com, people who contact us or book a demo, the people who hold Academorix accounts, and the athletes, families and staff whose records academies keep in Academorix.":
    "توضح هذه السياسة كيفية تعاملنا مع البيانات الشخصية المتعلقة بزوار academorix.com، والأشخاص الذين يتواصلون معنا أو يحجزون عرضاً توضيحياً، وأصحاب حسابات Academorix، والرياضيين والعائلات والموظفين الذين تحتفظ الأكاديميات بسجلاتهم في Academorix.",
  "We follow the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data (the UAE PDPL) and, for academies and users in Saudi Arabia, the Saudi Personal Data Protection Law issued by Royal Decree No. M/19 of 1443H, as amended, and its implementing regulations (the Saudi PDPL), as well as other data protection laws that apply.":
    "نلتزم بالمرسوم بقانون اتحادي رقم (45) لسنة 2021 بشأن حماية البيانات الشخصية (“قانون حماية البيانات الشخصية الإماراتي”)، وبالنسبة إلى الأكاديميات والمستخدمين في المملكة العربية السعودية، بنظام حماية البيانات الشخصية السعودي الصادر بالمرسوم الملكي رقم (م/19) لعام 1443هـ وتعديلاته، ولوائحه التنفيذية (“نظام حماية البيانات الشخصية السعودي”)، فضلاً عن قوانين حماية البيانات الأخرى السارية.",
  "2. Our two roles": "2. دورانا",
  "The law gives different duties to the organisation that decides why and how data is used (the controller) and to one that processes data on its behalf (the processor).":
    "يفرض القانون واجبات مختلفة على الجهة التي تقرر سبب استخدام البيانات وكيفيته (المتحكّم)، وعلى الجهة التي تعالج البيانات نيابةً عنها (المعالِج).",
  "We are the controller for website visitors, demo and contact requests, the business contact and billing details of academy customers, the sign-in and security data of every Academorix account, and our own marketing.":
    "نحن المتحكّم فيما يخص زوار الموقع الإلكتروني، وطلبات العروض التوضيحية والتواصل، وبيانات الاتصال التجارية والفوترة الخاصة بعملائنا من الأكاديميات، وبيانات تسجيل الدخول والأمان لكل حساب في Academorix، وأنشطتنا التسويقية الخاصة.",
  "We are a processor for the records an academy keeps about its athletes, guardians, families and staff, such as profiles, schedules, attendance, progress, messages, payments, consents, and medical and safeguarding records. The academy is the controller and decides why and how that data is used.":
    "نحن المعالِج فيما يخص السجلات التي تحتفظ بها الأكاديمية عن رياضييها وأولياء الأمور والعائلات والموظفين لديها، مثل الملفات الشخصية والجداول والحضور والتقدّم والرسائل والمدفوعات والموافقات والسجلات الطبية وسجلات حماية الأطفال. والأكاديمية هي المتحكّم، وهي التي تقرر سبب استخدام تلك البيانات وكيفيته.",
  "If you are a guardian, athlete or staff member of an academy, please contact the academy first about your data. If you contact us instead, we will pass your request to the academy and help it respond.":
    "إذا كنت ولي أمر أو رياضياً أو موظفاً في أكاديمية، فيُرجى التواصل مع الأكاديمية أولاً بشأن بياناتك. وإذا تواصلت معنا بدلاً من ذلك، فسنحيل طلبك إلى الأكاديمية ونساعدها في الرد عليه.",
  "3. Personal data we collect as controller": "3. البيانات الشخصية التي نجمعها بصفتنا المتحكّم",
  "Depending on how you use our website and services, we collect:":
    "بحسب طريقة استخدامك لموقعنا الإلكتروني وخدماتنا، نجمع ما يلي:",
  "website data: pages viewed, browser and device type, approximate location derived from your IP address, and the referring page;":
    "بيانات الموقع الإلكتروني: الصفحات التي تمت زيارتها، ونوع المتصفح والجهاز، والموقع التقريبي المستنتج من عنوان IP الخاص بك، والصفحة المُحيلة؛",
  "form data from demo, contact and DPA requests: name, work email, phone number, academy name, country, role, academy size, your message and your marketing preference;":
    "بيانات النماذج الواردة من طلبات العروض التوضيحية والتواصل واتفاقية معالجة البيانات: الاسم، والبريد الإلكتروني للعمل، ورقم الهاتف، واسم الأكاديمية، والدولة، والدور الوظيفي، وحجم الأكاديمية، ورسالتك، وتفضيلاتك التسويقية؛",
  "account and sign-in data: name, email, phone number, a hash of your password (we never see the password itself), passkeys, multi-factor settings, sign-in times, IP address and device;":
    "بيانات الحساب وتسجيل الدخول: الاسم، والبريد الإلكتروني، ورقم الهاتف، وقيمة تجزئة (hash) لكلمة مرورك (ولا نطّلع على كلمة المرور نفسها مطلقاً)، ومفاتيح المرور، وإعدادات المصادقة متعددة العوامل، وأوقات تسجيل الدخول، وعنوان IP، والجهاز؛",
  "billing data: the academy's legal name, address, VAT number, billing contact, plan and invoices. Card details are collected and held by Stripe, not by us;":
    "بيانات الفوترة: الاسم القانوني للأكاديمية، وعنوانها، ورقم تسجيلها في ضريبة القيمة المضافة، وجهة الاتصال للفوترة، والباقة، والفواتير. وتتولى Stripe جمع بيانات البطاقات والاحتفاظ بها، لا نحن؛",
  "support data: your messages, call notes and anything you attach;":
    "بيانات الدعم: رسائلك، وملاحظات المكالمات، وأي مرفقات ترسلها؛",
  "usage data: events in our apps, such as which feature was used, sent with opaque ids and only if you consent to analytics, and security logs, which we always keep.":
    "بيانات الاستخدام: الأحداث داخل تطبيقاتنا، مثل الميزة التي استُخدمت، وتُرسل بمعرّفات غير دالّة على الهوية ولا تُجمع إلا إذا وافقت على التحليلات، وسجلات الأمان التي نحتفظ بها دائماً.",
  "4. Personal data we process for academies": "4. البيانات الشخصية التي نعالجها لصالح الأكاديميات",
  "On an academy's behalf, and only as it instructs, we process:":
    "نعالج، نيابةً عن الأكاديمية ووفقاً لتعليماتها فقط، ما يلي:",
  "athlete data: name, date of birth, gender, photo (with consent), sport, squad, attendance, progress, goals, awards and match data, and wearable data if a guardian connects a device;":
    "بيانات الرياضيين: الاسم، وتاريخ الميلاد، والجنس، والصورة (بموافقة)، والرياضة، والفريق، والحضور، والتقدّم، والأهداف، والجوائز، وبيانات المباريات، وبيانات الأجهزة القابلة للارتداء إذا ربط ولي الأمر جهازاً؛",
  "guardian and family data: names, relationship to the athlete, contact details, people authorised to collect the athlete, consent choices, payments and messages;":
    "بيانات أولياء الأمور والعائلات: الأسماء، وصلة القرابة بالرياضي، وبيانات الاتصال، والأشخاص المصرّح لهم باستلام الرياضي، وخيارات الموافقة، والمدفوعات، والرسائل؛",
  "staff data: name, role, contact details, qualifications, background-check status and expiry dates, and schedules;":
    "بيانات الموظفين: الاسم، والدور الوظيفي، وبيانات الاتصال، والمؤهلات، وحالة التحقق من السجل وتواريخ انتهائه، والجداول؛",
  "medical data: allergies, conditions, injuries, return-to-play clearance and emergency information;":
    "البيانات الطبية: الحساسية، والحالات الصحية، والإصابات، وإذن العودة إلى اللعب، ومعلومات الطوارئ؛",
  "safeguarding data: concerns, incidents and cases;":
    "بيانات حماية الأطفال: المخاوف، والحوادث، والحالات؛",
  "payment data: fees, payment status and ledger records. Card details are held by Stripe.":
    "بيانات الدفع: الرسوم، وحالة الدفع، وسجلات دفتر الحسابات. وتحتفظ Stripe ببيانات البطاقات.",
  "5. How and why we use personal data": "5. كيفية استخدامنا للبيانات الشخصية وأسباب ذلك",
  "As controller, we use personal data for these purposes, on these legal bases:":
    "بصفتنا المتحكّم، نستخدم البيانات الشخصية للأغراض التالية، واستناداً إلى الأسس القانونية التالية:",
  "to provide, secure and support the Service: performance of our contract with the academy, and our legitimate interest in running a secure service;":
    "لتقديم الخدمة وتأمينها ودعمها: تنفيذ عقدنا مع الأكاديمية، ومصلحتنا المشروعة في تشغيل خدمة آمنة؛",
  "to create and manage accounts, authenticate users and prevent fraud and abuse: performance of a contract, legitimate interests and legal obligations;":
    "لإنشاء الحسابات وإدارتها، والتحقق من هوية المستخدمين، ومنع الاحتيال وإساءة الاستخدام: تنفيذ العقد، والمصالح المشروعة، والالتزامات القانونية؛",
  "to bill academies and keep tax records: performance of a contract and legal obligations;":
    "لإصدار فواتير الأكاديميات والاحتفاظ بالسجلات الضريبية: تنفيذ العقد والالتزامات القانونية؛",
  "to answer demo, contact and support requests: steps you ask us to take before a contract, and legitimate interests;":
    "للرد على طلبات العروض التوضيحية والتواصل والدعم: الخطوات التي تطلب منا اتخاذها قبل إبرام العقد، والمصالح المشروعة؛",
  "to understand and improve the product through analytics: your consent;":
    "لفهم المنتج وتحسينه من خلال التحليلات: موافقتك؛",
  "to send marketing email to business contacts: your consent, or a legitimate interest where the law allows it;":
    "لإرسال رسائل البريد الإلكتروني التسويقية إلى جهات الاتصال التجارية: موافقتك، أو المصلحة المشروعة حيثما يسمح القانون بذلك؛",
  "to comply with the law and to establish or defend legal claims: legal obligations and legitimate interests.":
    "للامتثال للقانون، ولإثبات المطالبات القانونية أو الدفاع عنها: الالتزامات القانونية والمصالح المشروعة.",
  "Where we rely on consent, you can withdraw it at any time. This does not affect processing that took place before you withdrew it. Under the Saudi PDPL, we do not rely on legitimate interest to process sensitive data.":
    "حيثما نعتمد على الموافقة، يمكنك سحبها في أي وقت. ولا يؤثر ذلك في المعالجة التي تمت قبل سحبها. وبموجب نظام حماية البيانات الشخصية السعودي، لا نعتمد على المصلحة المشروعة لمعالجة البيانات الحساسة.",
  "As processor, we use academy data only to provide the Service on the academy's instructions, as our Terms and DPA set out.":
    "بصفتنا المعالِج، لا نستخدم بيانات الأكاديمية إلا لتقديم الخدمة وفقاً لتعليمات الأكاديمية، على النحو المبيّن في شروطنا واتفاقية معالجة البيانات.",
  "6. Children and guardians": "6. الأطفال وأولياء الأمور",
  "Many athletes are under 18. We process children's data on behalf of academies, and the academy obtains a guardian's consent where the law requires it.":
    "كثير من الرياضيين دون سن 18 عاماً. ونعالج بيانات الأطفال نيابةً عن الأكاديميات، وتحصل الأكاديمية على موافقة ولي الأمر حيثما يقتضي القانون ذلك.",
  "Academorix records a guardian's consent separately for each purpose:":
    "يسجّل Academorix موافقة ولي الأمر بصورة منفصلة لكل غرض:",
  "A guardian can change these choices at any time in the family app or by asking the academy. The Service respects them: for example, a child's photo is not used where photo consent has not been given.":
    "يمكن لولي الأمر تغيير هذه الخيارات في أي وقت عبر تطبيق العائلة أو بالطلب من الأكاديمية. وتلتزم الخدمة بهذه الخيارات: فعلى سبيل المثال، لا تُستخدم صورة الطفل ما لم تُمنح الموافقة على الصور.",
  "We never sell children's data, use it for advertising or marketing profiles, or send children's names, photos or medical information to analytics tools. Guardians can see which staff opened their child's record.":
    "لا نبيع بيانات الأطفال مطلقاً، ولا نستخدمها للإعلانات أو لإنشاء ملفات تعريف تسويقية، ولا نرسل أسماء الأطفال أو صورهم أو معلوماتهم الطبية إلى أدوات التحليلات. ويمكن لأولياء الأمور معرفة الموظفين الذين فتحوا سجل طفلهم.",
  "Our website is not directed at children, and we do not knowingly collect children's data through it.":
    "موقعنا الإلكتروني غير موجّه إلى الأطفال، ولا نجمع بيانات الأطفال من خلاله عن علم.",
  "When a young person can manage their own data depends on local law. The academy decides this with the guardian.":
    "يتوقف تحديد الوقت الذي يمكن فيه للشاب إدارة بياناته بنفسه على القانون المحلي. وتقرر الأكاديمية ذلك بالتنسيق مع ولي الأمر.",
  "7. Medical and safeguarding data": "7. البيانات الطبية وبيانات حماية الأطفال",
  "Medical information is kept in a separate, isolated database that nothing else joins to. Only guardians and authorised medical staff see the full record. A coach sees an athlete's emergency information only around the time of that athlete's session.":
    "تُحفظ المعلومات الطبية في قاعدة بيانات منفصلة ومعزولة لا ترتبط بها أي بيانات أخرى. ولا يطّلع على السجل الكامل إلا أولياء الأمور والموظفون الطبيون المصرّح لهم. ولا يرى المدرب معلومات الطوارئ الخاصة بالرياضي إلا في الوقت المحيط بموعد حصة ذلك الرياضي.",
  "Safeguarding records are restricted to the staff the academy designates.":
    "يقتصر الوصول إلى سجلات حماية الأطفال على الموظفين الذين تعيّنهم الأكاديمية.",
  "Medical and safeguarding records are never used for analytics, advertising, AI features or aggregated statistics, and session replay never runs on those screens. Every access is written to a tamper-evident audit log.":
    "لا تُستخدم السجلات الطبية وسجلات حماية الأطفال مطلقاً لأغراض التحليلات أو الإعلانات أو ميزات الذكاء الاصطناعي أو الإحصاءات المجمّعة، ولا تعمل إعادة عرض الجلسات مطلقاً على تلك الشاشات. ويُدوَّن كل وصول إليها في سجل تدقيق مقاوم للعبث.",
  "8. Who we share data with": "8. الجهات التي نشارك البيانات معها",
  "We do not sell personal data. We share it only with:":
    "لا نبيع البيانات الشخصية. ولا نشاركها إلا مع:",
  "the academy, for data we process on its behalf;":
    "الأكاديمية، فيما يخص البيانات التي نعالجها نيابةً عنها؛",
  "our sub-processors, listed below, under written contracts that protect the data;":
    "المعالِجين الفرعيين التابعين لنا، المدرجين أدناه، بموجب عقود مكتوبة تحمي البيانات؛",
  "professional advisers, such as lawyers and auditors, under a duty of confidentiality;":
    "المستشارين المهنيين، مثل المحامين والمدققين، الملتزمين بواجب السرية؛",
  "public authorities, when the law requires it;": "السلطات العامة، عندما يقتضي القانون ذلك؛",
  "a buyer or successor of our business, with notice to you.":
    "مشترٍ لأعمالنا أو خلفٍ لها، مع إخطارك بذلك.",
  "Our sub-processors are:": "المعالِجون الفرعيون التابعون لنا هم:",
  "Stripe — payment processing and payouts for academies (Stripe Connect).":
    "Stripe — معالجة المدفوعات وصرف المستحقات للأكاديميات (Stripe Connect).",
  "Resend — delivery of transactional email.":
    "Resend — إرسال رسائل البريد الإلكتروني الخاصة بالمعاملات.",
  "Sanity — content management for our website. No academy data.":
    "Sanity — إدارة محتوى موقعنا الإلكتروني. لا تشمل أي بيانات للأكاديميات.",
  "Cloudflare — website hosting, content delivery and protection against attacks.":
    "Cloudflare — استضافة الموقع الإلكتروني، وتوصيل المحتوى، والحماية من الهجمات.",
  "Encore Cloud — application hosting, deployment and file storage, in its Ireland region (EU).":
    "Encore Cloud — استضافة التطبيق ونشره وتخزين الملفات، في منطقته في أيرلندا (الاتحاد الأوروبي).",
  "Neon — the application's databases and their backups, provisioned through Encore Cloud.":
    "Neon — قواعد بيانات التطبيق ونسخها الاحتياطية، تُجهَّز عبر Encore Cloud.",
  "PostHog — product analytics and masked session replay, only with consent. Hosted in the EU.":
    "PostHog — تحليلات المنتج وإعادة عرض الجلسات مع إخفاء البيانات، بموافقة فقط. مستضاف في الاتحاد الأوروبي.",
  "Google Analytics 4 — website analytics on academorix.com only, only with consent. No academy data.":
    "Google Analytics 4 — تحليلات الموقع الإلكتروني على academorix.com فقط، بموافقة فقط. لا تشمل أي بيانات للأكاديميات.",
  "Expo — delivery of push notifications to the mobile apps.":
    "Expo — إرسال الإشعارات الفورية إلى تطبيقات الهاتف المحمول.",
  "Footbar — optional wearables integration, only when a guardian consents.":
    "Footbar — تكامل اختياري مع الأجهزة القابلة للارتداء، فقط عند موافقة ولي الأمر.",
  "Better Stack — our status page (status.academorix.com).":
    "Better Stack — صفحة الحالة الخاصة بنا (status.academorix.com).",
  "Amazon Web Services (Amazon Bedrock) — Academorix AI, only when an academy turns it on. Processed in the EU.":
    "Amazon Web Services (Amazon Bedrock) — Academorix AI، فقط عندما تفعّله الأكاديمية. يُعالَج في الاتحاد الأوروبي.",
  "Anthropic — Academorix AI, only when an academy chooses it as its AI provider.":
    "Anthropic — Academorix AI، فقط عندما تختاره الأكاديمية مزوّداً للذكاء الاصطناعي لديها.",
  "Amazon Web Services (Amazon Textract) — reading scanned documents an academy imports. Processed in the EU (Ireland).":
    "Amazon Web Services (Amazon Textract) — قراءة المستندات الممسوحة ضوئياً التي تستوردها الأكاديمية. تُعالَج في الاتحاد الأوروبي (أيرلندا).",
  "Intercom — in-app support chat for academy staff. Hosted in the EU.":
    "Intercom — محادثة الدعم داخل التطبيق لموظفي الأكاديمية. مستضافة في الاتحاد الأوروبي.",
  "This list will be confirmed before general availability. The current list, including where each provider processes data, is published in our Trust Center.":
    "سيتم تأكيد هذه القائمة قبل الإتاحة العامة. وتُنشر القائمة الحالية، بما في ذلك أماكن معالجة كل مزوّد للبيانات، في مركز الثقة الخاص بنا.",
  "If Academorix later lets a family link a child's record between two academies, it will share only the fields the guardian approves, and never medical or safeguarding records.":
    "إذا أتاح Academorix لاحقاً للعائلة ربط سجل طفلها بين أكاديميتين، فلن يشارك إلا الحقول التي يوافق عليها ولي الأمر، ولن يشارك مطلقاً السجلات الطبية أو سجلات حماية الأطفال.",
  "9. Cookies and analytics": "9. ملفات تعريف الارتباط والتحليلات",
  "We use strictly necessary cookies and similar storage to run our website and apps. Analytics (Google Analytics 4 and Cloudflare Web Analytics on the website, PostHog on the website and console), error reports on the website (Sentry) and session replay run only after you say yes, and you can change your choice at any time with “Privacy choices” in the footer. Our cookie policy lists every cookie and storage key.":
    "نستخدم ملفات تعريف الارتباط الضرورية تماماً ووسائل التخزين المماثلة لتشغيل موقعنا الإلكتروني وتطبيقاتنا. ولا تعمل التحليلات (Google Analytics 4 و Cloudflare Web Analytics على الموقع الإلكتروني، و PostHog على الموقع الإلكتروني ولوحة التحكم) وتقارير الأخطاء على الموقع الإلكتروني (Sentry) وإعادة عرض الجلسات إلا بعد موافقتك، ويمكنك تغيير اختيارك في أي وقت عبر “خيارات الخصوصية” في تذييل الصفحة. وتدرج سياسة ملفات تعريف الارتباط الخاصة بنا كل ملف تعريف ارتباط وكل مفتاح تخزين.",
  "10. International transfers": "10. عمليات النقل الدولية",
  "Academy data is hosted in the European Union (Encore Cloud, Ireland region), as disclosed in our Trust Center.":
    "تُستضاف بيانات الأكاديميات في الاتحاد الأوروبي (Encore Cloud، منطقة أيرلندا)، على النحو المفصح عنه في مركز الثقة الخاص بنا.",
  "Some sub-processors process limited data in other countries. For example, PostHog processes analytics events in the EU, and Stripe, Cloudflare, Resend and Expo operate international networks.":
    "يعالج بعض المعالِجين الفرعيين بيانات محدودة في دول أخرى. فعلى سبيل المثال، تعالج PostHog أحداث التحليلات في الاتحاد الأوروبي، وتشغّل Stripe و Cloudflare و Resend و Expo شبكات دولية.",
  "We transfer personal data out of the UAE or Saudi Arabia only as the UAE PDPL and the Saudi PDPL allow: to a country with an adequate level of protection, with appropriate safeguards such as contractual clauses, or under another exception the law provides. We will tell academies before moving their data to another hosting region.":
    "لا ننقل البيانات الشخصية خارج الإمارات أو المملكة العربية السعودية إلا بما يسمح به قانون حماية البيانات الشخصية الإماراتي ونظام حماية البيانات الشخصية السعودي: إلى دولة تتمتع بمستوى حماية كافٍ، أو مع ضمانات مناسبة مثل البنود التعاقدية، أو بموجب استثناء آخر ينص عليه القانون. وسنُخطر الأكاديميات قبل نقل بياناتها إلى منطقة استضافة أخرى.",
  "11. How long we keep data": "11. مدة احتفاظنا بالبيانات",
  "We keep personal data only as long as we need it:":
    "لا نحتفظ بالبيانات الشخصية إلا للمدة التي نحتاج إليها:",
  "account data: while the account is open, then deleted or anonymised within 90 days of closure, unless we need it for a legal reason;":
    "بيانات الحساب: طوال مدة بقاء الحساب مفتوحاً، ثم تُحذف أو تُجهَّل خلال 90 يوماً من إغلاقه، ما لم نحتج إليها لسبب قانوني؛",
  "academy records we process as processor: as the academy instructs. When a subscription ends, the academy can export its data for 30 days, and we delete it within 90 days after that;":
    "سجلات الأكاديميات التي نعالجها بصفتنا المعالِج: وفقاً لتعليمات الأكاديمية. وعند انتهاء الاشتراك، يمكن للأكاديمية تصدير بياناتها خلال 30 يوماً، ونحذفها خلال 90 يوماً بعد ذلك؛",
  "billing and tax records: for as long as tax and accounting laws require, currently up to seven years in the UAE;":
    "سجلات الفوترة والسجلات الضريبية: طوال المدة التي تقتضيها قوانين الضرائب والمحاسبة، وهي حالياً سبع سنوات كحد أقصى في الإمارات؛",
  "demo and contact requests: up to 24 months after our last contact, unless you become a customer;":
    "طلبات العروض التوضيحية والتواصل: مدة أقصاها 24 شهراً بعد آخر تواصل بيننا، ما لم تصبح عميلاً؛",
  "security logs: up to 12 months. Audit-log entries: for the retention period set for each kind of record;":
    "سجلات الأمان: مدة أقصاها 12 شهراً. أما قيود سجل التدقيق: فطوال فترة الاحتفاظ المحددة لكل نوع من السجلات؛",
  "analytics data: [retention period — to be confirmed in each provider's settings];":
    "بيانات التحليلات: [فترة الاحتفاظ — سيُحدَّد لاحقاً في إعدادات كل مزوّد]؛",
  "consent records: while the consent is in effect, and afterwards for as long as we need to show it was given.":
    "سجلات الموافقة: طوال سريان الموافقة، وبعد ذلك طوال المدة التي نحتاج فيها إلى إثبات منحها.",
  "Backups are overwritten on their normal cycle and are protected until then.":
    "يُكتب فوق النسخ الاحتياطية وفق دورتها المعتادة، وتظل محمية حتى ذلك الحين.",
  "12. How we protect data": "12. كيفية حمايتنا للبيانات",
  "Our measures include encryption in transit and at rest, separation of each academy's data in the application and again in the database, least-privilege and time-bound staff access, multi-factor sign-in, audit logging, and automated backups with rehearsed restores.":
    "تشمل تدابيرنا التشفير أثناء النقل وأثناء التخزين، والفصل بين بيانات كل أكاديمية في التطبيق ومرة أخرى في قاعدة البيانات، ووصول الموظفين وفق مبدأ الحد الأدنى من الصلاحيات ولمدة محددة، وتسجيل الدخول متعدد العوامل، وتسجيل عمليات التدقيق، والنسخ الاحتياطي الآلي مع عمليات استعادة يجري التدرّب عليها.",
  "We do not currently hold ISO/IEC 27001 or SOC 2 certification. Our Trust Center shows the certifications we plan to pursue.":
    "لا نحمل حالياً شهادة ISO/IEC 27001 أو SOC 2. ويبيّن مركز الثقة الخاص بنا الشهادات التي نعتزم الحصول عليها.",
  "13. Personal data breaches": "13. خرق البيانات الشخصية",
  "If a breach affects academy data, we notify the academy without undue delay, as our DPA sets out, and help it meet its own duties.":
    "إذا أثّر خرق على بيانات الأكاديمية، فإننا نُخطر الأكاديمية دون تأخير غير مبرر، على النحو المبيّن في اتفاقية معالجة البيانات الخاصة بنا، ونساعدها في الوفاء بواجباتها.",
  "If a breach affects data we control, we notify the UAE Data Office, the Saudi Data & AI Authority (SDAIA) and the people affected when and as the law requires. Under the Saudi PDPL's implementing regulations, the regulator must be notified within 72 hours of becoming aware of a qualifying breach.":
    "إذا أثّر خرق على بيانات نتحكم فيها، فإننا نُخطر مكتب الإمارات للبيانات، والهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا)، والأشخاص المتأثرين، متى وكيفما يقتضي القانون ذلك. وبموجب اللوائح التنفيذية لنظام حماية البيانات الشخصية السعودي، يجب إخطار الجهة التنظيمية خلال 72 ساعة من العلم بالخرق المستوفي للشروط.",
  "14. Your rights and how to use them": "14. حقوقك وكيفية ممارستها",
  "Depending on the law that applies to you, you have the right to:":
    "بحسب القانون المنطبق عليك، يحق لك:",
  "be told how your data is processed;": "إبلاغك بكيفية معالجة بياناتك؛",
  "access your data and receive a copy;": "الوصول إلى بياناتك والحصول على نسخة منها؛",
  "have inaccurate or incomplete data corrected;": "تصحيح البيانات غير الدقيقة أو غير المكتملة؛",
  "have your data erased;": "محو بياناتك؛",
  "restrict or stop processing, and object to direct marketing;":
    "تقييد المعالجة أو إيقافها، والاعتراض على التسويق المباشر؛",
  "receive your data in a structured, machine-readable format and have it moved to another provider;":
    "الحصول على بياناتك بصيغة منظمة وقابلة للقراءة آلياً، ونقلها إلى مزوّد آخر؛",
  "object to decisions made solely by automated processing that significantly affect you;":
    "الاعتراض على القرارات المتخذة بناءً على المعالجة الآلية وحدها والتي تؤثر فيك تأثيراً كبيراً؛",
  "withdraw consent at any time.": "سحب الموافقة في أي وقت.",
  "To use a right, write to legal@academorix.com. For data an academy holds about you or your child, contact the academy first; guardians can also manage consents in the family app. We may ask you to confirm your identity. A guardian may act for their child.":
    "لممارسة أي حق، راسلنا على legal@academorix.com. وفيما يخص البيانات التي تحتفظ بها الأكاديمية عنك أو عن طفلك، تواصل مع الأكاديمية أولاً؛ ويمكن لأولياء الأمور أيضاً إدارة الموافقات في تطبيق العائلة. وقد نطلب منك تأكيد هويتك. ويجوز لولي الأمر التصرف نيابةً عن طفله.",
  "We respond within 30 days, or within the time the applicable law sets. If we need longer, we will tell you why. Requests are free, unless they are manifestly unfounded or excessive.":
    "نرد خلال 30 يوماً، أو خلال المدة التي يحددها القانون المعمول به. وإذا احتجنا إلى مدة أطول، فسنبلغك بالسبب. والطلبات مجانية، ما لم تكن غير مستندة إلى أساس بشكل واضح أو مفرطة.",
  "You can complain to the UAE Data Office or, in Saudi Arabia, to SDAIA. We would welcome the chance to help first.":
    "يمكنك تقديم شكوى إلى مكتب الإمارات للبيانات، أو إلى سدايا في المملكة العربية السعودية. ويسعدنا أن تتاح لنا الفرصة لمساعدتك أولاً.",
  "15. Marketing": "15. التسويق",
  "We send marketing email to business contacts only with consent, or where the law otherwise allows it, and every message has an unsubscribe link. We never send marketing to children.":
    "لا نرسل رسائل البريد الإلكتروني التسويقية إلى جهات الاتصال التجارية إلا بموافقتها، أو حيثما يسمح القانون بخلاف ذلك، وتتضمن كل رسالة رابطاً لإلغاء الاشتراك. ولا نرسل مطلقاً أي مواد تسويقية إلى الأطفال.",
  "An academy can message families about its own programmes only where a marketing consent is recorded in Academorix.":
    "لا يجوز للأكاديمية مراسلة العائلات بشأن برامجها الخاصة إلا إذا كانت موافقة التسويق مسجّلة في Academorix.",
  "16. Automated decisions and AI": "16. القرارات الآلية والذكاء الاصطناعي",
  "We do not make decisions with legal or similarly significant effects about anyone solely by automated processing.":
    "لا نتخذ بشأن أي شخص قرارات ذات آثار قانونية أو آثار مماثلة في أهميتها بناءً على المعالجة الآلية وحدها.",
  "AI features are coming soon. When they are available, they will be optional, a person will approve their output before it is used, medical and safeguarding records will be excluded, and no third-party AI provider will be allowed to train its models on academy data.":
    "ميزات الذكاء الاصطناعي قادمة قريباً. وعند إتاحتها، ستكون اختيارية، وسيعتمد شخصٌ مخرجاتها قبل استخدامها، وستُستثنى منها السجلات الطبية وسجلات حماية الأطفال، ولن يُسمح لأي مزوّد ذكاء اصطناعي من طرف ثالث بتدريب نماذجه على بيانات الأكاديميات.",
  "AI features are optional and stay off until the academy turns them on. A person approves their output before it is used, medical and safeguarding records are excluded, and no third-party AI provider may train its models on academy data.":
    "مزايا الذكاء الاصطناعي اختيارية وتظل معطّلة إلى أن تفعّلها الأكاديمية. يعتمد شخصٌ مخرجاتها قبل استخدامها، وتُستثنى السجلات الطبية وسجلات حماية الأطفال، ولا يحق لأي مزوّد ذكاء اصطناعي طرف ثالث تدريب نماذجه على بيانات الأكاديمية.",
  "17. Contact": "17. التواصل",
  "Send privacy questions and requests to legal@academorix.com. We have not appointed a data protection officer; this address reaches the team responsible for data protection.":
    "أرسل أسئلتك وطلباتك المتعلقة بالخصوصية إلى legal@academorix.com. لم نعيّن مسؤولاً لحماية البيانات؛ ويصل هذا العنوان إلى الفريق المسؤول عن حماية البيانات.",
  "18. Changes to this policy": "18. التغييرات على هذه السياسة",
  "We will update this policy when our practices or the law change, and show the date of the latest version at the top. We will tell academies and account holders about material changes in advance, by email or in the console.":
    "سنحدّث هذه السياسة عند تغيّر ممارساتنا أو القانون، وسنعرض تاريخ أحدث إصدار في أعلاها. وسنُخطر الأكاديميات وأصحاب الحسابات مسبقاً بالتغييرات الجوهرية، عبر البريد الإلكتروني أو في لوحة التحكم.",
  // dpa
  "Your academy is the controller of its data. Figentra Technologies FZ-LLC is the processor.":
    "أكاديميتك هي المتحكّم في بياناتها، وشركة Figentra Technologies FZ-LLC هي المعالِج.",
  "We process personal data only on your documented instructions: the Terms, this DPA and your use of the Service.":
    "نعالج البيانات الشخصية وفقاً لتعليماتك الموثّقة فقط: الشروط، وهذه الاتفاقية، واستخدامك للخدمة.",
  "Our sub-processors are listed. You get 30 days' notice before a change, and you can object.":
    "قائمة المعالِجين الفرعيين لدينا منشورة. تتلقى إشعاراً قبل 30 يوماً من أي تغيير، ويحق لك الاعتراض.",
  "We notify you of a personal data breach without undue delay.":
    "نُخطرك بأي خرق للبيانات الشخصية دون تأخير غير مبرر.",
  "Children's, medical and safeguarding data get extra protection and are never used for analytics or AI.":
    "تحظى بيانات الأطفال والبيانات الطبية وبيانات حماية الأطفال بحماية إضافية، ولا تُستخدم مطلقاً لأغراض التحليلات أو الذكاء الاصطناعي.",
  "When the contract ends, you can export your data for 30 days. Then we delete it.":
    "عند انتهاء العقد، يمكنك تصدير بياناتك خلال 30 يوماً، ثم نحذفها.",
  "1. Parties and scope": "1. الأطراف ونطاق التطبيق",
  "This Data Processing Agreement (“DPA”) forms part of the Terms of service between the Academy and Figentra Technologies FZ-LLC (“Figentra”, “we”). Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) under Services Licence No. 47034892, with its registered address at VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.":
    "تُشكّل اتفاقية معالجة البيانات هذه (“الاتفاقية”) جزءاً من شروط الخدمة المبرمة بين الأكاديمية وشركة Figentra Technologies FZ-LLC (“Figentra” أو “نحن”). Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في المنطقة الحرة، مرخّصة من هيئة منطقة رأس الخيمة الاقتصادية (راكز) بموجب رخصة الخدمات رقم 47034892، وعنوانها المسجّل: VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة.",
  "It applies whenever we process personal data on the Academy's behalf in providing the Service (“Customer Personal Data”).":
    "تسري هذه الاتفاقية كلما عالجنا بيانات شخصية نيابةً عن الأكاديمية في سياق تقديم الخدمة (“البيانات الشخصية للعميل”).",
  "“Data Protection Law” means the UAE Federal Decree-Law No. 45 of 2021 on the Protection of Personal Data, the Saudi Personal Data Protection Law and its implementing regulations, and any other data protection law that applies to Customer Personal Data. Terms such as controller, processor, personal data, sensitive personal data and personal data breach have the meanings given in Data Protection Law. Capitalised terms not defined here have the meanings given in the Terms.":
    "يُقصد بـ“قانون حماية البيانات” المرسوم بقانون اتحادي رقم (45) لسنة 2021 بشأن حماية البيانات الشخصية (“قانون حماية البيانات الشخصية الإماراتي”)، ونظام حماية البيانات الشخصية السعودي الصادر بالمرسوم الملكي رقم (م/19) لعام 1443هـ وتعديلاته، ولوائحه التنفيذية، وأي قانون آخر لحماية البيانات يسري على البيانات الشخصية للعميل. وتحمل المصطلحات مثل المتحكّم والمعالِج والبيانات الشخصية والبيانات الشخصية الحساسة وخرق البيانات الشخصية المعاني المحددة لها في قانون حماية البيانات. وتحمل المصطلحات المعرّفة غير المعرّفة في هذه الاتفاقية المعاني المحددة لها في الشروط.",
  "Academies that need a countersigned copy can request one at legal@academorix.com.":
    "يمكن للأكاديميات التي تحتاج إلى نسخة موقّعة من الطرفين طلبها عبر legal@academorix.com.",
  "2. Roles and responsibilities": "2. الأدوار والمسؤوليات",
  "The Academy is the controller of Customer Personal Data, and we are its processor. If the Academy acts as a processor for another controller, we are its sub-processor, and the Academy is responsible for passing on that controller's instructions.":
    "الأكاديمية هي المتحكّم في البيانات الشخصية للعميل، ونحن المعالِج لها. وإذا كانت الأكاديمية تعمل بصفة معالِج لمصلحة متحكّم آخر، فإننا نكون المعالِج الفرعي لها، وتكون الأكاديمية مسؤولة عن نقل تعليمات ذلك المتحكّم إلينا.",
  "The Academy is responsible for having a lawful basis for the processing, for giving privacy notices to athletes, guardians and staff, for obtaining guardians' consent where required, and for making sure its instructions comply with Data Protection Law.":
    "تتحمّل الأكاديمية مسؤولية توافر أساس نظامي للمعالجة، وتقديم إشعارات الخصوصية إلى الرياضيين وأولياء الأمور والموظفين، والحصول على موافقة أولياء الأمور حيثما يلزم ذلك، والتأكد من امتثال تعليماتها لقانون حماية البيانات.",
  "3. Processing on instructions": "3. المعالجة وفقاً للتعليمات",
  "We process Customer Personal Data only on the Academy's documented instructions. Those instructions are the Terms, this DPA, any Order Form, and the Academy's configuration and use of the Service.":
    "لا نعالج البيانات الشخصية للعميل إلا وفقاً لتعليمات الأكاديمية الموثّقة. وتتمثل تلك التعليمات في الشروط، وهذه الاتفاقية، وأي نموذج طلب، وإعدادات الأكاديمية للخدمة واستخدامها لها.",
  "We will tell the Academy if, in our opinion, an instruction breaches Data Protection Law. If the law requires us to process data in another way, we will tell the Academy first, unless the law prohibits that.":
    "سنُبلغ الأكاديمية إذا رأينا أن تعليمةً ما تخالف قانون حماية البيانات. وإذا اقتضى القانون منا معالجة البيانات بطريقة أخرى، فسنُبلغ الأكاديمية بذلك مسبقاً، ما لم يحظر القانون ذلك.",
  "4. Confidentiality of personnel": "4. سرية الأفراد العاملين",
  "Only personnel who need access to provide the Service can access Customer Personal Data. They are bound by confidentiality obligations and trained in handling personal data. Staff access to production is limited to named people, time-bound and reviewed.":
    "لا يجوز الوصول إلى البيانات الشخصية للعميل إلا للأفراد العاملين الذين يحتاجون إلى ذلك لتقديم الخدمة. ويلتزم هؤلاء بموجبات السرية، ويتلقّون التدريب على التعامل مع البيانات الشخصية. ويقتصر وصول الموظفين إلى بيئة الإنتاج على أشخاص محددين بأسمائهم، ولمدة محددة، ويخضع للمراجعة.",
  "5. Security": "5. الأمن",
  "We implement and maintain the technical and organisational measures in Annex B, which are appropriate to the risk. We may update them, provided the overall level of protection does not decrease.":
    "نطبّق التدابير الفنية والتنظيمية الواردة في الملحق (ب) ونحافظ عليها، وهي تدابير تتناسب مع مستوى المخاطر. ويجوز لنا تحديثها، شريطة ألا ينخفض المستوى العام للحماية.",
  "6. Children's data and special-category data": "6. بيانات الأطفال والفئات الخاصة من البيانات",
  "Customer Personal Data includes data about children and may include sensitive personal data. In addition to the rest of this DPA:":
    "تشمل البيانات الشخصية للعميل بيانات تتعلق بالأطفال، وقد تشمل بيانات شخصية حساسة. وبالإضافة إلى سائر أحكام هذه الاتفاقية:",
  "medical data is stored in a separate, isolated database, and access is limited by role and, for coaches, to emergency information around the time of a session;":
    "تُخزَّن البيانات الطبية في قاعدة بيانات منفصلة ومعزولة، ويُقيَّد الوصول إليها بحسب الدور، ويقتصر وصول المدربين على معلومات الطوارئ في الفترة المحيطة بموعد الحصة؛",
  "safeguarding records are restricted to staff the Academy designates;":
    "تقتصر سجلات حماية الأطفال على الموظفين الذين تعيّنهم الأكاديمية؛",
  "medical and safeguarding data are never used for analytics, advertising, AI features or aggregated statistics;":
    "لا تُستخدم البيانات الطبية وبيانات حماية الأطفال مطلقاً لأغراض التحليلات أو الإعلانات أو ميزات الذكاء الاصطناعي أو الإحصاءات المجمّعة؛",
  "children's names, photos and medical information are never sent to analytics tools, and session replay never runs on medical or safeguarding screens;":
    "لا تُرسَل أسماء الأطفال وصورهم ومعلوماتهم الطبية مطلقاً إلى أدوات التحليلات، ولا تعمل إعادة عرض الجلسات مطلقاً على شاشات البيانات الطبية أو حماية الأطفال؛",
  "the Service records guardians' consent for each purpose (photos, video, medical sharing, data sharing and marketing), and its features respect those choices;":
    "تسجّل الخدمة موافقة أولياء الأمور لكل غرض على حدة (الصور، والفيديو، ومشاركة المعلومات الطبية، ومشاركة البيانات، والتسويق)، وتراعي ميزاتها تلك الاختيارات؛",
  "every access to an athlete's record is written to a tamper-evident audit log, which guardians can see for their own child.":
    "يُدوَّن كل وصول إلى سجل الرياضي في سجل تدقيق مقاوم للعبث، ويمكن لأولياء الأمور الاطلاع عليه فيما يخص أبناءهم.",
  "7. Sub-processors": "7. المعالِجون الفرعيون",
  "The Academy authorises us to engage the sub-processors listed in Annex C. We bind each one by a written contract to data protection obligations no less protective than this DPA, and we remain responsible for their performance.":
    "تأذن الأكاديمية لنا بالاستعانة بالمعالِجين الفرعيين المدرجين في الملحق (ج). ونُلزم كلاً منهم بموجب عقد مكتوب بالتزامات لحماية البيانات لا تقل حمايةً عما تنص عليه هذه الاتفاقية، ونظل مسؤولين عن أدائهم.",
  "We will give at least 30 days' notice of a new or replacement sub-processor, by email and in our Trust Center. The Academy may object on reasonable data protection grounds within that period. If we cannot resolve the objection, the Academy may end the affected part of the Service, and we will refund prepaid fees for the period after it ends.":
    "سنرسل إشعاراً قبل 30 يوماً على الأقل من الاستعانة بمعالِج فرعي جديد أو بديل، عبر البريد الإلكتروني وفي مركز الثقة لدينا. ويجوز للأكاديمية الاعتراض خلال تلك المدة لأسباب معقولة تتعلق بحماية البيانات. وإذا تعذّر علينا معالجة الاعتراض، جاز للأكاديمية إنهاء الجزء المتأثر من الخدمة، وسنردّ الرسوم المدفوعة مقدماً عن الفترة التالية لإنهائه.",
  "8. Data location and international transfers": "8. موقع البيانات ونقلها عبر الحدود",
  "Customer Personal Data is hosted in the European Union (Encore Cloud, Ireland region), as disclosed in our Trust Center. We will tell the Academy before moving its data to another hosting region.":
    "تُستضاف البيانات الشخصية للعميل في الاتحاد الأوروبي (Encore Cloud، منطقة أيرلندا)، كما هو مُفصَح عنه في مركز الثقة لدينا. وسنُبلغ الأكاديمية قبل نقل بياناتها إلى منطقة استضافة أخرى.",
  "Where a sub-processor processes Customer Personal Data outside the country where it is hosted, we make sure the transfer is permitted by Data Protection Law: to a country with an adequate level of protection, with appropriate safeguards such as contractual clauses, or under another lawful basis. This includes, where they apply, the Saudi regulations on transferring personal data outside the Kingdom.":
    "حيثما يعالج معالِج فرعي البيانات الشخصية للعميل خارج الدولة التي تُستضاف فيها، نتأكد من أن النقل مسموح به بموجب قانون حماية البيانات: إلى دولة توفّر مستوى كافياً من الحماية، أو مع ضمانات مناسبة مثل البنود التعاقدية، أو استناداً إلى أساس نظامي آخر. ويشمل ذلك، حيثما انطبقت، اللوائح السعودية الخاصة بنقل البيانات الشخصية إلى خارج المملكة.",
  "9. Assisting the Academy": "9. مساعدة الأكاديمية",
  "The Service includes tools to find, export, correct and delete Customer Personal Data, so the Academy can answer data subject requests. If we receive a request directly, we will pass it to the Academy promptly and will not answer it ourselves unless the Academy authorises us.":
    "تتضمن الخدمة أدوات للبحث عن البيانات الشخصية للعميل وتصديرها وتصحيحها وحذفها، لتتمكّن الأكاديمية من الرد على طلبات أصحاب البيانات. وإذا تلقّينا طلباً مباشرةً، فسنحيله إلى الأكاديمية على وجه السرعة، ولن نرد عليه بأنفسنا ما لم تأذن لنا الأكاديمية بذلك.",
  "We will give the Academy reasonable help with data protection impact assessments, consultations with regulators, and records of processing, taking into account the nature of the processing and the information available to us.":
    "سنقدّم للأكاديمية المساعدة المعقولة في تقييمات الأثر على حماية البيانات، والتشاور مع الجهات الرقابية، وسجلات المعالجة، مع مراعاة طبيعة المعالجة والمعلومات المتاحة لنا.",
  "10. Personal data breaches": "10. حالات خرق البيانات الشخصية",
  "We will notify the Academy of a personal data breach affecting Customer Personal Data without undue delay, and in any event within [48 hours — for counsel to confirm] of becoming aware of it.":
    "سنُخطر الأكاديمية بأي خرق للبيانات الشخصية يمس البيانات الشخصية للعميل دون تأخير غير مبرر، وفي جميع الأحوال خلال [48 ساعة — للتأكيد من المستشار القانوني] من علمنا به.",
  "The notice will describe, as far as we know at the time, the nature of the breach, the categories and approximate number of people and records affected, the likely consequences, the measures taken or proposed, and a contact point. We will update it as we learn more.":
    "سيتضمن الإشعار، بقدر ما هو معلوم لنا وقتئذٍ، وصفاً لطبيعة الخرق، وفئات الأشخاص والسجلات المتأثرة وعددها التقريبي، والعواقب المحتملة، والتدابير المتخذة أو المقترحة، وجهة اتصال. وسنحدّثه كلما توافرت لدينا معلومات إضافية.",
  "The Academy decides whether to notify regulators, such as the UAE Data Office or SDAIA, and the people affected. We will help it do so, bearing in mind that the Saudi PDPL's implementing regulations require notice to the regulator within 72 hours. Our notice is not an admission of fault.":
    "تقرر الأكاديمية ما إذا كانت ستُخطر الجهات الرقابية، مثل مكتب الإمارات للبيانات أو الهيئة السعودية للبيانات والذكاء الاصطناعي (سدايا)، والأشخاص المتأثرين. وسنساعدها في ذلك، آخذين في الاعتبار أن اللوائح التنفيذية لنظام حماية البيانات الشخصية السعودي تستوجب إخطار الجهة الرقابية خلال 72 ساعة. ولا يُعدّ إشعارنا إقراراً بالخطأ.",
  "11. Return and deletion": "11. الإعادة والحذف",
  "The Academy can export Customer Personal Data at any time during the subscription and for 30 days after it ends. After that, we delete Customer Personal Data within 90 days, unless the law requires us to keep it. Backups are overwritten on their normal cycle and protected until then.":
    "يمكن للأكاديمية تصدير البيانات الشخصية للعميل في أي وقت خلال مدة الاشتراك ولمدة 30 يوماً بعد انتهائه. وبعد ذلك، نحذف البيانات الشخصية للعميل خلال 90 يوماً، ما لم يُلزمنا القانون بالاحتفاظ بها. ويُكتب فوق النسخ الاحتياطية وفق دورتها المعتادة، وتظل محمية إلى حين ذلك.",
  "On request, we will confirm the deletion in writing.": "بناءً على الطلب، سنؤكد الحذف كتابةً.",
  "12. Information and audits": "12. المعلومات والتدقيق",
  "We will make available the information reasonably needed to show that we comply with this DPA. We will answer the Academy's security questionnaire once a year and share a summary of our independent penetration test when one is available.":
    "سنوفّر المعلومات اللازمة بصورة معقولة لإثبات امتثالنا لهذه الاتفاقية. وسنجيب على استبيان الأمن الخاص بالأكاديمية مرة واحدة سنوياً، ونشارك ملخصاً لاختبار الاختراق المستقل الذي نُجريه متى توافر.",
  "If a regulator requires it, or after a personal data breach, the Academy may audit our compliance, on at least 30 days' notice, during business hours, at its own cost and under confidentiality, in a way that does not put other customers' data at risk.":
    "إذا اشترطت ذلك جهة رقابية، أو في أعقاب خرق للبيانات الشخصية، يجوز للأكاديمية تدقيق امتثالنا، بموجب إشعار مسبق لا تقل مدته عن 30 يوماً، وخلال ساعات العمل، وعلى نفقتها الخاصة، ومع الالتزام بالسرية، وبطريقة لا تُعرّض بيانات العملاء الآخرين للخطر.",
  "13. Requests from authorities": "13. الطلبات الصادرة عن السلطات",
  "If a public authority asks us for Customer Personal Data, we will direct it to the Academy where possible, tell the Academy unless the law prohibits it, and disclose only what we are legally required to disclose.":
    "إذا طلبت منا سلطة عامة البيانات الشخصية للعميل، فسنوجّهها إلى الأكاديمية متى أمكن ذلك، ونُبلغ الأكاديمية ما لم يحظر القانون ذلك، ولن نُفصح إلا عمّا يُلزمنا القانون بالإفصاح عنه.",
  "14. Term, liability and precedence": "14. المدة والمسؤولية والأولوية",
  "This DPA applies for as long as we process Customer Personal Data. Each party's liability under this DPA is subject to the limitations in the Terms [— for counsel to confirm]. If this DPA conflicts with the Terms on anything about personal data, this DPA prevails.":
    "تسري هذه الاتفاقية طوال مدة معالجتنا للبيانات الشخصية للعميل. وتخضع مسؤولية كل طرف بموجب هذه الاتفاقية للحدود المنصوص عليها في الشروط [— للتأكيد من المستشار القانوني]. وفي حال تعارض هذه الاتفاقية مع الشروط في أي مسألة تتعلق بالبيانات الشخصية، تسود أحكام هذه الاتفاقية.",
  "15. Annex A — Details of the processing": "15. الملحق (أ) — تفاصيل المعالجة",
  "Subject matter and nature: hosting and processing Customer Personal Data to provide the Service, including storage, retrieval, display, transmission, analysis within the Service, and deletion.":
    "موضوع المعالجة وطبيعتها: استضافة البيانات الشخصية للعميل ومعالجتها لتقديم الخدمة، بما في ذلك التخزين والاسترجاع والعرض والإرسال والتحليل داخل الخدمة والحذف.",
  "Duration: the subscription, plus the export and deletion periods in section 11. Frequency: continuous.":
    "المدة: مدة الاشتراك، مضافاً إليها فترتا التصدير والحذف المنصوص عليهما في البند 11. التكرار: مستمر.",
  "Purposes: running the Academy's programmes, including scheduling, attendance, athlete development, communications, safety and safeguarding, payments, and reporting.":
    "الأغراض: تشغيل برامج الأكاديمية، بما في ذلك الجدولة، والحضور، وتطوير الرياضيين، والتواصل، والسلامة وحماية الأطفال، والمدفوعات، وإعداد التقارير.",
  "Data subjects:": "أصحاب البيانات:",
  "athletes, including children;": "الرياضيون، بمن فيهم الأطفال؛",
  "guardians and other family members;": "أولياء الأمور وأفراد العائلة الآخرون؛",
  "people authorised to collect athletes;": "الأشخاص المصرّح لهم باستلام الرياضيين؛",
  "the Academy's staff, coaches and volunteers;": "موظفو الأكاديمية ومدربوها ومتطوعوها؛",
  "prospective members and their guardians (leads and trial bookings).":
    "الأعضاء المحتملون وأولياء أمورهم (العملاء المحتملون وحجوزات الحصص التجريبية).",
  "Categories of personal data:": "فئات البيانات الشخصية:",
  "identity and contact details;": "بيانات الهوية وبيانات الاتصال؛",
  "athlete profile, squad, attendance, progress, goals, awards and match data;":
    "الملف الشخصي للرياضي، والفريق، والحضور، والتقدّم، والأهداف، والجوائز، وبيانات المباريات؛",
  "photos and video, where consent is recorded;": "الصور والفيديو، حيثما تكون الموافقة مسجّلة؛",
  "consent records, messages and notifications;": "سجلات الموافقة، والرسائل، والإشعارات؛",
  "fees, payments and ledger records;": "الرسوم، والمدفوعات، وسجلات دفتر الأستاذ؛",
  "staff qualifications and background-check status;": "مؤهلات الموظفين وحالة التحقق من خلفياتهم؛",
  "wearable data, where a guardian connects a device.":
    "بيانات الأجهزة القابلة للارتداء، حيثما يربط ولي الأمر جهازاً.",
  "Sensitive personal data: medical data (allergies, conditions, injuries, clearance and emergency information) and safeguarding records, with the protections in section 6.":
    "البيانات الشخصية الحساسة: البيانات الطبية (الحساسية، والحالات الصحية، والإصابات، والتصريح الطبي، ومعلومات الطوارئ) وسجلات حماية الأطفال، مع أوجه الحماية المنصوص عليها في البند 6.",
  "16. Annex B — Security measures": "16. الملحق (ب) — التدابير الأمنية",
  "We maintain at least these measures:": "نحافظ على التدابير التالية كحد أدنى:",
  "encryption in transit (TLS) and at rest for databases, backups and file storage;":
    "التشفير أثناء النقل (TLS) وأثناء التخزين لقواعد البيانات والنسخ الاحتياطية وتخزين الملفات؛",
  "separation of each academy's data in the application and again in the database, so that a missed filter returns nothing;":
    "فصل بيانات كل أكاديمية في التطبيق ومرة أخرى في قاعدة البيانات، بحيث لا يُعيد أي إغفال لعامل التصفية أي نتائج؛",
  "medical data in its own isolated database;": "البيانات الطبية في قاعدة بيانات مستقلة ومعزولة؛",
  "role-based access inside the Service, and least-privilege, time-bound, reviewed staff access to production;":
    "الوصول القائم على الأدوار داخل الخدمة، ووصول الموظفين إلى بيئة الإنتاج وفق مبدأ الحد الأدنى من الصلاحيات، ولمدة محددة، وخاضعاً للمراجعة؛",
  "multi-factor sign-in, which academies can require for every administrator;":
    "تسجيل الدخول متعدد العوامل، الذي يمكن للأكاديميات فرضه على كل مسؤول؛",
  "a tamper-evident audit log of access to athlete records;":
    "سجل تدقيق مقاوم للعبث لعمليات الوصول إلى سجلات الرياضيين؛",
  "automated backups, with restores rehearsed;":
    "نسخ احتياطية آلية، مع إجراء تدريبات على الاستعادة؛",
  "secrets held in a managed secret store, never in code;":
    "حفظ الأسرار في مخزن أسرار مُدار، وليس في الشيفرة البرمجية مطلقاً؛",
  "consent-gated, masked analytics that never receive children's personal data;":
    "تحليلات مُقنَّعة مشروطة بالموافقة، لا تتلقى البيانات الشخصية للأطفال مطلقاً؛",
  "an incident response process with the breach notice in section 10.":
    "إجراءات للاستجابة للحوادث تتضمن الإشعار بالخرق المنصوص عليه في البند 10.",
  "17. Annex C — Sub-processors": "17. الملحق (ج) — المعالِجون الفرعيون",
  "Sanity and Google Analytics 4 serve our website only and do not receive Customer Personal Data. The sub-processors are:":
    "يقتصر استخدام Sanity و Google Analytics 4 على موقعنا الإلكتروني، ولا يتلقيان البيانات الشخصية للعميل. والمعالِجون الفرعيون هم:",
  "18. Contact": "18. التواصل",
  "Legal and data protection: legal@academorix.com. We have not appointed a data protection officer.":
    "الشؤون القانونية وحماية البيانات: legal@academorix.com. لم نعيّن مسؤولاً لحماية البيانات.",
  // cookies
  "We use a few strictly necessary cookies and similar storage to run the website and the console and to remember your choices.":
    "نستخدم عدداً محدوداً من ملفات تعريف الارتباط الضرورية للغاية ووسائل تخزين مماثلة لتشغيل الموقع الإلكتروني ولوحة التحكم ولتذكّر اختياراتك.",
  "Analytics (Google Analytics 4 and Cloudflare Web Analytics on the website, PostHog on the website and console) and error reports (Sentry, on the website) load only after you say yes.":
    "لا تُحمَّل أدوات التحليلات (Google Analytics 4 و Cloudflare Web Analytics على الموقع الإلكتروني، و PostHog على الموقع الإلكتروني ولوحة التحكم) وتقارير الأخطاء (Sentry، على الموقع الإلكتروني) إلا بعد موافقتك.",
  "The website never records session replay. The console records masked replay only with a separate yes, and never on medical or safeguarding screens.":
    "لا يسجّل الموقع الإلكتروني إعادة عرض الجلسات مطلقاً. أما لوحة التحكم فلا تسجّل إعادة عرض مُقنَّعة إلا بموافقة مستقلة، ولا تسجّلها أبداً على شاشات البيانات الطبية أو حماية الأطفال.",
  "We use no advertising cookies. Change your choice at any time with “Privacy choices” in the footer.":
    "لا نستخدم أي ملفات تعريف ارتباط إعلانية. يمكنك تغيير اختيارك في أي وقت عبر رابط “خيارات الخصوصية” في تذييل الصفحة.",
  "1. What this policy covers": "1. نطاق هذه السياسة",
  "This policy covers academorix.com and the Academorix console, the web app academies sign in to. Academorix is a brand of Figentra Technologies FZ-LLC, a free zone limited liability company licensed by the Ras Al Khaimah Economic Zone Authority (RAKEZ) under Services Licence No. 47034892, with its registered address at VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.":
    "تسري هذه السياسة على academorix.com وعلى لوحة التحكم في Academorix، وهي تطبيق الويب الذي تسجّل الأكاديميات الدخول إليه. Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في المنطقة الحرة، مرخّصة من هيئة منطقة رأس الخيمة الاقتصادية (راكز) بموجب رخصة الخدمات رقم 47034892، وعنوانها المسجّل: VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة.",
  "Cookies are small files a website stores in your browser. Local storage and session storage are similar browser features that keep data on your device; session storage is cleared when you close the tab. This policy calls all of them “cookies”.":
    "ملفات تعريف الارتباط ملفات صغيرة يخزّنها الموقع الإلكتروني في متصفحك. أما التخزين المحلي وتخزين الجلسة فهما ميزتان مماثلتان في المتصفح تحتفظان بالبيانات على جهازك، ويُمسح تخزين الجلسة عند إغلاق علامة التبويب. وتُطلق هذه السياسة على جميع ما سبق تسمية “ملفات تعريف الارتباط”.",
  "2. Categories and your choices": "2. الفئات واختياراتك",
  "We group cookies into three categories, and you choose for each one:":
    "نصنّف ملفات تعريف الارتباط في ثلاث فئات، ولك أن تختار بشأن كل فئة منها:",
  "Necessary: always on. They make the site and console work and remember the choices you make.":
    "ضروري: مفعّلة دائماً. تُمكّن الموقع ولوحة التحكم من العمل وتتذكّر الاختيارات التي تحددها.",
  "Analytics: off until you say yes. Product and website events go to an analytics provider.":
    "التحليلات: معطّلة إلى أن توافق. تُرسَل أحداث المنتج والموقع الإلكتروني إلى مزوّد خدمة تحليلات.",
  "Replay: off until you say yes, and only available when analytics is on. Masked recordings of how the console is used.":
    "إعادة العرض: معطّلة إلى أن توافق، ولا تتاح إلا عند تفعيل التحليلات. وهي تسجيلات مُقنَّعة لكيفية استخدام لوحة التحكم.",
  "Your choice is stored on your device. If we change what we use in a way that needs your consent again, we will ask again.":
    "يُخزَّن اختيارك على جهازك. وإذا غيّرنا ما نستخدمه على نحو يستلزم الحصول على موافقتك مجدداً، فسنطلبها منك مرة أخرى.",
  "3. Necessary cookies": "3. ملفات تعريف الارتباط الضرورية",
  "On the website:": "على الموقع الإلكتروني:",
  "academorix.landing.consent (local storage): remembers your cookie choices, until you change them or clear your browser storage.":
    "academorix.landing.consent (التخزين المحلي): يتذكّر اختياراتك بشأن ملفات تعريف الارتباط، إلى أن تغيّرها أو تمسح بيانات التخزين في متصفحك.",
  "theme (local storage): remembers light or dark mode.":
    "theme (التخزين المحلي): يتذكّر الوضع الفاتح أو الداكن.",
  "amx-currency (cookie): remembers the currency you chose for prices. Expires after one year.":
    "amx-currency (ملف تعريف ارتباط): يتذكّر العملة التي اخترتها لعرض الأسعار. تنتهي صلاحيته بعد سنة واحدة.",
  "In the console:": "في لوحة التحكم:",
  "better-auth.session_token (cookie; “__Secure-” is added to the name on secure connections): keeps you signed in. HttpOnly, so page scripts cannot read it. Lasts up to 30 days and is renewed while you use the console.":
    "better-auth.session_token (ملف تعريف ارتباط؛ ويُضاف “__Secure-” إلى اسمه عند الاتصالات الآمنة): يُبقيك مسجّلاً الدخول. وهو من نوع HttpOnly، فلا يمكن لبرامج الصفحة النصية قراءته. تمتد صلاحيته حتى 30 يوماً، ويُجدَّد أثناء استخدامك لوحة التحكم.",
  "better-auth.two_factor and better-auth.better-auth-passkey (cookies; “__Secure-” is added to the name on secure connections): set during two-factor or passkey sign-in and removed when the step completes, or after at most 10 minutes. HttpOnly.":
    "better-auth.two_factor و better-auth.better-auth-passkey (ملفات تعريف ارتباط؛ تُضاف البادئة “__Secure-” إلى الاسم في الاتصالات الآمنة): تُنشأ أثناء تسجيل الدخول بالمصادقة الثنائية أو بمفتاح المرور، وتُحذف عند اكتمال هذه الخطوة أو بعد 10 دقائق كحد أقصى. من نوع HttpOnly.",
  "better-auth.trust_device (cookie): set only if you choose to trust this device after a two-factor sign-in, so you are not asked for a code on it again. HttpOnly. Expires after 30 days.":
    "better-auth.trust_device (ملف تعريف ارتباط): يُنشأ فقط إذا اخترت الوثوق بهذا الجهاز بعد تسجيل الدخول بالمصادقة الثنائية، حتى لا يُطلب منك رمز عليه مرة أخرى. من نوع HttpOnly. تنتهي صلاحيته بعد 30 يوماً.",
  "academorix.console.consent (local storage): remembers your cookie choices.":
    "academorix.console.consent (التخزين المحلي): يتذكّر اختياراتك بشأن ملفات تعريف الارتباط.",
  "academorix.console.theme, academorix.console.locale and academorix.console.digits (local storage): your theme, language and number style.":
    "academorix.console.theme و academorix.console.locale و academorix.console.digits (التخزين المحلي): المظهر واللغة ونمط الأرقام التي اخترتها.",
  "academorix.console.lastActive and academorix.scope.<workspace> (local storage): the last academy workspace and branch or team you opened.":
    "academorix.console.lastActive و academorix.scope.<workspace> (التخزين المحلي): آخر مساحة عمل للأكاديمية وآخر فرع أو فريق فتحته.",
  "academorix.settings.scope, academorix.athletes.views, academorix.console.structure.map, academorix.console.focus:<page> and academorix.console.filter-rail:<page> (local storage): layout choices and saved views.":
    "academorix.settings.scope و academorix.athletes.views و academorix.console.structure.map و academorix.console.focus:<page> و academorix.console.filter-rail:<page> (التخزين المحلي): اختيارات التخطيط وطرق العرض المحفوظة.",
  "academorix.draft.<form> (local storage): unsaved form drafts, removed when you save or discard them.":
    "academorix.draft.<form> (التخزين المحلي): مسودات النماذج غير المحفوظة، وتُحذف عند حفظها أو تجاهلها.",
  "academorix.console.lastRoute and academorix.console.assistant.thread (session storage): the last settings page and the assistant conversation in the current tab.":
    "academorix.console.lastRoute و academorix.console.assistant.thread (تخزين الجلسة): آخر صفحة إعدادات ومحادثة المساعد في علامة التبويب الحالية.",
  "academorix.console.token (local storage): used only in demonstration environments to keep a sample session.":
    "academorix.console.token (التخزين المحلي): يُستخدم في البيئات التجريبية فقط للاحتفاظ بجلسة نموذجية.",
  "4. Analytics cookies (only with your consent)":
    "4. ملفات تعريف الارتباط الخاصة بالتحليلات (بموافقتك فقط)",
  "None of these are set, and the providers' scripts are not loaded, until you say yes:":
    "لا يُنشأ أي منها، ولا تُحمَّل البرامج النصية الخاصة بالمزوّدين، إلا بعد موافقتك:",
  "Google Analytics 4, on the website only: the _ga and _ga_<container-id> cookies, which Google sets to expire after up to two years. Advertising storage, ad personalisation and Google signals are switched off.":
    "Google Analytics 4، على الموقع الإلكتروني فقط: ملفا تعريف الارتباط _ga و_ga_<container-id>، اللذان تضبط Google صلاحيتهما لتنتهي بعد مدة أقصاها سنتان. وتكون خيارات التخزين الإعلاني وتخصيص الإعلانات وإشارات Google معطّلة.",
  "PostHog, on the website and console: a ph_<project>_posthog cookie and local storage entry, which expires after one year. Automatic capture is off; only a catalogue of named events is sent, with opaque ids and no children's personal data. PostHog hosts this data in the EU.":
    "PostHog، على الموقع الإلكتروني ولوحة التحكم: ملف تعريف الارتباط ph_<project>_posthog وإدخال مقابل في التخزين المحلي، تنتهي صلاحيتهما بعد سنة واحدة. والالتقاط التلقائي معطّل؛ ولا يُرسَل سوى قائمة محددة من الأحداث المسمّاة، بمعرّفات مُبهمة ودون أي بيانات شخصية للأطفال. وتستضيف PostHog هذه البيانات في الاتحاد الأوروبي.",
  "5. Session replay (only with your consent)": "5. إعادة عرض الجلسات (بموافقتك فقط)",
  "The website never records session replay. In the console, if you allow replay, PostHog records how pages are used, with every input and all text masked and images and video blocked. Replay stops before a medical, safeguarding, incident or return-to-play screen is shown.":
    "لا يسجّل الموقع الإلكتروني إعادة عرض الجلسات مطلقاً. أما في لوحة التحكم، فإذا سمحت بإعادة العرض، تسجّل PostHog كيفية استخدام الصفحات، مع إخفاء جميع المدخلات وكل النصوص وحجب الصور ومقاطع الفيديو. ويتوقف التسجيل قبل عرض أي شاشة خاصة بالبيانات الطبية أو حماية الأطفال أو الحوادث أو العودة إلى اللعب.",
  "6. No advertising cookies": "6. لا ملفات تعريف ارتباط إعلانية",
  "We do not use advertising or cross-site tracking cookies, and we do not sell or share data for advertising.":
    "لا نستخدم ملفات تعريف الارتباط الإعلانية أو ملفات تعريف الارتباط الخاصة بالتتبّع عبر المواقع، ولا نبيع البيانات أو نشاركها لأغراض إعلانية.",
  "7. Mobile apps": "7. تطبيقات الهاتف المحمول",
  "The coach, family and athlete apps keep your sign-in in the device's secure storage and remember your preferences on the device. They send analytics only if you consent in the app.":
    "تحتفظ تطبيقات المدرب والعائلة والرياضي ببيانات تسجيل دخولك في وحدة التخزين الآمنة على الجهاز، وتتذكّر تفضيلاتك على الجهاز. ولا ترسل بيانات التحليلات إلا إذا وافقت على ذلك داخل التطبيق.",
  "8. Changing your choices": "8. تغيير اختياراتك",
  "Use “Privacy choices” in the website footer, or the privacy settings in the console, to change your choices at any time. Withdrawing consent stops the analytics and replay cookies from being used from then on.":
    "استخدم رابط “خيارات الخصوصية” في تذييل الموقع الإلكتروني، أو إعدادات الخصوصية في لوحة التحكم، لتغيير اختياراتك في أي وقت. ويترتب على سحب الموافقة التوقف عن استخدام ملفات تعريف الارتباط الخاصة بالتحليلات وإعادة العرض اعتباراً من ذلك الحين.",
  "You can also delete cookies and site data in your browser settings. If you block necessary cookies, parts of the site or console may not work.":
    "يمكنك أيضاً حذف ملفات تعريف الارتباط وبيانات المواقع من إعدادات متصفحك. وإذا حظرت ملفات تعريف الارتباط الضرورية، فقد لا تعمل بعض أجزاء الموقع أو لوحة التحكم.",
  "9. Changes and contact": "9. التعديلات والتواصل",
  "We will update this policy when the cookies we use change, and show the date of the latest version at the top.":
    "سنحدّث هذه السياسة عند تغيّر ملفات تعريف الارتباط التي نستخدمها، وسنعرض تاريخ أحدث إصدار في أعلى الصفحة.",
  "Questions: legal@academorix.com. Figentra Technologies FZ-LLC, VUNE3340, Compass Building – Al Hulaila, Al Hulaila Industrial Zone-FZ, Ras Al Khaimah, United Arab Emirates.":
    "للاستفسارات: legal@academorix.com. Figentra Technologies FZ-LLC، VUNE3340، مبنى كومباس – الحليلة، منطقة الحليلة الصناعية - المنطقة الحرة، رأس الخيمة، الإمارات العربية المتحدة.",
  // delete-account
  "Delete your account": "حذف حسابك",
  "How to delete your Academorix account, in the app or by email, what we delete and what is kept.":
    "كيف تحذف حسابك في Academorix، من التطبيق أو عبر البريد الإلكتروني، وما الذي نحذفه وما الذي يُحتفظ به.",
  "In the app: Me → Settings → Delete account.": "من التطبيق: حسابي ← الإعدادات ← حذف الحساب.",
  "Without the app: write to legal@academorix.com from the email address on your account.":
    "دون التطبيق: راسلنا على legal@academorix.com من عنوان البريد الإلكتروني المسجّل في حسابك.",
  "Sign-in stops at once. We erase your account data 30 days later.":
    "يتوقف تسجيل الدخول فوراً، ونمحو بيانات حسابك بعد 30 يوماً.",
  "Records an academy keeps, such as invoices, attendance and safeguarding records, stay with the academy.":
    "تبقى السجلات التي تحتفظ بها الأكاديمية، مثل الفواتير والحضور وسجلات حماية الأطفال، لدى الأكاديمية.",
  "1. Delete your account in the app": "1. حذف حسابك من التطبيق",
  "Sign in to the Academorix app, then:": "سجّل الدخول إلى تطبيق Academorix، ثم:",
  "open Me, then Settings;": "افتح حسابي، ثم الإعدادات؛",
  "tap Delete account;": "اضغط على حذف الحساب؛",
  "type DELETE to confirm, then tap Delete account.":
    "اكتب DELETE للتأكيد، ثم اضغط على حذف الحساب.",
  "You are signed out on every device straight away and can no longer sign in. Asking again changes nothing.":
    "يُسجَّل خروجك من جميع الأجهزة فوراً، ولا يعود بإمكانك تسجيل الدخول. ولا يغيّر تكرار الطلب شيئاً.",
  "2. Ask us without the app": "2. اطلب منا الحذف دون التطبيق",
  "If you can't use the app, write to legal@academorix.com from the email address on your account and ask us to delete it. We may ask you to confirm your identity. We then delete the account in the same way as the app does.":
    "إذا تعذّر عليك استخدام التطبيق، راسلنا على legal@academorix.com من عنوان البريد الإلكتروني المسجّل في حسابك واطلب حذفه. وقد نطلب منك تأكيد هويتك. ثم نحذف الحساب بالطريقة نفسها التي يحذفه بها التطبيق.",
  "3. What we delete": "3. ما الذي نحذفه",
  "When you ask, we end all your sessions and refuse new sign-ins. 30 days later we erase your account data:":
    "عند طلبك، ننهي جميع جلساتك ونرفض أي تسجيل دخول جديد. وبعد 30 يوماً نمحو بيانات حسابك:",
  "your name is replaced with “Deleted user” and your email address with an address that cannot receive mail;":
    "يُستبدل اسمك بعبارة “Deleted user” (مستخدم محذوف)، ويُستبدل عنوان بريدك الإلكتروني بعنوان لا يستقبل الرسائل؛",
  "your profile photo is removed;": "تُزال صورة ملفك الشخصي؛",
  "your password, social sign-in links, passkeys and two-step verification are deleted.":
    "تُحذف كلمة المرور وروابط تسجيل الدخول عبر الحسابات الأخرى ومفاتيح المرور والتحقق بخطوتين.",
  "4. What is kept, and for how long": "4. ما الذي يُحتفظ به، ولأي مدة",
  "Some records are not part of your account and are kept after it is deleted, linked only to “Deleted user”:":
    "بعض السجلات ليست جزءاً من حسابك، ويُحتفظ بها بعد حذفه مرتبطةً فقط بـ“Deleted user” (مستخدم محذوف):",
  "records an academy keeps about you or your child, such as attendance, payments, messages, and medical and safeguarding records: the academy controls these and they are kept as the academy instructs. Ask the academy about them;":
    "السجلات التي تحتفظ بها الأكاديمية عنك أو عن طفلك، مثل الحضور والمدفوعات والرسائل والسجلات الطبية وسجلات حماية الأطفال: تتحكم فيها الأكاديمية ويُحتفظ بها وفق تعليماتها. استفسر عنها لدى الأكاديمية؛",
  "invoices, billing and tax records: for as long as tax and accounting laws require, currently up to seven years in the UAE;":
    "الفواتير وسجلات الفوترة والضرائب: طوال المدة التي تفرضها قوانين الضرائب والمحاسبة، وهي حالياً تصل إلى سبع سنوات في الإمارات؛",
  "consent records: for as long as we need to show the consent was given.":
    "سجلات الموافقة: طوال المدة التي نحتاج فيها إلى إثبات أن الموافقة قد أُعطيت.",
  "Backups are overwritten on their normal cycle and are protected until then. Our privacy policy explains these periods in full.":
    "يُكتب فوق النسخ الاحتياطية وفق دورتها المعتادة، وتبقى محمية حتى ذلك الحين. وتشرح سياسة الخصوصية هذه المدد بالتفصيل.",
  "5. Children's accounts": "5. حسابات الأطفال",
  "An account an academy manages for a child is deleted by the child's guardian or by the academy. Ask the academy first. If you write to us instead, we will pass your request to the academy and help it respond.":
    "يحذف الحسابَ الذي تديره الأكاديمية لطفلٍ وليُّ أمر الطفل أو الأكاديمية. تواصل مع الأكاديمية أولاً. وإذا راسلتنا بدلاً من ذلك، فسننقل طلبك إلى الأكاديمية ونساعدها على الرد عليه.",
  "6. Contact": "6. التواصل",
  "Cloudflare Web Analytics, on the website only: a page-view measurement script that sets no cookies and stores nothing on your device.":
    "Cloudflare Web Analytics، على الموقع الإلكتروني فقط: نص برمجي لقياس مشاهدات الصفحات لا يضع ملفات تعريف ارتباط ولا يخزّن شيئاً على جهازك.",
  "Sentry, on the website: error reports with no personal data (no user, IP address, cookies or session replay), hosted in the EU. It sets no cookies.":
    "Sentry، على الموقع الإلكتروني: تقارير أخطاء دون أي بيانات شخصية (لا مستخدم ولا عنوان IP ولا ملفات تعريف ارتباط ولا إعادة عرض للجلسات)، مستضافة في الاتحاد الأوروبي. ولا يضع ملفات تعريف ارتباط.",
  "Sentry — error monitoring for our website and apps, with no personal data; on the website only with consent. Hosted in the EU.":
    "Sentry — مراقبة الأخطاء لموقعنا الإلكتروني وتطبيقاتنا، دون أي بيانات شخصية؛ وعلى الموقع الإلكتروني بموافقة فقط. مستضاف في الاتحاد الأوروبي.",
  "Cloudflare Web Analytics — website page statistics on academorix.com, only with consent, without cookies.":
    "Cloudflare Web Analytics — إحصاءات صفحات الموقع الإلكتروني على academorix.com، بموافقة فقط، ودون ملفات تعريف ارتباط.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {};
