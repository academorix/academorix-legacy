# Google Ads — search (RSA) and YouTube / Demand Gen

Every ad sends people to the 15-day free trial: final URL `https://academorix.com/pricing`. Character counts are
computed by script (one character = 1; Google double-counts only CJK). Counts include spaces and punctuation.
Arabic ads are Gulf (`dialect: gulf`). Brand kit note: the kit's default ad CTA is "Book a demo"; this campaign uses
the trial instead, as the campaign brief requires. Pin headline 1 or 2 to position 1 only if Google's ad strength allows.

## English

Final URL: `https://academorix.com/pricing` · Display path: `academorix.com/free-trial/academies`

### Headlines (15, ≤ 30 characters)

| Text | Chars |
| --- | --- |
| Academy Management Software | 27/30 |
| One System for Your Academy | 27/30 |
| 15-Day Free Trial, No Card | 26/30 |
| Built for GCC Sports Academies | 30/30 |
| Registers in Two Taps | 21/30 |
| Fees Without the Chasing | 24/30 |
| Arabic and English Apps | 23/30 |
| Coach, Family & Athlete Apps | 28/30 |
| Safe Pickup With Code or QR | 27/30 |
| Owner Overview on One Screen | 28/30 |
| Plans From AED 249/Month | 24/30 |
| We Import Your Spreadsheet | 26/30 |
| Nothing Deleted After Trial | 27/30 |
| Built in the UAE | 16/30 |
| Founding Offer: Pro AED 249 | 27/30 |

### Descriptions (4, ≤ 90 characters)

| Text | Chars |
| --- | --- |
| One console for the office, plus apps for coaches, families and athletes. Try it free. | 86/90 |
| Invoices, reminders, memberships and instalments in one ledger. In Arabic and English. | 86/90 |
| Safe pickup, staff credential checks and a log of who viewed a child's record. | 78/90 |
| Every Pro feature for 15 days, no card. Read-only after, nothing deleted. Start today. | 86/90 |

### Sitelinks (text ≤ 25, each description line ≤ 35)

| Sitelink | Chars | Description 1 | Chars | Description 2 | Chars |
| --- | --- | --- | --- | --- | --- |
| Start Your Free Trial | 21/25 | 15 days of every Pro feature | 28/35 | No card needed | 14/35 |
| Pricing in AED | 14/25 | Starter, Pro and Business plans | 31/35 | Yearly: pay 10 months for 12 | 28/35 |
| Built for Every Sport | 21/25 | Football, swimming, tennis | 26/35 | Martial arts and basketball | 27/35 |
| Coach App | 9/25 | Today's sessions at a glance | 28/35 | The register in two taps | 24/35 |
| Family App | 10/25 | Next session, RSVP and pickup | 29/35 | One payer, many guardians | 25/35 |
| Children's Data | 15/25 | Safe pickup by code or QR | 25/35 | A log of who viewed a record | 28/35 |
| Founding Academy Offer | 22/25 | First 10 academies only | 23/35 | Pro at AED 249/month, 12 months | 31/35 |

Sitelink final URLs (each a different page; anchors checked on the live site, EN and AR, 2026-10-16):

| Sitelink | Final URL (EN) | Final URL (AR) |
| --- | --- | --- |
| Start Your Free Trial | `https://console.academorix.com/sign-up?plan=pro` | `https://console.academorix.com/sign-up?plan=pro&lang=ar` |
| Pricing in AED | `https://academorix.com/pricing` | `https://academorix.com/ar/pricing` |
| Built for Every Sport | `https://academorix.com/sports` | `https://academorix.com/ar/sports` |
| Coach App | `https://academorix.com/solutions/coaches` | `https://academorix.com/ar/solutions/coaches` |
| Family App | `https://academorix.com/solutions/families` | `https://academorix.com/ar/solutions/families` |
| Children's Data | `https://academorix.com/safety#pickup` | `https://academorix.com/ar/safety#pickup` |
| Founding Academy Offer | `https://academorix.com/pricing#founding` | `https://academorix.com/ar/pricing#founding` |

- The trial sitelink goes straight to sign-up: the console reads the UTM tags and `plan` itself
  (`apps/console/src/routes/sign-up.tsx`), so attribution survives the skipped landing page. `?lang=ar` opens the
  console in Arabic: it saves the choice (`academorix.console.locale`) before first paint and drops the parameter
  (`apps/console/index.html`). Without it the console follows the browser's language.
- The founding sitelink and lines below need the web deploy that carries `/pricing#founding` (branch
  `mkt/founding-linkedin`). Check the anchor on the live site, EN and AR, before enabling them.
- Not `/families`: it redirects without the `/ar` prefix, so an Arabic visitor lands on the English page.

### Callouts (≤ 25)

| Text | Chars |
| --- | --- |
| No Card Needed | 14/25 |
| 15-Day Free Trial | 17/25 |
| Arabic and English | 18/25 |
| Built in the UAE | 16/25 |
| Data Hosted in the EU | 21/25 |
| Nothing Ever Deleted | 20/25 |
| Prices in AED | 13/25 |
| Import Done With You | 20/25 |

### Keywords

Phrase match:

- "academy management software"
- "sports academy software"
- "sports academy management system"
- "academy attendance app"
- "coach attendance app"
- "academy fee management"
- "academy billing software"
- "football academy software"
- "swimming academy software"
- "tennis academy software"
- "sports club management software"
- "youth sports management software"
- "academy management software UAE"
- "sports academy software Dubai"
- "sports academy software Saudi Arabia"
- "academy management system Bahrain"

Exact match:

- [academy management software]
- [sports academy software]
- [sports academy app]

Negative keywords (campaign level, broad):

- school admission
- university
- jobs
- careers
- vacancy
- salary
- free download
- download pdf
- apk
- crack
- course
- courses
- training course
- certification
- academy near me
- join academy
- football trials
- scholarship
- login

### YouTube / Demand Gen

Headlines (≤ 40):

| Text | Chars |
| --- | --- |
| One system for the whole academy | 32/40 |
| 15 days of every Pro feature, no card | 37/40 |
| Run the session, not the admin | 30/40 |
| Fees without the chasing | 24/40 |
| Built in the UAE for GCC academies | 34/40 |

Long headlines (≤ 90):

| Text | Chars |
| --- | --- |
| One console for the office, plus apps for coaches, families and athletes. Try it free. | 86/90 |
| Registers in two taps, invoices that remind families, safe pickup. 15 days free, no card. | 89/90 |
| Founding Academy offer: the first 10 academies get Pro at AED 249/month for 12 months. | 86/90 |

Descriptions (≤ 90):

| Text | Chars |
| --- | --- |
| Every Pro feature free for 15 days. No card. Read-only after, nothing deleted. | 78/90 |
| Arabic and English for every family. Built in the UAE for GCC sports academies. | 79/90 |

Video: `launch-film.json` (16:9 for in-stream, 9:16 for Shorts) or any `features/fNN` reel. CTA button: "Start free trial" / «ابدأ التجربة».

## العربية (خليجي)

Final URL: `https://academorix.com/ar/pricing` · Display path: `academorix.com/تجربة-مجانية/أكاديميات`

### Headlines (15, ≤ 30 characters)

| Text | Chars |
| --- | --- |
| برنامج لإدارة أكاديميتك | 23/30 |
| أكاديميتك كلها في نظام واحد | 27/30 |
| جرّبه 15 يوم مجاناً | 19/30 |
| بدون بطاقة، وبدون التزام | 24/30 |
| الحضور بضغطتين | 14/30 |
| لا تلاحق أحد على الرسوم | 23/30 |
| تطبيق للمدرب وتطبيق للعائلة | 27/30 |
| كل ولي أمر يقرأ بلغته | 21/30 |
| استلام آمن برمز أو QR | 21/30 |
| مبني في الإمارات للخليج | 23/30 |
| الخطط من 249 درهم شهرياً | 24/30 |
| ننقل بياناتك معك | 16/30 |
| ما ينحذف شي بعد التجربة | 23/30 |
| لأكاديميات الخليج الرياضية | 26/30 |
| عرض المؤسسين: Pro بـ 249 | 24/30 |

### Descriptions (4, ≤ 90 characters)

| Text | Chars |
| --- | --- |
| لوحة تحكم للإدارة، وتطبيقات للمدرب والعائلة واللاعب. جرّبه 15 يوم مجاناً. | 73/90 |
| الفواتير والتذكيرات والاشتراكات والأقساط في مكان واحد. بالعربي والإنجليزي. | 74/90 |
| استلام آمن، وفحص رخص المدربين، وسجل بكل من فتح ملف الطفل. | 57/90 |
| كل مزايا Pro لمدة 15 يوم، بدون بطاقة. بعدها للقراءة بس، وما ينحذف شي. | 69/90 |

### Sitelinks (text ≤ 25, each description line ≤ 35)

| Sitelink | Chars | Description 1 | Chars | Description 2 | Chars |
| --- | --- | --- | --- | --- | --- |
| ابدأ تجربتك المجانية | 20/25 | 15 يوم بكل مزايا Pro | 20/35 | بدون بطاقة | 10/35 |
| الأسعار بالدرهم | 15/25 | خطط Starter وPro وBusiness | 26/35 | السنوي: 10 شهور عن 12 | 21/35 |
| لكل الرياضات | 12/25 | كورة وسباحة وتنس | 16/35 | فنون قتالية وكرة سلة | 20/35 |
| تطبيق المدرب | 12/25 | حصص اليوم قدامك | 15/35 | الحضور بضغطتين | 14/35 |
| تطبيق العائلة | 13/25 | الحصة الجاية ومين بيستلم | 24/35 | واحد يدفع، والكل يتابع | 22/35 |
| بيانات الأطفال | 14/25 | استلام آمن برمز أو QR | 21/35 | سجل بكل من فتح الملف | 20/35 |
| عرض الأكاديميات المؤسسة | 23/25 | لأول 10 أكاديميات بس | 20/35 | Pro بـ 249 درهم لمدة 12 شهر | 27/35 |

Final URLs: the AR column of the English sitelink table, in the same order (the trial sitelink carries `&lang=ar`).

### Callouts (≤ 25)

| Text | Chars |
| --- | --- |
| بدون بطاقة | 10/25 |
| 15 يوم مجاناً | 13/25 |
| عربي وإنجليزي | 13/25 |
| مبني في الإمارات | 16/25 |
| بياناتك في أوروبا | 17/25 |
| ما ينحذف شي | 11/25 |
| الأسعار بالدرهم | 15/25 |
| ننقل بياناتك معك | 16/25 |

### Keywords

Phrase match:

- "برنامج إدارة أكاديمية"
- "برنامج إدارة أكاديمية رياضية"
- "نظام إدارة أكاديمية رياضية"
- "تطبيق أكاديمية رياضية"
- "برنامج حضور وغياب للمدربين"
- "برنامج رسوم الأكاديمية"
- "نظام اشتراكات أكاديمية"
- "برنامج أكاديمية كرة قدم"
- "برنامج أكاديمية سباحة"
- "برنامج إدارة نادي رياضي"
- "برنامج إدارة أكاديمية الرياض"
- "برنامج إدارة أكاديمية دبي"
- "نظام إدارة أكاديمية البحرين"

Exact match:

- [برنامج إدارة أكاديمية]
- [نظام إدارة أكاديمية رياضية]

Negative keywords (campaign level, broad):

- قبول مدارس
- تسجيل مدرسة
- جامعة
- وظائف
- وظيفة
- رواتب
- تحميل مجاني
- تحميل برنامج
- pdf
- مهكر
- دورة
- دورات
- كورس
- شهادة
- أكاديمية قريبة مني
- التسجيل في أكاديمية
- اختبارات قبول
- منحة

### YouTube / Demand Gen

Headlines (≤ 40):

| Text | Chars |
| --- | --- |
| أكاديميتك كلها في نظام واحد | 27/40 |
| 15 يوم بكل مزايا Pro، بدون بطاقة | 32/40 |
| خلّك مع اللاعبين، مو مع الأوراق | 31/40 |
| لا تلاحق أحد على الرسوم | 23/40 |
| مبني في الإمارات لأكاديميات الخليج | 34/40 |

Long headlines (≤ 90):

| Text | Chars |
| --- | --- |
| لوحة تحكم للإدارة، وتطبيقات للمدرب والعائلة واللاعب. جرّبه 15 يوم مجاناً. | 73/90 |
| الحضور بضغطتين، وفواتير تذكّر الأهل بنفسها، واستلام آمن. 15 يوم مجاناً، بدون بطاقة. | 83/90 |
| عرض المؤسسين: أول 10 أكاديميات ياخذون Pro بـ 249 درهم شهرياً لمدة 12 شهر. | 73/90 |

Descriptions (≤ 90):

| Text | Chars |
| --- | --- |
| كل مزايا Pro مجاناً 15 يوم. بدون بطاقة. بعدها للقراءة بس، وما ينحذف شي. | 71/90 |
| العربي والإنجليزي لكل عائلة. مبني في الإمارات لأكاديميات الخليج الرياضية. | 73/90 |

Video: `launch-film.json` (16:9 for in-stream, 9:16 for Shorts) or any `features/fNN` reel. CTA button: "Start free trial" / «ابدأ التجربة».

## Notes

- Keywords such as "sports club management software" are search terms people type; our ad copy still says academy, never club.
- Do not run ads on online card payments, academy branding, the AI assistant, SMS/WhatsApp messaging or Russian: none is live at launch.
- Prices exclude VAT; say so on the landing page, not in a headline. `/pricing#founding` states the founding
  offer's terms (first 10 academies, excluding VAT, then the normal Pro price).
