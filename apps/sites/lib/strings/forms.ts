import type { SiteFormFieldError, SiteLocale } from "@academorix/domain";

/*
 * Words the website's own forms say (canvas SiteTrialBook, SiteTrialCode, SiteTrialInstant,
 * SiteTrialDone, SiteChallenge, SiteRegister, EmbedForms): the trial booking with its code, the
 * registration form, the question form and the security check. Everything else on those pages is
 * the academy's own content or the live data. `{name}` is the academy's name, `{phone}` its
 * number, `{to}` a masked address or number, `{date}` / `{time}` a trial's date or time, `{group}`
 * a group's public name, `{price}` a formatted fee, `{n}` a count, `{ref}` a reference. Arabic
 * and Russian are drafts for the owner's native read.
 */
export interface FormsStrings {
  stepOf: string;
  stepWhat: string;
  stepWhen: string;
  stepDetails: string;
  stepConfirm: string;

  trialTitle: string;
  trialLead: string;
  sport: string;
  childAgeQ: string;
  ageOnDay: string;
  branch: string;
  onlyWithDates: string;
  questions: string;
  continue: string;
  back: string;
  change: string;
  agesRange: string;
  agesFrom: string;
  agesTo: string;
  /** "Ages {ages}" in the picked line. */
  agesLine: string;

  pickDate: string;
  pickAnother: string;
  trialsFor: string;
  trialsAll: string;
  placesOpen: string;
  full: string;
  noDate: string;
  noDateMeta: string;
  noDateYet: string;
  freeNote: string;
  freeNotePrice: string;

  details: string;
  leaveDetails: string;
  noDates: string;
  guardianName: string;
  yourName: string;
  namePh: string;
  email: string;
  emailPh: string;
  phone: string;
  phonePh: string;
  optional: string;
  contactHint: string;
  childFirst: string;
  firstNamePh: string;
  childAge: string;
  chooseAge: string;
  sendBy: string;
  bySms: string;
  byEmail: string;
  message: string;
  messagePh: string;
  messagePhNoDate: string;
  chars: string;
  formNote: string;
  formNoteSelf: string;
  regFormNote: string;
  regFormNoteSelf: string;
  privacy: string;
  sendCode: string;
  filledTyping: string;
  startedConfirming: string;
  stale: string;
  unavailable: string;
  formOff: string;
  errors: Record<SiteFormFieldError, string>;
  smsNeedsPhone: string;
  emailNeedsEmail: string;

  checkPhone: string;
  checkEmail: string;
  sentSms: string;
  sentEmail: string;
  sentShort: string;
  regSent: string;
  code: string;
  codeLabel: string;
  codeWorks: string;
  sendAgainIn: string;
  sendAgain: string;
  toEmail: string;
  toSms: string;
  confirmNote: string;
  confirmNoteAuto: string;
  regConfirmNote: string;
  changeDetails: string;
  changeForm: string;
  confirmSend: string;
  confirmRequest: string;
  codeWrong: string;
  codeWrongOne: string;
  codeExpired: string;
  askNew: string;
  sendNew: string;
  everyMinute: string;
  newIn: string;
  pausedTitle: string;
  pausedNotice: string;
  pausedBody: string;
  call: string;
  callUs: string;
  expiredTitle: string;
  expiredBody: string;
  bookAgain: string;
  registerAgain: string;
  programmes: string;
  rateTitle: string;
  rateNotice: string;
  rateNoticeNoPhone: string;
  rateBody: string;
  goneTitle: string;
  goneBody: string;
  goneHint: string;

  doneTitle: string;
  copiesBoth: string;
  copySms: string;
  copyEmail: string;
  next: string;
  next1: string;
  next2: string;
  next3: string;
  yourRequest: string;
  group: string;
  date: string;
  price: string;
  freeTrial: string;
  reference: string;
  directions: string;
  directionsTo: string;
  opensNew: string;
  home: string;
  changedMind: string;
  changedMindNoPhone: string;
  bookedTitle: string;
  bookedSent: string;
  bookedBring: string;
  addCalendar: string;
  waitsTitle: string;
  waitsNotice: string;
  waitsBody: string;
  /** "Or pick an open date now:" after waitsBody. */
  orPickOpen: string;
  /** "Book Wednesday instead": {day} is the weekday. */
  bookInstead: string;
  keepRequest: string;
  dupTitle: string;
  dupToday: string;
  dupOn: string;
  bookDifferent: string;

  checking: string;
  quietCheck: string;
  confirmPerson: string;
  oneTap: string;
  checked: string;
  byCloudflare: string;
  checkFailed: string;
  checkFailedNoPhone: string;
  tryAgain: string;

  regTitle: string;
  regEyebrow: string;
  regLead: string;
  breadcrumb: string;
  whoFor: string;
  myChild: string;
  myChildMeta: string;
  myself: string;
  myselfMeta: string;
  aboutYou: string;
  aboutChild: string;
  firstName: string;
  birthYear: string;
  chooseYear: string;
  allSports: string;
  allBranches: string;
  questionsH: string;
  yes: string;
  no: string;
  choose: string;
  beforeSend: string;
  guardianTick: string;
  readTerms: string;
  terms: string;
  refunds: string;
  and: string;
  priceNote: string;
  waitNote: string;
  fullNotice: string;
  joinWaiting: string;
  regNext1: string;
  regNext2: string;
  regNext2Any: string;
  regNext3: string;
  fee: string;
  feeFrom: string;
  trialDates: string;
  ageShort: string;

  askTitle: string;
  emailOrMobile: string;
  yourQuestion: string;
  sendQuestion: string;
  eqDoneTitle: string;
  eqDoneBody: string;
  askAnother: string;
  regWidgetTitle: string;
  joining: string;
}

const en: FormsStrings = {
  stepOf: "Step {n} of {total}",
  stepWhat: "What and where",
  stepWhen: "When",
  stepDetails: "Your details",
  stepConfirm: "Confirm",

  trialTitle: "Book a free trial",
  trialLead: "Three short steps, then a code to confirm your email or phone. The trial is free.",
  sport: "Sport",
  childAgeQ: "Your child's age",
  ageOnDay: "Age on the day of the trial.",
  branch: "Branch",
  onlyWithDates: "Only groups with free trial dates are listed.",
  questions: "Questions? {phone}",
  continue: "Continue",
  back: "Back",
  change: "Change",
  agesRange: "{min} to {max}",
  agesFrom: "{min} and over",
  agesTo: "Up to {max}",
  agesLine: "Ages {ages}",

  pickDate: "Pick a trial date",
  pickAnother: "Pick another date",
  trialsFor: "Free trials for {group}",
  trialsAll: "Free trial dates",
  placesOpen: "Places open",
  full: "Full",
  noDate: "No date suits me",
  noDateMeta: "Leave your details and we'll call you to find a time.",
  noDateYet: "No date yet",
  freeNote: "The trial is free: nothing is charged, now or at the session.",
  freeNotePrice:
    "The trial is free: nothing is charged, now or at the session. If your child joins, {group} is {price}, invoiced after you accept a place.",

  details: "Your details",
  leaveDetails: "Leave your details",
  noDates:
    "There are no free trial dates for {what} right now. Leave your details and we'll call you when the next one opens.",
  guardianName: "Parent or guardian name",
  yourName: "Your name",
  namePh: "Your name",
  email: "Email",
  emailPh: "name@example.com",
  phone: "Mobile phone",
  phonePh: "+971",
  optional: "optional",
  contactHint: "Give an email, a mobile number or both.",
  childFirst: "Child's first name",
  firstNamePh: "First name",
  childAge: "Child's age",
  chooseAge: "Choose an age",
  sendBy: "Send my code by",
  bySms: "Text message",
  byEmail: "Email",
  message: "Message",
  messagePh: "A question for us, or the best time to call",
  messagePhNoDate: "Best days and times to call",
  chars: "{n} of 1,000 characters",
  formNote:
    "Next we send you a 6-digit code. Only {name} staff see these details, kept 12 months unless your child joins.",
  formNoteSelf:
    "Next we send you a 6-digit code. Only {name} staff see these details, kept 12 months unless you join.",
  regFormNote:
    "Next we send you a 6-digit code. Only {name} staff see this form, kept 12 months unless your child joins.",
  regFormNoteSelf:
    "Next we send you a 6-digit code. Only {name} staff see this form, kept 12 months unless you join.",
  privacy: "Privacy policy",
  sendCode: "Send me a code",
  filledTyping: "{date} filled up while you were typing. Your details are kept. Pick another date.",
  startedConfirming:
    "The trial on {date} started while you were confirming. Your details are kept.",
  stale: "This form was open for a long time. Check your details and send it again.",
  unavailable: "We couldn't send this just now. Nothing was lost: try again in a minute.",
  formOff: "This form is not taking requests right now.",
  errors: {
    name_missing: "Enter your name.",
    name_long: "Use 80 characters or fewer.",
    contact_missing: "Give an email or a mobile number.",
    email_invalid: "Enter an email like name@example.com.",
    phone_invalid: "Enter a mobile number with its country code, like +971 50 000 0000.",
    first_name_long: "Use 40 characters or fewer for the first name.",
    age_invalid: "Choose an age.",
    birth_year_invalid: "Choose a year of birth.",
    message_long: "Use 1,000 characters or fewer.",
    channel_unavailable: "Choose how to get your code.",
    consent_missing:
      "Tick this line to send the form. Only a parent or guardian can register a child.",
    answer_missing: "Answer this question.",
    answer_invalid: "Check your answers to the academy's questions.",
  },
  smsNeedsPhone: "Add a mobile number to get the code by text message.",
  emailNeedsEmail: "Add an email to get the code by email.",

  checkPhone: "Check your phone",
  checkEmail: "Check your email",
  sentSms: "We sent a 6-digit code by text message to {to}. Enter it to send your request.",
  sentEmail: "We sent a 6-digit code to {to}. Enter it to send your request.",
  sentShort: "We sent a 6-digit code to {to}.",
  regSent: "We sent a 6-digit code to {to}. Enter it to send your form.",
  code: "Code",
  codeLabel: "6-digit code",
  codeWorks: "The code works for 10 minutes.",
  sendAgainIn: "Send again in {time}",
  sendAgain: "Send again",
  toEmail: "Send it to my email instead",
  toSms: "Send it by text message instead",
  confirmNote:
    "When you confirm, your request goes to {name}. They reply within one working day to confirm your place.",
  confirmNoteAuto: "When you confirm, your place is booked while places are open.",
  regConfirmNote: "When you confirm, your form goes to {name}.",
  changeDetails: "Change my details",
  changeForm: "Change my form",
  confirmSend: "Confirm and send",
  confirmRequest: "Confirm my request",
  codeWrong: "That code doesn't match. {n} tries left.",
  codeWrongOne: "That code doesn't match. 1 try left.",
  codeExpired: "That code has expired. Codes work for 10 minutes.",
  askNew: "Didn't get a code, or it expired? Ask for a new one.",
  sendNew: "Send a new code",
  everyMinute: "You can ask for a new code every 60 seconds.",
  newIn: "Didn't get it? You can ask for a new code in {n} seconds.",
  pausedTitle: "Let's try that again later",
  pausedNotice: "Three codes didn't match, so codes are paused for 15 minutes.",
  pausedBody: "Your details are kept for 24 hours. Come back to this page after {time}.",
  call: "Call {phone}",
  callUs: "Call us",
  expiredTitle: "This link has expired",
  expiredBody:
    "Confirmation links work for 24 hours. Your request was not sent and your details were removed.",
  bookAgain: "Book a free trial again",
  registerAgain: "Register again",
  programmes: "Programmes",
  rateTitle: "Let's do this by phone",
  rateNotice: "Too many requests from this network. Please call us on {phone}.",
  rateNoticeNoPhone: "Too many requests from this network. Please try again in an hour.",
  rateBody:
    "Online requests from this network are paused for one hour. Nothing you typed was kept.",
  goneTitle: "This website isn't available",
  goneBody: "There is no website at this address right now. Nothing you typed was sent or kept.",
  goneHint: "If you are looking for an academy, ask them for their current link.",

  doneTitle: "Your request is with {name}",
  copiesBoth: "We sent a copy by text message to {sms} and by email to {email}.",
  copySms: "We sent a copy by text message to {sms}.",
  copyEmail: "We sent a copy to {email}.",
  next: "What happens next",
  next1: "{name} calls or writes within one working day to confirm your place.",
  next2: "Once your place is confirmed, you get the time, the place and a calendar file.",
  next3: "Bring sports clothes, trainers and a water bottle. There is nothing to pay.",
  yourRequest: "Your request",
  group: "Group",
  date: "Date",
  price: "Price",
  freeTrial: "Free trial",
  reference: "Reference",
  directions: "Get directions",
  directionsTo: " to {place}",
  opensNew: "(opens in a new tab)",
  home: "Back to the home page",
  changedMind:
    "Changed your mind? Reply to the email or call {phone}. We keep these details for 12 months unless your child joins.",
  changedMindNoPhone:
    "Changed your mind? Reply to the email. We keep these details for 12 months unless your child joins.",
  bookedTitle: "Your place is booked",
  bookedSent: "We sent the details to {to}.",
  bookedBring:
    "Bring sports clothes, trainers and a water bottle. Can't come? Reply to the email to free the place.",
  addCalendar: "Add to calendar",
  waitsTitle: "Session full, your request waits",
  waitsNotice: "The {time} session on {date} filled up while you were confirming.",
  waitsBody:
    "Your details went to {name} as a request. They offer you another time within one working day.",
  orPickOpen: "Or pick an open date now:",
  bookInstead: "Book {day} instead",
  keepRequest: "Keep my request",
  dupTitle: "We already have this request",
  dupToday:
    "You sent it at {time} today, so we didn't send it twice. {name} replies within one working day.",
  dupOn:
    "You sent it on {date}, so we didn't send it twice. {name} replies within one working day.",
  bookDifferent: "Book a different trial",

  checking: "Checking and sending",
  quietCheck: "A quiet security check runs when you send. Nothing to do.",
  confirmPerson: "Confirm you're a person",
  oneTap: "One tap. No puzzles. Security check by Cloudflare.",
  checked: "Checked. You can send now.",
  byCloudflare: "Security check by Cloudflare",
  checkFailed: "The security check didn't pass. Try again, or call {phone}.",
  checkFailedNoPhone: "The security check didn't pass. Try again.",
  tryAgain: "Try the check again",

  regTitle: "Register for a place",
  regEyebrow: "Register",
  regLead:
    "Tell us about your child and the group you would like. The academy offers a place or a spot on the waiting list. Nothing is charged now.",
  breadcrumb: "Breadcrumb",
  whoFor: "Who is this for?",
  myChild: "My child",
  myChildMeta: "You are the parent or guardian",
  myself: "Myself",
  myselfMeta: "You are 18 or over",
  aboutYou: "About you",
  aboutChild: "About your child",
  firstName: "First name",
  birthYear: "Year of birth",
  chooseYear: "Choose a year",
  allSports: "All sports",
  allBranches: "All branches",
  questionsH: "A few questions from the academy",
  yes: "Yes",
  no: "No",
  choose: "Choose",
  beforeSend: "Before you send",
  guardianTick: "I am this child's parent or legal guardian.",
  readTerms: "I have read the academy's",
  terms: "terms",
  refunds: "refunds policy",
  and: "and",
  priceNote:
    "{group} is {price}. Nothing is charged now: your first invoice comes after you accept a place.",
  waitNote:
    "{group} is {price}. Nothing is charged on the waiting list, or until you accept a place.",
  fullNotice:
    "{group} is full. Send this form to join its waiting list. The academy tells you when a place opens.",
  joinWaiting: "Join the waiting list",
  regNext1: "The academy reads your form, usually within two working days.",
  regNext2: "They offer a place in {group}, or a spot on the waiting list.",
  regNext2Any: "They offer a place, or a spot on the waiting list.",
  regNext3:
    "When you accept, you get an invitation to the app to finish. Your first invoice comes then.",
  fee: "Fee",
  feeFrom: "{price}, from the first session",
  trialDates: "Free trial dates",
  ageShort: "{name}, age {age}",

  askTitle: "Ask us a question",
  emailOrMobile: "Email or mobile",
  yourQuestion: "Your question",
  sendQuestion: "Send question",
  eqDoneTitle: "We have your question",
  eqDoneBody: "{name} answers within one working day. Reference {ref}.",
  askAnother: "Ask another question",
  regWidgetTitle: "Register with {name}",
  joining: "Joining",
};

const ar: FormsStrings = {
  stepOf: "الخطوة {n} من {total}",
  stepWhat: "ماذا وأين",
  stepWhen: "متى",
  stepDetails: "بياناتك",
  stepConfirm: "التأكيد",

  trialTitle: "احجز حصة تجريبية مجانية",
  trialLead: "ثلاث خطوات قصيرة، ثم رمز لتأكيد بريدك الإلكتروني أو هاتفك. الحصة التجريبية مجانية.",
  sport: "الرياضة",
  childAgeQ: "عمر طفلك",
  ageOnDay: "العمر في يوم الحصة التجريبية.",
  branch: "الفرع",
  onlyWithDates: "نعرض فقط المجموعات التي لديها مواعيد تجريبية مجانية.",
  questions: "أسئلة؟ {phone}",
  continue: "متابعة",
  back: "رجوع",
  change: "تغيير",
  agesRange: "من {min} إلى {max}",
  agesFrom: "{min} فما فوق",
  agesTo: "حتى {max}",
  agesLine: "الأعمار {ages}",

  pickDate: "اختر موعد الحصة التجريبية",
  pickAnother: "اختر موعدًا آخر",
  trialsFor: "حصص تجريبية مجانية في {group}",
  trialsAll: "مواعيد الحصص التجريبية المجانية",
  placesOpen: "توجد أماكن",
  full: "مكتمل",
  noDate: "لا يناسبني أي موعد",
  noDateMeta: "اترك بياناتك وسنتصل بك لنجد وقتًا مناسبًا.",
  noDateYet: "لا يوجد موعد بعد",
  freeNote: "الحصة التجريبية مجانية: لا تدفع شيئًا الآن ولا في الحصة.",
  freeNotePrice:
    "الحصة التجريبية مجانية: لا تدفع شيئًا الآن ولا في الحصة. إذا انضم طفلك، فرسوم {group} هي {price}، وتصلك الفاتورة بعد قبولك المكان.",

  details: "بياناتك",
  leaveDetails: "اترك بياناتك",
  noDates:
    "لا توجد مواعيد تجريبية مجانية لـ {what} حاليًا. اترك بياناتك وسنتصل بك عندما يُفتح الموعد التالي.",
  guardianName: "اسم ولي الأمر",
  yourName: "الاسم",
  namePh: "اسمك",
  email: "البريد الإلكتروني",
  emailPh: "name@example.com",
  phone: "رقم الجوال",
  phonePh: "+971",
  optional: "اختياري",
  contactHint: "أدخل بريدًا إلكترونيًا أو رقم جوال أو كليهما.",
  childFirst: "الاسم الأول للطفل",
  firstNamePh: "الاسم الأول",
  childAge: "عمر الطفل",
  chooseAge: "اختر العمر",
  sendBy: "أرسل الرمز عبر",
  bySms: "رسالة نصية",
  byEmail: "البريد الإلكتروني",
  message: "رسالة",
  messagePh: "سؤال لنا، أو أفضل وقت للاتصال بك",
  messagePhNoDate: "أفضل الأيام والأوقات للاتصال بك",
  chars: "{n} من 1000 حرف",
  formNote:
    "سنرسل لك الآن رمزًا من 6 أرقام. لا يرى هذه البيانات إلا فريق {name}، ونحتفظ بها 12 شهرًا ما لم ينضم طفلك.",
  formNoteSelf:
    "سنرسل لك الآن رمزًا من 6 أرقام. لا يرى هذه البيانات إلا فريق {name}، ونحتفظ بها 12 شهرًا ما لم تنضم.",
  regFormNote:
    "سنرسل لك الآن رمزًا من 6 أرقام. لا يرى هذا النموذج إلا فريق {name}، ونحتفظ به 12 شهرًا ما لم ينضم طفلك.",
  regFormNoteSelf:
    "سنرسل لك الآن رمزًا من 6 أرقام. لا يرى هذا النموذج إلا فريق {name}، ونحتفظ به 12 شهرًا ما لم تنضم.",
  privacy: "سياسة الخصوصية",
  sendCode: "أرسل لي الرمز",
  filledTyping: "اكتمل موعد {date} أثناء كتابتك. احتفظنا ببياناتك. اختر موعدًا آخر.",
  startedConfirming: "بدأت الحصة التجريبية في {date} أثناء التأكيد. احتفظنا ببياناتك.",
  stale: "بقي هذا النموذج مفتوحًا وقتًا طويلًا. راجع بياناتك وأرسله مرة أخرى.",
  unavailable: "تعذّر الإرسال الآن. لم يضع شيء: حاول مرة أخرى بعد دقيقة.",
  formOff: "هذا النموذج لا يستقبل طلبات الآن.",
  errors: {
    name_missing: "أدخل اسمك.",
    name_long: "استخدم 80 حرفًا أو أقل.",
    contact_missing: "أدخل بريدًا إلكترونيًا أو رقم جوال.",
    email_invalid: "أدخل بريدًا إلكترونيًا مثل name@example.com.",
    phone_invalid: "أدخل رقم الجوال مع رمز الدولة، مثل ‎+971 50 000 0000.",
    first_name_long: "استخدم 40 حرفًا أو أقل للاسم الأول.",
    age_invalid: "اختر العمر.",
    birth_year_invalid: "اختر سنة الميلاد.",
    message_long: "استخدم 1000 حرف أو أقل.",
    channel_unavailable: "اختر طريقة استلام الرمز.",
    consent_missing: "ضع علامة على هذا السطر لإرسال النموذج. لا يسجّل الطفل إلا وليّ أمره.",
    answer_missing: "أجب عن هذا السؤال.",
    answer_invalid: "راجع إجاباتك عن أسئلة الأكاديمية.",
  },
  smsNeedsPhone: "أضف رقم جوال لاستلام الرمز برسالة نصية.",
  emailNeedsEmail: "أضف بريدًا إلكترونيًا لاستلام الرمز بالبريد.",

  checkPhone: "تحقق من هاتفك",
  checkEmail: "تحقق من بريدك الإلكتروني",
  sentSms: "أرسلنا رمزًا من 6 أرقام برسالة نصية إلى {to}. أدخله لإرسال طلبك.",
  sentEmail: "أرسلنا رمزًا من 6 أرقام إلى {to}. أدخله لإرسال طلبك.",
  sentShort: "أرسلنا رمزًا من 6 أرقام إلى {to}.",
  regSent: "أرسلنا رمزًا من 6 أرقام إلى {to}. أدخله لإرسال نموذجك.",
  code: "الرمز",
  codeLabel: "رمز من 6 أرقام",
  codeWorks: "يعمل الرمز لمدة 10 دقائق.",
  sendAgainIn: "إعادة الإرسال بعد {time}",
  sendAgain: "أعد الإرسال",
  toEmail: "أرسله إلى بريدي الإلكتروني بدلًا من ذلك",
  toSms: "أرسله برسالة نصية بدلًا من ذلك",
  confirmNote: "عند التأكيد يصل طلبك إلى {name}، ويردّون خلال يوم عمل واحد لتأكيد مكانك.",
  confirmNoteAuto: "عند التأكيد يُحجز مكانك ما دامت الأماكن متاحة.",
  regConfirmNote: "عند التأكيد يصل نموذجك إلى {name}.",
  changeDetails: "تعديل بياناتي",
  changeForm: "تعديل نموذجي",
  confirmSend: "أكّد وأرسل",
  confirmRequest: "أكّد طلبي",
  codeWrong: "الرمز غير صحيح. بقيت {n} محاولات.",
  codeWrongOne: "الرمز غير صحيح. بقيت محاولة واحدة.",
  codeExpired: "انتهت صلاحية الرمز. يعمل الرمز لمدة 10 دقائق.",
  askNew: "لم يصلك الرمز أو انتهت صلاحيته؟ اطلب رمزًا جديدًا.",
  sendNew: "أرسل رمزًا جديدًا",
  everyMinute: "يمكنك طلب رمز جديد كل 60 ثانية.",
  newIn: "لم يصلك؟ يمكنك طلب رمز جديد بعد {n} ثانية.",
  pausedTitle: "لنحاول مرة أخرى لاحقًا",
  pausedNotice: "لم تتطابق ثلاثة رموز، لذا أوقفنا الرموز 15 دقيقة.",
  pausedBody: "نحتفظ ببياناتك 24 ساعة. عد إلى هذه الصفحة بعد {time}.",
  call: "اتصل على {phone}",
  callUs: "اتصل بنا",
  expiredTitle: "انتهت صلاحية هذا الرابط",
  expiredBody: "تعمل روابط التأكيد 24 ساعة. لم يُرسل طلبك وحُذفت بياناتك.",
  bookAgain: "احجز حصة تجريبية مجانية من جديد",
  registerAgain: "سجّل من جديد",
  programmes: "البرامج",
  rateTitle: "لنكمل عبر الهاتف",
  rateNotice: "طلبات كثيرة من هذه الشبكة. اتصل بنا على {phone}.",
  rateNoticeNoPhone: "طلبات كثيرة من هذه الشبكة. حاول مرة أخرى بعد ساعة.",
  rateBody: "توقفت الطلبات عبر الإنترنت من هذه الشبكة لمدة ساعة. لم نحتفظ بشيء مما كتبته.",
  goneTitle: "هذا الموقع غير متاح",
  goneBody: "لا يوجد موقع على هذا العنوان حاليًا. لم يُرسل أو يُحفظ شيء مما كتبته.",
  goneHint: "إذا كنت تبحث عن أكاديمية، فاطلب منها رابطها الحالي.",

  doneTitle: "طلبك الآن لدى {name}",
  copiesBoth: "أرسلنا نسخة برسالة نصية إلى {sms} وبالبريد الإلكتروني إلى {email}.",
  copySms: "أرسلنا نسخة برسالة نصية إلى {sms}.",
  copyEmail: "أرسلنا نسخة إلى {email}.",
  next: "ماذا بعد",
  next1: "تتصل بك {name} أو تراسلك خلال يوم عمل واحد لتأكيد مكانك.",
  next2: "بعد تأكيد مكانك يصلك الوقت والمكان وملف للتقويم.",
  next3: "أحضر ملابس رياضية وحذاءً رياضيًا وقارورة ماء. لا يوجد ما تدفعه.",
  yourRequest: "طلبك",
  group: "المجموعة",
  date: "الموعد",
  price: "السعر",
  freeTrial: "حصة تجريبية مجانية",
  reference: "الرقم المرجعي",
  directions: "الاتجاهات",
  directionsTo: " إلى {place}",
  opensNew: "(يُفتح في علامة تبويب جديدة)",
  home: "العودة إلى الصفحة الرئيسية",
  changedMind:
    "غيّرت رأيك؟ ردّ على البريد الإلكتروني أو اتصل على {phone}. نحتفظ بهذه البيانات 12 شهرًا ما لم ينضم طفلك.",
  changedMindNoPhone:
    "غيّرت رأيك؟ ردّ على البريد الإلكتروني. نحتفظ بهذه البيانات 12 شهرًا ما لم ينضم طفلك.",
  bookedTitle: "حُجز مكانك",
  bookedSent: "أرسلنا التفاصيل إلى {to}.",
  bookedBring:
    "أحضر ملابس رياضية وحذاءً رياضيًا وقارورة ماء. لا تستطيع الحضور؟ ردّ على البريد لنحرّر المكان.",
  addCalendar: "أضف إلى التقويم",
  waitsTitle: "الحصة مكتملة، وطلبك في الانتظار",
  waitsNotice: "اكتملت حصة الساعة {time} يوم {date} أثناء التأكيد.",
  waitsBody: "وصلت بياناتك إلى {name} كطلب، وسيعرضون عليك وقتًا آخر خلال يوم عمل واحد.",
  orPickOpen: "أو اختر الآن موعدًا متاحًا:",
  bookInstead: "احجز يوم {day} بدلًا من ذلك",
  keepRequest: "أبقِ طلبي",
  dupTitle: "لدينا هذا الطلب بالفعل",
  dupToday: "أرسلته اليوم الساعة {time}، لذا لم نرسله مرتين. ترد {name} خلال يوم عمل واحد.",
  dupOn: "أرسلته يوم {date}، لذا لم نرسله مرتين. ترد {name} خلال يوم عمل واحد.",
  bookDifferent: "احجز حصة تجريبية أخرى",

  checking: "جارٍ الفحص والإرسال",
  quietCheck: "يجري فحص أمان هادئ عند الإرسال. لا شيء عليك فعله.",
  confirmPerson: "أكّد أنك شخص حقيقي",
  oneTap: "نقرة واحدة، بلا ألغاز. فحص أمان من Cloudflare.",
  checked: "تم الفحص. يمكنك الإرسال الآن.",
  byCloudflare: "فحص أمان من Cloudflare",
  checkFailed: "لم ينجح فحص الأمان. حاول مرة أخرى أو اتصل على {phone}.",
  checkFailedNoPhone: "لم ينجح فحص الأمان. حاول مرة أخرى.",
  tryAgain: "أعد الفحص",

  regTitle: "سجّل للحصول على مكان",
  regEyebrow: "التسجيل",
  regLead:
    "أخبرنا عن طفلك والمجموعة التي تريدها. تعرض الأكاديمية مكانًا أو مكانًا في قائمة الانتظار. لا تدفع شيئًا الآن.",
  breadcrumb: "مسار التنقل",
  whoFor: "لمن هذا التسجيل؟",
  myChild: "طفلي",
  myChildMeta: "أنت ولي الأمر",
  myself: "أنا",
  myselfMeta: "عمرك 18 عامًا أو أكثر",
  aboutYou: "عنك",
  aboutChild: "عن طفلك",
  firstName: "الاسم الأول",
  birthYear: "سنة الميلاد",
  chooseYear: "اختر السنة",
  allSports: "كل الرياضات",
  allBranches: "كل الفروع",
  questionsH: "بضعة أسئلة من الأكاديمية",
  yes: "نعم",
  no: "لا",
  choose: "اختر",
  beforeSend: "قبل الإرسال",
  guardianTick: "أنا ولي أمر هذا الطفل أو الوصي القانوني عليه.",
  readTerms: "قرأتُ لدى الأكاديمية",
  terms: "الشروط",
  refunds: "سياسة الاسترداد",
  and: "و",
  priceNote: "رسوم {group} هي {price}. لا تدفع شيئًا الآن: تصلك أول فاتورة بعد قبولك المكان.",
  waitNote: "رسوم {group} هي {price}. لا تدفع شيئًا في قائمة الانتظار، ولا قبل أن تقبل المكان.",
  fullNotice:
    "{group} مكتملة. أرسل هذا النموذج للانضمام إلى قائمة انتظارها، وستخبرك الأكاديمية حين يتوفر مكان.",
  joinWaiting: "انضم إلى قائمة الانتظار",
  regNext1: "تقرأ الأكاديمية نموذجك، عادةً خلال يومي عمل.",
  regNext2: "تعرض عليك مكانًا في {group} أو مكانًا في قائمة الانتظار.",
  regNext2Any: "تعرض عليك مكانًا أو مكانًا في قائمة الانتظار.",
  regNext3: "عند قبولك تصلك دعوة إلى التطبيق لإكمال التسجيل، وتصلك أول فاتورة حينها.",
  fee: "الرسوم",
  feeFrom: "{price}، ابتداءً من الحصة الأولى",
  trialDates: "مواعيد الحصص التجريبية المجانية",
  ageShort: "{name}، العمر {age}",

  askTitle: "اسألنا",
  emailOrMobile: "البريد الإلكتروني أو الجوال",
  yourQuestion: "سؤالك",
  sendQuestion: "أرسل السؤال",
  eqDoneTitle: "وصلنا سؤالك",
  eqDoneBody: "ترد {name} خلال يوم عمل واحد. الرقم المرجعي {ref}.",
  askAnother: "اطرح سؤالًا آخر",
  regWidgetTitle: "سجّل في {name}",
  joining: "المنضم",
};

const ru: FormsStrings = {
  stepOf: "Шаг {n} из {total}",
  stepWhat: "Что и где",
  stepWhen: "Когда",
  stepDetails: "Ваши данные",
  stepConfirm: "Подтверждение",

  trialTitle: "Записаться на бесплатное пробное занятие",
  trialLead:
    "Три коротких шага, затем код для подтверждения почты или телефона. Пробное занятие бесплатное.",
  sport: "Вид спорта",
  childAgeQ: "Возраст ребёнка",
  ageOnDay: "Возраст на день пробного занятия.",
  branch: "Филиал",
  onlyWithDates: "Показаны только группы со свободными датами пробных занятий.",
  questions: "Вопросы? {phone}",
  continue: "Далее",
  back: "Назад",
  change: "Изменить",
  agesRange: "от {min} до {max}",
  agesFrom: "{min} и старше",
  agesTo: "до {max}",
  agesLine: "Возраст {ages}",

  pickDate: "Выберите дату пробного занятия",
  pickAnother: "Выберите другую дату",
  trialsFor: "Бесплатные пробные занятия: {group}",
  trialsAll: "Даты бесплатных пробных занятий",
  placesOpen: "Есть места",
  full: "Мест нет",
  noDate: "Мне не подходит ни одна дата",
  noDateMeta: "Оставьте свои данные, и мы позвоним, чтобы подобрать время.",
  noDateYet: "Даты пока нет",
  freeNote: "Пробное занятие бесплатное: ничего не списывается ни сейчас, ни на занятии.",
  freeNotePrice:
    "Пробное занятие бесплатное: ничего не списывается ни сейчас, ни на занятии. Если ребёнок присоединится, {group} стоит {price}, счёт придёт после того, как вы примете место.",

  details: "Ваши данные",
  leaveDetails: "Оставьте свои данные",
  noDates:
    "Сейчас нет свободных дат пробных занятий: {what}. Оставьте свои данные, и мы позвоним, когда откроется следующая.",
  guardianName: "Имя родителя или опекуна",
  yourName: "Ваше имя",
  namePh: "Ваше имя",
  email: "Электронная почта",
  emailPh: "name@example.com",
  phone: "Мобильный телефон",
  phonePh: "+971",
  optional: "необязательно",
  contactHint: "Укажите почту, мобильный номер или и то и другое.",
  childFirst: "Имя ребёнка",
  firstNamePh: "Имя",
  childAge: "Возраст ребёнка",
  chooseAge: "Выберите возраст",
  sendBy: "Отправить код",
  bySms: "СМС",
  byEmail: "На почту",
  message: "Сообщение",
  messagePh: "Вопрос для нас или удобное время для звонка",
  messagePhNoDate: "Удобные дни и время для звонка",
  chars: "{n} из 1 000 символов",
  formNote:
    "Сейчас мы отправим вам 6-значный код. Эти данные видят только сотрудники {name}; мы храним их 12 месяцев, если ребёнок не присоединится.",
  formNoteSelf:
    "Сейчас мы отправим вам 6-значный код. Эти данные видят только сотрудники {name}; мы храним их 12 месяцев, если вы не присоединитесь.",
  regFormNote:
    "Сейчас мы отправим вам 6-значный код. Эту форму видят только сотрудники {name}; мы храним её 12 месяцев, если ребёнок не присоединится.",
  regFormNoteSelf:
    "Сейчас мы отправим вам 6-значный код. Эту форму видят только сотрудники {name}; мы храним её 12 месяцев, если вы не присоединитесь.",
  privacy: "Политика конфиденциальности",
  sendCode: "Отправить мне код",
  filledTyping:
    "Пока вы заполняли форму, на {date} не осталось мест. Ваши данные сохранены. Выберите другую дату.",
  startedConfirming:
    "Пробное занятие {date} началось, пока вы подтверждали. Ваши данные сохранены.",
  stale: "Форма была открыта слишком долго. Проверьте данные и отправьте её ещё раз.",
  unavailable: "Сейчас не удалось отправить. Ничего не потеряно: попробуйте через минуту.",
  formOff: "Сейчас эта форма не принимает заявки.",
  errors: {
    name_missing: "Введите имя.",
    name_long: "Не больше 80 символов.",
    contact_missing: "Укажите почту или мобильный номер.",
    email_invalid: "Введите почту в виде name@example.com.",
    phone_invalid: "Введите мобильный номер с кодом страны, например +971 50 000 0000.",
    first_name_long: "Имя: не больше 40 символов.",
    age_invalid: "Выберите возраст.",
    birth_year_invalid: "Выберите год рождения.",
    message_long: "Не больше 1 000 символов.",
    channel_unavailable: "Выберите, как получить код.",
    consent_missing:
      "Отметьте эту строку, чтобы отправить форму. Записать ребёнка может только родитель или опекун.",
    answer_missing: "Ответьте на этот вопрос.",
    answer_invalid: "Проверьте ответы на вопросы академии.",
  },
  smsNeedsPhone: "Добавьте мобильный номер, чтобы получить код по СМС.",
  emailNeedsEmail: "Добавьте почту, чтобы получить код письмом.",

  checkPhone: "Проверьте телефон",
  checkEmail: "Проверьте почту",
  sentSms: "Мы отправили 6-значный код по СМС на {to}. Введите его, чтобы отправить заявку.",
  sentEmail: "Мы отправили 6-значный код на {to}. Введите его, чтобы отправить заявку.",
  sentShort: "Мы отправили 6-значный код на {to}.",
  regSent: "Мы отправили 6-значный код на {to}. Введите его, чтобы отправить форму.",
  code: "Код",
  codeLabel: "6-значный код",
  codeWorks: "Код действует 10 минут.",
  sendAgainIn: "Отправить снова через {time}",
  sendAgain: "Отправить снова",
  toEmail: "Отправить на почту",
  toSms: "Отправить по СМС",
  confirmNote:
    "После подтверждения заявка уйдёт в {name}. Вам ответят в течение одного рабочего дня, чтобы подтвердить место.",
  confirmNoteAuto: "После подтверждения место бронируется, пока есть свободные места.",
  regConfirmNote: "После подтверждения форма уйдёт в {name}.",
  changeDetails: "Изменить данные",
  changeForm: "Изменить форму",
  confirmSend: "Подтвердить и отправить",
  confirmRequest: "Подтвердить заявку",
  codeWrong: "Код не подходит. Осталось попыток: {n}.",
  codeWrongOne: "Код не подходит. Осталась 1 попытка.",
  codeExpired: "Срок действия кода истёк. Код действует 10 минут.",
  askNew: "Код не пришёл или истёк? Запросите новый.",
  sendNew: "Отправить новый код",
  everyMinute: "Новый код можно запросить каждые 60 секунд.",
  newIn: "Не пришёл? Новый код можно запросить через {n} с.",
  pausedTitle: "Попробуем позже",
  pausedNotice: "Три кода не подошли, поэтому отправка кодов приостановлена на 15 минут.",
  pausedBody: "Ваши данные хранятся 24 часа. Вернитесь на эту страницу после {time}.",
  call: "Позвонить: {phone}",
  callUs: "Позвонить нам",
  expiredTitle: "Срок действия ссылки истёк",
  expiredBody:
    "Ссылки для подтверждения действуют 24 часа. Заявка не отправлена, ваши данные удалены.",
  bookAgain: "Записаться на пробное занятие снова",
  registerAgain: "Заполнить заново",
  programmes: "Программы",
  rateTitle: "Давайте по телефону",
  rateNotice: "Слишком много запросов из этой сети. Позвоните нам: {phone}.",
  rateNoticeNoPhone: "Слишком много запросов из этой сети. Попробуйте через час.",
  rateBody: "Онлайн-заявки из этой сети приостановлены на час. Ничего из введённого не сохранено.",
  goneTitle: "Этот сайт недоступен",
  goneBody: "Сейчас по этому адресу нет сайта. Ничего из введённого не отправлено и не сохранено.",
  goneHint: "Если вы ищете академию, попросите у неё актуальную ссылку.",

  doneTitle: "Ваша заявка у {name}",
  copiesBoth: "Мы отправили копию по СМС на {sms} и на почту {email}.",
  copySms: "Мы отправили копию по СМС на {sms}.",
  copyEmail: "Мы отправили копию на {email}.",
  next: "Что дальше",
  next1: "{name} позвонит или напишет в течение одного рабочего дня, чтобы подтвердить место.",
  next2: "После подтверждения вы получите время, место и файл для календаря.",
  next3: "Возьмите спортивную одежду, кроссовки и бутылку воды. Платить ничего не нужно.",
  yourRequest: "Ваша заявка",
  group: "Группа",
  date: "Дата",
  price: "Цена",
  freeTrial: "Бесплатное пробное занятие",
  reference: "Номер",
  directions: "Как добраться",
  directionsTo: " до {place}",
  opensNew: "(откроется в новой вкладке)",
  home: "На главную",
  changedMind:
    "Передумали? Ответьте на письмо или позвоните: {phone}. Мы храним эти данные 12 месяцев, если ребёнок не присоединится.",
  changedMindNoPhone:
    "Передумали? Ответьте на письмо. Мы храним эти данные 12 месяцев, если ребёнок не присоединится.",
  bookedTitle: "Место забронировано",
  bookedSent: "Мы отправили подробности на {to}.",
  bookedBring:
    "Возьмите спортивную одежду, кроссовки и бутылку воды. Не сможете прийти? Ответьте на письмо, чтобы освободить место.",
  addCalendar: "Добавить в календарь",
  waitsTitle: "Мест нет, ваша заявка ждёт",
  waitsNotice: "На занятие {date} в {time} не осталось мест, пока вы подтверждали.",
  waitsBody:
    "Ваши данные ушли в {name} как заявка. Вам предложат другое время в течение одного рабочего дня.",
  orPickOpen: "Или выберите свободную дату сейчас:",
  bookInstead: "Записаться на эту дату",
  keepRequest: "Оставить заявку",
  dupTitle: "Эта заявка у нас уже есть",
  dupToday:
    "Вы отправили её сегодня в {time}, поэтому второй раз мы её не отправили. {name} ответит в течение одного рабочего дня.",
  dupOn:
    "Вы отправили её {date}, поэтому второй раз мы её не отправили. {name} ответит в течение одного рабочего дня.",
  bookDifferent: "Записаться на другое пробное занятие",

  checking: "Проверяем и отправляем",
  quietCheck: "При отправке пройдёт незаметная проверка безопасности. Делать ничего не нужно.",
  confirmPerson: "Подтвердите, что вы человек",
  oneTap: "Одно касание, без головоломок. Проверка безопасности Cloudflare.",
  checked: "Проверено. Можно отправлять.",
  byCloudflare: "Проверка безопасности Cloudflare",
  checkFailed: "Проверка безопасности не пройдена. Попробуйте ещё раз или позвоните: {phone}.",
  checkFailedNoPhone: "Проверка безопасности не пройдена. Попробуйте ещё раз.",
  tryAgain: "Пройти проверку снова",

  regTitle: "Запись на место",
  regEyebrow: "Запись",
  regLead:
    "Расскажите о ребёнке и о нужной группе. Академия предложит место или место в листе ожидания. Сейчас ничего не списывается.",
  breadcrumb: "Навигационная цепочка",
  whoFor: "Для кого запись?",
  myChild: "Мой ребёнок",
  myChildMeta: "Вы родитель или опекун",
  myself: "Я сам",
  myselfMeta: "Вам 18 лет или больше",
  aboutYou: "О вас",
  aboutChild: "О ребёнке",
  firstName: "Имя",
  birthYear: "Год рождения",
  chooseYear: "Выберите год",
  allSports: "Все виды спорта",
  allBranches: "Все филиалы",
  questionsH: "Несколько вопросов от академии",
  yes: "Да",
  no: "Нет",
  choose: "Выберите",
  beforeSend: "Перед отправкой",
  guardianTick: "Я родитель или законный опекун этого ребёнка.",
  readTerms: "Я прочитал(а) у академии",
  terms: "условия",
  refunds: "политику возврата",
  and: "и",
  priceNote:
    "{group} стоит {price}. Сейчас ничего не списывается: первый счёт придёт после того, как вы примете место.",
  waitNote:
    "{group} стоит {price}. В листе ожидания и до того, как вы примете место, ничего не списывается.",
  fullNotice:
    "В группе {group} мест нет. Отправьте эту форму, чтобы попасть в лист ожидания. Академия сообщит, когда освободится место.",
  joinWaiting: "Встать в лист ожидания",
  regNext1: "Академия прочитает форму, обычно в течение двух рабочих дней.",
  regNext2: "Вам предложат место в группе {group} или место в листе ожидания.",
  regNext2Any: "Вам предложат место или место в листе ожидания.",
  regNext3:
    "Когда вы примете место, придёт приглашение в приложение, чтобы завершить запись. Тогда же придёт первый счёт.",
  fee: "Оплата",
  feeFrom: "{price}, с первого занятия",
  trialDates: "Даты бесплатных пробных занятий",
  ageShort: "{name}, {age} лет",

  askTitle: "Задайте нам вопрос",
  emailOrMobile: "Почта или мобильный",
  yourQuestion: "Ваш вопрос",
  sendQuestion: "Отправить вопрос",
  eqDoneTitle: "Мы получили ваш вопрос",
  eqDoneBody: "{name} ответит в течение одного рабочего дня. Номер {ref}.",
  askAnother: "Задать ещё вопрос",
  regWidgetTitle: "Запись в {name}",
  joining: "Кто присоединяется",
};

export const FORMS: Record<SiteLocale, FormsStrings> = { en, ar, ru };
