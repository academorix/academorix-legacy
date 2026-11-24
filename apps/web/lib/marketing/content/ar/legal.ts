/**
 * Arabic (legal).
 *
 * Terms, privacy and DPA v1.0 (effective 1 December 2026; owner-approved in English and Arabic on
 * 23 November 2026, ACA-2108): their Arabic comes from `docs/legal/v1.0/*.ar.md`, generated into
 * `./legal-v1.generated.ts` by `tools/scripts/legal-v1.mjs` and spread in first. It is final
 * (`translationFinal: ["ar"]` on the English documents): no notice, indexed. Never edit those
 * strings here; an entry below with the same English text must say the same (the web tests check).
 *
 * The entries below: the cookie policy and the delete-account page, drafts of 2026-09-29 for
 * counsel review; the English version prevails and their Arabic pages show the "Pending legal
 * review" notice (`arabicDoc` keeps them `translationPending`). The seed
 * (`pnpm --filter @academorix/studio seed`) checks every English string has one. See `./index.ts`
 * for the voice and the rules.
 */
import { LEGAL_V1_STRINGS } from "./legal-v1.generated";

export const STRINGS: Record<string, string> = {
  ...LEGAL_V1_STRINGS,
  // shared by the cookie policy and the delete-account page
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
  "security logs: up to 12 months. Audit-log entries: for the retention period set for each kind of record;":
    "سجلات الأمان: مدة أقصاها 12 شهراً. أما قيود سجل التدقيق: فطوال فترة الاحتفاظ المحددة لكل نوع من السجلات؛",
  // cookies
  "We use a few strictly necessary cookies and similar storage to run the website and the console and to remember your choices.":
    "نستخدم عدداً محدوداً من ملفات تعريف الارتباط الضرورية للغاية ووسائل تخزين مماثلة لتشغيل الموقع الإلكتروني ولوحة التحكم ولتذكّر اختياراتك.",
  "Analytics (Google Analytics 4 on the website, PostHog on the website and console) load only after you say yes.":
    "لا تُحمَّل أدوات التحليلات (Google Analytics 4 على الموقع الإلكتروني، وPostHog على الموقع الإلكتروني ولوحة التحكم) إلا بعد موافقتك.",
  "The website never records session replay. The console records masked replay only with a separate yes, and never on medical or safeguarding screens.":
    "لا يسجّل الموقع الإلكتروني إعادة عرض الجلسات مطلقاً. أما لوحة التحكم فلا تسجّل إعادة عرض مُقنَّعة إلا بموافقة مستقلة، ولا تسجّلها أبداً على شاشات البيانات الطبية أو حماية الأطفال.",
  "We use no advertising cookies. Change your choice at any time with “Privacy choices” in the footer.":
    "لا نستخدم أي ملفات تعريف ارتباط إعلانية. يمكنك تغيير اختيارك في أي وقت عبر رابط “خيارات الخصوصية” في تذييل الصفحة.",
  "1. What this policy covers": "1. نطاق هذه السياسة",
  "This policy covers academorix.com and the Academorix console, the web app academies sign in to. Academorix is a brand of Figentra Technologies FZ-LLC, a limited liability company in the United Arab Emirates.":
    "تسري هذه السياسة على academorix.com وعلى لوحة التحكم في Academorix، وهي تطبيق الويب الذي تسجّل الأكاديميات الدخول إليه. Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في الإمارات العربية المتحدة.",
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
    "academorix.console.theme وacademorix.console.locale وacademorix.console.digits (التخزين المحلي): المظهر واللغة ونمط الأرقام التي اخترتها.",
  "academorix.console.lastActive and academorix.scope.<workspace> (local storage): the last academy workspace and branch or team you opened.":
    "academorix.console.lastActive وacademorix.scope.<workspace> (التخزين المحلي): آخر مساحة عمل للأكاديمية وآخر فرع أو فريق فتحته.",
  "academorix.settings.scope, academorix.athletes.views, academorix.console.structure.map, academorix.console.focus:<page> and academorix.console.filter-rail:<page> (local storage): layout choices and saved views.":
    "academorix.settings.scope وacademorix.athletes.views وacademorix.console.structure.map وacademorix.console.focus:<page> وacademorix.console.filter-rail:<page> (التخزين المحلي): اختيارات التخطيط وطرق العرض المحفوظة.",
  "academorix.draft.<form> (local storage): unsaved form drafts, removed when you save or discard them.":
    "academorix.draft.<form> (التخزين المحلي): مسودات النماذج غير المحفوظة، وتُحذف عند حفظها أو تجاهلها.",
  "academorix.console.lastRoute and academorix.console.assistant.thread (session storage): the last settings page and the assistant conversation in the current tab.":
    "academorix.console.lastRoute وacademorix.console.assistant.thread (تخزين الجلسة): آخر صفحة إعدادات ومحادثة المساعد في علامة التبويب الحالية.",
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
  "Questions: legal@academorix.com. Figentra Technologies FZ-LLC, United Arab Emirates.":
    "للاستفسارات: legal@academorix.com. Figentra Technologies FZ-LLC، الإمارات العربية المتحدة.",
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
    "إذا تعذر عليك استخدام التطبيق، راسلنا على legal@academorix.com من عنوان البريد الإلكتروني المسجّل في حسابك واطلب حذفه. وقد نطلب منك تأكيد هويتك. ثم نحذف الحساب بالطريقة نفسها التي يحذفه بها التطبيق.",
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
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {};
