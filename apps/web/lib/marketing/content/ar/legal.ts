/**
 * Arabic (legal).
 *
 * Terms, privacy and DPA v1.0 (effective 1 December 2026; owner-approved in English and Arabic on
 * 23 November 2026, ACA-2108): their Arabic comes from `docs/legal/v1.0.1/*.ar.md`, generated into
 * `./legal-v1.generated.ts` by `tools/scripts/legal-v1.mjs` and spread in first. It is final
 * (`translationFinal: ["ar"]` on the English documents): no notice, indexed. Never edit those
 * strings here; an entry below with the same English text must say the same (the web tests check).
 *
 * The entries below: the cookie policy, the delete-account page and the child safety standards,
 * approved by the owner on 2026-11-27 (ACA-2326); their Arabic is final (`translationFinal` lists
 * Arabic): no notice, indexed. The seed
 * (`pnpm --filter @academorix/studio seed`) checks every English string has one. See `./index.ts`
 * for the voice and the rules.
 */
import { LEGAL_V1_STRINGS } from "./legal-v1.generated";

export const STRINGS: Record<string, string> = {
  ...LEGAL_V1_STRINGS,
  // shared by the cookie policy and the delete-account page
  Contents: "المحتويات",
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
  "In the app: Me → Settings → Delete account.": "من التطبيق: حسابي ← الإعدادات ← حذف الحساب.",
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
  "your name is replaced with “Deleted user” and your email address with an address that cannot receive mail;":
    "يُستبدل اسمك بعبارة “Deleted user” (مستخدم محذوف)، ويُستبدل عنوان بريدك الإلكتروني بعنوان لا يستقبل الرسائل؛",
  "your profile photo is removed;": "تُزال صورة ملفك الشخصي؛",
  "your password, social sign-in links, passkeys and two-step verification are deleted.":
    "تُحذف كلمة المرور وروابط تسجيل الدخول عبر الحسابات الأخرى ومفاتيح المرور والتحقق بخطوتين.",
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
  "An account an academy manages for a child is deleted by the child's guardian or by the academy. Ask the academy first. If you write to us instead, we will pass your request to the academy and help it respond.":
    "يحذف الحسابَ الذي تديره الأكاديمية لطفلٍ وليُّ أمر الطفل أو الأكاديمية. تواصل مع الأكاديمية أولاً. وإذا راسلتنا بدلاً من ذلك، فسننقل طلبك إلى الأكاديمية ونساعدها على الرد عليه.",
  // delete-account (ACA-2557, Legal v2.2 T10: the web request form and "within 30 days")
  "How to delete your Academorix account, in the app, on this page or by email, what we delete and what is kept.":
    "كيف تحذف حسابك في Academorix، من التطبيق أو من هذه الصفحة أو عبر البريد الإلكتروني، وما الذي نحذفه وما الذي يُحتفظ به.",
  "On the web: enter your email address on this page and confirm with the link we send you.":
    "عبر الموقع: أدخل عنوان بريدك الإلكتروني في هذه الصفحة، ثم أكّد الحذف بالرابط الذي نرسله إليك.",
  "By email: write to legal@academorix.com from the email address on your account.":
    "عبر البريد الإلكتروني: راسلنا على legal@academorix.com من عنوان البريد الإلكتروني المسجّل في حسابك.",
  "Sign-in stops at once. We erase your account data within 30 days.":
    "يتوقف تسجيل الدخول فوراً، ونمحو بيانات حسابك خلال 30 يوماً.",
  "On the web": "عبر الموقع",
  "Delete your account without the app": "احذف حسابك دون التطبيق",
  "Enter the email address of your Academorix account. We email a link to that address; open it and confirm to delete the account.":
    "أدخل عنوان البريد الإلكتروني لحسابك في Academorix. نرسل رابطاً إلى هذا العنوان؛ افتحه وأكّد الحذف لحذف الحساب.",
  "Email address": "البريد الإلكتروني",
  "name@example.com": "name@example.com",
  "Email me the link": "أرسل لي الرابط",
  "The link works for 60 minutes and only once. Nothing is deleted until you confirm.":
    "يعمل الرابط مدة 60 دقيقة ولمرة واحدة فقط. لا يُحذف شيء حتى تؤكّد.",
  "Check your email": "تحقّق من بريدك الإلكتروني",
  "If an Academorix account uses {email}, we have sent it a link to confirm the deletion. It works for 60 minutes. If nothing arrives, check your spam folder or write to legal@academorix.com.":
    "إذا كان حساب في Academorix يستخدم {email}، فقد أرسلنا إليه رابطاً لتأكيد الحذف. يعمل الرابط مدة 60 دقيقة. وإن لم يصلك شيء، فتحقّق من مجلد الرسائل غير المرغوب فيها أو راسلنا على legal@academorix.com.",
  "Use another address": "استخدم عنواناً آخر",
  "Enter a valid email address": "أدخل عنوان بريد إلكتروني صالحاً",
  "Too many requests. Try again in {seconds} seconds.":
    "طلبات كثيرة جداً. حاول مرة أخرى بعد {seconds} ثانية.",
  "We couldn't send the link. Check your connection and try again.":
    "تعذّر إرسال الرابط. تحقّق من اتصالك بالإنترنت وحاول مرة أخرى.",
  "In the Academorix console, open Sign-in and security from your account and choose Delete account in the same way.":
    "وفي لوحة التحكم في Academorix، افتح تسجيل الدخول والأمان من حسابك واختر حذف الحساب بالطريقة نفسها.",
  "2. Delete your account on the web": "2. حذف حسابك عبر الموقع",
  "Enter the email address of your account in the form on this page. If an Academorix account uses that address, we email it a link that works for 60 minutes and only once. We say the same whether or not an account uses the address.":
    "أدخل عنوان البريد الإلكتروني لحسابك في النموذج الموجود في هذه الصفحة. إذا كان حساب في Academorix يستخدم هذا العنوان، نرسل إليه رابطاً يعمل مدة 60 دقيقة ولمرة واحدة فقط. ونقول الشيء نفسه سواء أكان هناك حساب يستخدم العنوان أم لا.",
  "Open the link and press Delete my account. We then delete the account in the same way as the app does. If you did not ask, ignore the email: nothing changes.":
    "افتح الرابط واضغط على احذف حسابي. ثم نحذف الحساب بالطريقة نفسها التي يحذفه بها التطبيق. وإن لم تطلب ذلك، فتجاهل الرسالة ولن يتغيّر شيء.",
  "If you own an academy, first make another person the owner in the console.":
    "إذا كنت مالك أكاديمية، فاجعل شخصاً آخر مالكاً من لوحة التحكم أولاً.",
  "3. Ask us by email": "3. اطلب منا الحذف عبر البريد الإلكتروني",
  "If you can't use the app or the form, write to legal@academorix.com from the email address on your account and ask us to delete it. We may ask you to confirm your identity. We then delete the account in the same way as the app does.":
    "إذا تعذر عليك استخدام التطبيق أو النموذج، راسلنا على legal@academorix.com من عنوان البريد الإلكتروني المسجّل في حسابك واطلب حذفه. وقد نطلب منك تأكيد هويتك. ثم نحذف الحساب بالطريقة نفسها التي يحذفه بها التطبيق.",
  "4. What we delete": "4. ما الذي نحذفه",
  "When you ask, we end all your sessions and refuse new sign-ins. Within 30 days we erase your account data:":
    "عند طلبك، ننهي جميع جلساتك ونرفض أي تسجيل دخول جديد. وخلال 30 يوماً نمحو بيانات حسابك:",
  "5. What is kept, and for how long": "5. ما الذي يُحتفظ به، ولأي مدة",
  "6. Children's accounts": "6. حسابات الأطفال",
  "7. Contact": "7. التواصل",
  // child-safety (ACA-971, a draft of 2026-11-26)
  "Child safety standards": "معايير سلامة الأطفال",
  "Our standards against child sexual abuse and exploitation (CSAE) in the Academorix apps, console and website: what we prohibit, how to report a concern, what we do about it and who to contact.":
    "معاييرنا لمكافحة الاعتداء الجنسي على الأطفال واستغلالهم (CSAE) في تطبيقات Academorix ولوحة التحكم والموقع الإلكتروني: ما نحظره، وكيف تبلّغ عن مخاوفك، وما الذي نفعله حيالها، ومن تتواصل معه.",
  "We do not tolerate child sexual abuse and exploitation (CSAE) or child sexual abuse material (CSAM) anywhere in Academorix.":
    "لا نتسامح مطلقاً مع الاعتداء الجنسي على الأطفال واستغلالهم (CSAE) ولا مع مواد الاعتداء الجنسي على الأطفال (CSAM) في أي جزء من Academorix.",
  "In the app, press and hold a message and choose “Report to the safeguarding lead”.":
    "في التطبيق، اضغط مطولاً على الرسالة واختر “الإبلاغ إلى مسؤول الحماية”.",
  "Without the app, or if your concern is about an academy or its staff, write to legal@academorix.com.":
    "دون التطبيق، أو إذا كانت مخاوفك تتعلق بأكاديمية أو بأحد العاملين فيها، راسلنا على legal@academorix.com.",
  "We remove CSAM as soon as we know of it, suspend the accounts involved and report it to the authorities.":
    "نزيل مواد الاعتداء الجنسي على الأطفال فور علمنا بها، ونعلّق الحسابات المعنية، ونبلّغ السلطات عنها.",
  "If a child is in immediate danger, call the police first: 999 in the United Arab Emirates.":
    "إذا كان طفل في خطر داهم، فاتصل بالشرطة أولاً: 999 في الإمارات العربية المتحدة.",
  "1. What these standards cover": "1. نطاق هذه المعايير",
  "These standards apply to the Academorix apps for coaches, families and athletes on Google Play and the App Store, to the Academorix console and to academorix.com. Academorix is a brand of Figentra Technologies FZ-LLC, a limited liability company in the United Arab Emirates.":
    "تسري هذه المعايير على تطبيقات Academorix للمدربين والعائلات والرياضيين على Google Play وApp Store، وعلى لوحة التحكم في Academorix، وعلى academorix.com. Academorix علامة تجارية لشركة Figentra Technologies FZ-LLC، وهي شركة ذات مسؤولية محدودة في الإمارات العربية المتحدة.",
  "Sports academies use Academorix to run their programmes, so many of the people it serves are children and their guardians. Keeping those children safe comes before every other feature.":
    "تستخدم الأكاديميات الرياضية Academorix لإدارة برامجها، ولذلك فإن كثيراً ممن يخدمهم أطفال وأولياء أمورهم. وتأتي سلامة هؤلاء الأطفال قبل أي ميزة أخرى.",
  "2. What we prohibit": "2. ما نحظره",
  "Child sexual abuse and exploitation is prohibited on Academorix in every form. Nobody may use Academorix to:":
    "يُحظر الاعتداء الجنسي على الأطفال واستغلالهم على Academorix بجميع أشكاله. ولا يجوز لأحد استخدام Academorix من أجل:",
  "create, upload, store, share or ask for child sexual abuse material (CSAM), including drawn, edited or AI-generated images;":
    "إنشاء مواد الاعتداء الجنسي على الأطفال (CSAM) أو رفعها أو تخزينها أو مشاركتها أو طلبها، بما في ذلك الصور المرسومة أو المعدّلة أو المولّدة بالذكاء الاصطناعي؛",
  "groom a child: build a child's or a family's trust in order to abuse or exploit the child;":
    "استدراج طفل: أي كسب ثقة الطفل أو عائلته بقصد الاعتداء عليه أو استغلاله؛",
  "sexualise a child in words, pictures or video, including comments on a child's photos or clips;":
    "إضفاء طابع جنسي على طفل بالكلام أو الصور أو الفيديو، بما في ذلك التعليقات على صور الطفل أو مقاطعه؛",
  "ask a child for private photos or contact details, or to keep a conversation secret or move it off Academorix;":
    "طلب صور خاصة أو بيانات اتصال من طفل، أو مطالبته بإخفاء محادثة أو نقلها إلى خارج Academorix؛",
  "threaten or pressure a child with images or information about them (sextortion);":
    "تهديد طفل أو الضغط عليه بصور أو معلومات تخصه (الابتزاز الجنسي)؛",
  "offer, advertise or arrange a child for sexual purposes, or traffic a child.":
    "عرض طفل أو الإعلان عنه أو ترتيب لقاء معه لأغراض جنسية، أو الاتجار بطفل.",
  "These rules apply to everyone: academy staff and coaches, guardians, athletes and our own team.":
    "تسري هذه القواعد على الجميع: العاملين في الأكاديمية ومدربيها، وأولياء الأمور، والرياضيين، وفريقنا نحن.",
  "3. How Academorix protects children": "3. كيف يحمي Academorix الأطفال",
  "Academorix is built so that unsafe contact with a child is hard and is seen:":
    "صُمّم Academorix بحيث يكون أي تواصل غير آمن مع طفل صعباً ومكشوفاً:",
  "families message the academy's staff, never each other, and never see other children's details;":
    "تراسل العائلات العاملين في الأكاديمية، ولا تراسل بعضها بعضاً أبداً، ولا ترى بيانات الأطفال الآخرين أبداً؛",
  "when a staff member and an athlete under 18 talk, a guardian is copied on the conversation and cannot be removed from it;":
    "عندما يتحادث أحد العاملين مع رياضي دون 18 عاماً، يُضاف ولي الأمر إلى المحادثة ولا يمكن إزالته منها؛",
  "staff cannot delete messages: conversations are kept as safeguarding evidence, for seven years when a child is in them;":
    "لا يستطيع العاملون حذف الرسائل: تُحفظ المحادثات دليلاً لأغراض حماية الأطفال، لمدة سبع سنوات إذا كان فيها طفل؛",
  "each academy names safeguarding leads; only they read safeguarding cases, and every read is logged;":
    "تعيّن كل أكاديمية مسؤولين عن حماية الأطفال، ولا يطّلع على قضايا الحماية غيرهم، ويُسجَّل كل اطلاع؛",
  "where an academy turns on its community feed, a child's photo is shown only while their guardian's photo consent stands, and posts or comments that seek private contact with a child are held for review;":
    "حيث تفعّل الأكاديمية موجز مجتمعها، لا تظهر صورة الطفل إلا ما دامت موافقة ولي أمره على الصور قائمة، وتُحجز للمراجعة المنشورات والتعليقات التي تسعى إلى تواصل خاص مع طفل؛",
  "children are released only to people their guardians approved, checked with a one-time code.":
    "لا يُسلَّم الأطفال إلا إلى أشخاص وافق عليهم أولياء أمورهم، ويُتحقق منهم برمز يُستخدم مرة واحدة.",
  "4. How to report a concern": "4. كيف تبلّغ عن مخاوفك",
  "In the app, press and hold the message and choose “Report to the safeguarding lead”. In the academy community, use Report on the post or comment. The report reaches the academy's safeguarding lead as a safeguarding concern, and you get a receipt.":
    "في التطبيق، اضغط مطولاً على الرسالة واختر “الإبلاغ إلى مسؤول الحماية”. وفي مجتمع الأكاديمية، استخدم خيار الإبلاغ على المنشور أو التعليق. يصل البلاغ إلى مسؤول حماية الأطفال في الأكاديمية بوصفه مصدر قلق يتعلق بالحماية، وتتلقى إشعاراً باستلامه.",
  "Without the app, or if your concern is about an academy, its staff or Academorix itself, write to legal@academorix.com. Tell us what happened, when, and who was involved. Never send us an image of a child that may be abuse material: describe it instead.":
    "دون التطبيق، أو إذا كانت مخاوفك تتعلق بأكاديمية أو بالعاملين فيها أو بـ Academorix نفسه، راسلنا على legal@academorix.com. أخبرنا بما حدث ومتى ومن كان معنياً. ولا ترسل إلينا أبداً صورة لطفل قد تكون من مواد الاعتداء: صِفها بدلاً من ذلك.",
  "If a child is in immediate danger, call the police first: 999 in the United Arab Emirates, or the local emergency number where you are.":
    "إذا كان طفل في خطر داهم، فاتصل بالشرطة أولاً: 999 في الإمارات العربية المتحدة، أو رقم الطوارئ المحلي حيث تكون.",
  "5. What we do when we learn of abuse": "5. ما نفعله عندما نعلم بحدوث اعتداء",
  "When we learn of CSAE or CSAM on Academorix, from a report or in any other way, we:":
    "عندما نعلم بوجود اعتداء جنسي على الأطفال أو استغلال لهم أو بوجود مواد اعتداء جنسي على الأطفال على Academorix، عبر بلاغ أو بأي طريقة أخرى، فإننا:",
  "remove the material, or block access to it, at once;": "نزيل المواد أو نحجب الوصول إليها فوراً؛",
  "suspend the accounts involved while we look into it, and close them when the concern is confirmed;":
    "نعلّق الحسابات المعنية خلال التحقق، ونغلقها عند تأكيد المخاوف؛",
  "keep the evidence securely, open only to the people who must see it, for as long as the law and any investigation require;":
    "نحفظ الأدلة بأمان، ولا يطّلع عليها إلا من يلزم اطلاعه، طوال المدة التي يتطلبها القانون وأي تحقيق؛",
  "report confirmed CSAM, and any child at risk, to the competent law-enforcement authorities and, where appropriate, to the National Center for Missing & Exploited Children (NCMEC);":
    "نبلّغ عن مواد الاعتداء الجنسي على الأطفال المؤكدة، وعن أي طفل معرّض للخطر، إلى سلطات إنفاذ القانون المختصة، وعند الاقتضاء إلى المركز الوطني للأطفال المفقودين والمستغَلين (NCMEC)؛",
  "tell the academy's safeguarding lead, unless the authorities ask us not to or the concern is about the academy itself;":
    "نُعلم مسؤول حماية الأطفال في الأكاديمية، ما لم تطلب منا السلطات خلاف ذلك أو كانت المخاوف تتعلق بالأكاديمية نفسها؛",
  "co-operate fully with the police and the other authorities.":
    "نتعاون تعاوناً كاملاً مع الشرطة والسلطات الأخرى.",
  "We never warn the person reported.": "لا نحذّر الشخص المُبلَّغ عنه أبداً.",
  "6. What we expect of academies": "6. ما نتوقعه من الأكاديميات",
  "Each academy is responsible for safeguarding in its own programmes. Our terms require it to use Academorix lawfully and safely, and we expect it to:":
    "كل أكاديمية مسؤولة عن حماية الأطفال في برامجها. وتُلزمها شروطنا باستخدام Academorix على نحو قانوني وآمن، ونتوقع منها أن:",
  "name at least one safeguarding lead in Academorix and keep the list up to date;":
    "تعيّن مسؤولاً واحداً على الأقل عن حماية الأطفال في Academorix وتُبقي القائمة محدّثة؛",
  "check its staff before they work with children, and keep those checks current;":
    "تتحقق من العاملين لديها قبل أن يعملوا مع الأطفال، وتُبقي هذا التحقق سارياً؛",
  "act on every concern raised with it, and report to the authorities as local law requires.":
    "تتصرف حيال كل مخاوف تُرفع إليها، وتبلّغ السلطات وفق ما يقتضيه القانون المحلي.",
  "We may suspend an academy that does not act on a confirmed concern.":
    "يجوز لنا تعليق حساب أكاديمية لا تتصرف حيال مخاوف مؤكدة.",
  "7. The law we follow": "7. القوانين التي نلتزم بها",
  "We comply with the child-protection laws that apply to us, including UAE Federal Law No. 3 of 2016 on Child Rights (Wadeema's Law) and Federal Decree-Law No. 34 of 2021 on Combating Rumours and Cybercrimes, and with the law of each country where an academy uses Academorix.":
    "نلتزم بقوانين حماية الطفل التي تسري علينا، ومنها القانون الاتحادي رقم 3 لسنة 2016 بشأن قانون حقوق الطفل (قانون وديمة) والمرسوم بقانون اتحادي رقم 34 لسنة 2021 في شأن مكافحة الشائعات والجرائم الإلكترونية في الإمارات العربية المتحدة، وبقانون كل دولة تستخدم فيها أكاديميةٌ Academorix.",
  "We publish these standards as Google Play's Child Safety Standards policy requires.":
    "ننشر هذه المعايير وفق ما تتطلبه سياسة معايير سلامة الأطفال في Google Play.",
  "8. Child-safety contact": "8. جهة التواصل بشأن سلامة الأطفال",
  "Our designated child-safety contact handles reports from families, academies, app stores and law enforcement, and can speak to how we prevent CSAM: legal@academorix.com. Figentra Technologies FZ-LLC, United Arab Emirates.":
    "تتولى جهة التواصل المعيّنة لدينا بشأن سلامة الأطفال البلاغات الواردة من العائلات والأكاديميات ومتاجر التطبيقات وجهات إنفاذ القانون، ويمكنها الحديث عن كيفية منعنا لمواد الاعتداء الجنسي على الأطفال: legal@academorix.com. Figentra Technologies FZ-LLC، الإمارات العربية المتحدة.",
};

/** English title → Arabic `titleMark` (a substring of the Arabic title). */
export const MARKS: Record<string, string> = {};
