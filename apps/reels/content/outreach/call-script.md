# Call script — 60 seconds, then listen

For owners who **engaged** (replied yes, asked a question, or started a trial): never a cold call to a number
taken from a directory or a group. Calls go out in launch week (2–6 Nov), 9:00–18:00 Gulf time, from a number
registered to the company. Say who you are and why you're calling in the first sentence. The printable list is
`node tools/outreach/src/cli.ts calls`. Arabic is Gulf (`dialect: gulf`), a draft until the native review signs it
off. Every claim here is in `MARKETING.md` and the brand skill; don't improvise new ones.

## English

**Open (10 s).** "Hi [First name], it's [Founder name] from Academorix. You replied to my message about the
academy software. Is now a bad time for 60 seconds?"
(If yes: "When's better?" Note it, hang up.)

**Why (20 s).** "Most academies we talk to run on a spreadsheet, a WhatsApp group and paper registers. Academorix
puts that in one place: a console for you and the front desk, and apps for coaches and families. Coaches take the
register in two taps, families see sessions and invoices, and you see today's sessions, attendance and overdue fees
on one screen."

**Offer (15 s).** "You can try every Pro feature free for 15 days, no card. If you don't continue, the account goes
read-only and nothing is deleted. And we'll import your spreadsheet with you in a 60-minute working session."

**Ask (15 s).** "Would it help to book that session this week, or shall I send you the link to start on your own?"

### Objections

- **Price.** "Plans start at AED 249 a month for Starter, Pro is 449, Business 799, excluding VAT. Pay yearly and
  you pay 10 months for 12. The trial is free and needs no card, so you can see if it saves more than it costs
  before you pay anything."
- **"We use Excel and WhatsApp."** "That's what most academies use, and it works until it doesn't: three versions
  of the roster, fees chased by hand. Bring the spreadsheet you have. We import it with you, and you keep WhatsApp
  for chat."
- **Data safety.** "Your data is hosted in the EU, in Ireland. Each academy is isolated at the database level, there's
  a log of who viewed a child's record, and pickup uses named people and a one-time code or QR."
  (Don't claim a certification, a pen test or a completed privacy assessment: those are planned, not done.)
- **Arabic.** "The website, family emails and notifications are in Arabic and English, and the apps switch language
  and direction. In the staff console, the menus and settings are in Arabic today, and the other pages are coming
  screen by screen."
- **Card payments?** "Online card payments in the app aren't switched on yet. Until they are, families pay by
  cash, transfer or terminal at your desk and you mark the invoice paid in seconds."
- **"Not interested" / "Don't call me."** "Understood, thank you. I'll take you off our list today." Then mark
  **X** on the sheet and add the number and email to `optouts.txt` the same day.

## العربية (`dialect: gulf`)

**البداية (10 ثواني).** «هلا [First name]، معك [Founder name] من Academorix. رديت على رسالتي عن نظام الأكاديميات.
يناسبك دقيقة الحين؟»
(إذا لا: «متى يناسبك؟» سجّل الوقت وسكّر.)

**ليش (20 ثانية).** «أغلب الأكاديميات اللي نكلمها ماشية على ملف إكسل وقروب واتساب وأوراق حضور. Academorix يجمعها في
مكان واحد: لوحة تحكم لك وللاستقبال، وتطبيقات للمدربين والأهالي. المدرب يسجل الحضور بلمستين، والأهل يشوفون الحصص
والفواتير، وأنت تشوف حصص اليوم والحضور والرسوم المتأخرة في شاشة وحدة.»

**العرض (15 ثانية).** «تقدر تجرب كل مزايا Pro مجاناً 15 يوم، بدون بطاقة. وإذا ما كملت، الحساب يصير للقراءة بس وما
ينحذف شي. ونقدر ننقل ملف الإكسل حقك معك في جلسة عمل مدتها ساعة.»

**الطلب (15 ثانية).** «تبي نحجز الجلسة هالأسبوع، ولا أرسل لك الرابط وتبدأ بنفسك؟»

### الاعتراضات

- **السعر.** «الخطط تبدأ من 249 درهم شهرياً لـ Starter، وPro بـ 449، وBusiness بـ 799، من غير الضريبة. وإذا دفعت
  سنوي، تدفع 10 شهور عن 12. والتجربة مجانية وبدون بطاقة، فتشوف إذا يوفر عليك أكثر من تكلفته قبل لا تدفع شي.»
- **«نستخدم إكسل وواتساب».** «وهذا اللي تستخدمه أغلب الأكاديميات، ويمشي لين ما يمشي: ثلاث نسخ من القائمة، ورسوم
  تلاحقها بنفسك. جيب ملفك مثل ما هو، وننقله معك، وخلّ الواتساب للسوالف.»
- **أمان البيانات.** «بياناتك محفوظة في الاتحاد الأوروبي، في أيرلندا. وكل أكاديمية معزولة على مستوى قاعدة البيانات،
  وفيه سجل يوضح مين شاف ملف أي طفل، والاستلام يكون بأشخاص محددين وكود لمرة وحدة أو QR.»
  (لا تقول إن عندنا شهادة أو اختبار اختراق أو تقييم خصوصية مكتمل: هذي مخططة، مو منجزة.)
- **العربي.** «الموقع وإيميلات الأهالي والتنبيهات بالعربي والإنجليزي، والتطبيقات تتحول للعربي واتجاهه. وفي لوحة تحكم
  الإدارة، القوائم والإعدادات بالعربي اليوم، وباقي الصفحات جاية شاشة شاشة.»
- **الدفع بالبطاقة؟** «الدفع بالبطاقة داخل التطبيق مو مفعّل للحين. ولين يتفعّل، الأهالي يدفعون كاش أو تحويل أو
  بالشبكة عندك، وأنت تسجل الفاتورة مدفوعة في ثواني.»
- **«ما يهمني» / «لا تتصل».** «أبشر، شكراً لك. بشيل رقمك من القائمة اليوم.» وبعدها حط **X** في الورقة، وأضف الرقم
  والإيميل في `optouts.txt` بنفس اليوم.
