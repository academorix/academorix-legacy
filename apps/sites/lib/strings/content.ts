import type { SiteLocale } from "@academorix/domain";

/*
 * Words the site's content says itself (sites revamp, w2-content-site): the gallery and its
 * lightbox, reviews, coaches, the photo hero and text pictures, the sport tiles, the sport and
 * branch filters (query parameters read on the server) and their "no match" state, and the
 * generated programme page's additions. Everything else is the academy's own words. Arabic and
 * Russian are drafts for the owner's native read. `{name}`-style placeholders are filled with
 * `fill` (lib/strings/frame.ts).
 */
export interface ContentStrings {
  /** Eyebrows over the sections (canvas SiteGallery, SiteCoaches, SiteHome, SiteAbout). */
  galleryEyebrow: string;
  coachesEyebrow: string;
  familiesEyebrow: string;
  sportsEyebrow: string;
  /** The sport tiles' heading on the home page. */
  chooseSport: string;
  /** The gallery's consent line under its head. */
  galleryNote: string;
  /** "24 photos", "1 photo". */
  photos: string;
  photo: string;
  /** A tile in the gallery: "Open photo 3: <alt>". */
  openPhoto: string;
  /** The lightbox: "Photo 8 of 24" and its controls. */
  photoOf: string;
  close: string;
  previous: string;
  next: string;
  /** Paging the gallery: "Showing 1 to 12 of 24", "Next 12 photos", "Previous photos". */
  showing: string;
  nextPhotos: string;
  previousPhotos: string;
  /** The band after the gallery. */
  takedownTitle: string;
  takedownBody: string;
  contactUs: string;
  privacy: string;
  /** The reviews' permission line. */
  reviewsNote: string;
  /** The coaches' count and their verified photo mark. */
  coachCount: string;
  coachCountOne: string;
  verifiedPhoto: string;
  /** A coach's official photo and drawn character, named for screen readers. */
  photoOfName: string;
  drawnCharacter: string;
  /** Filters. */
  branch: string;
  allBranches: string;
  filters: string;
  clearFilters: string;
  /** "No tennis at Al Ain Football Centre", "No tennis", "Nothing at Al Ain". */
  noSportAt: string;
  noSport: string;
  nothingAt: string;
  /** What the "no match" state suggests: "Tennis runs at Downtown Sports Park." */
  runsAt: string;
  /** "Tennis runs at Downtown Sports Park on Tuesday and Thursday." */
  runsAtOn: string;
  /** "9 programmes in 4 sports", "1 programme", "3 programmes". */
  programmesIn: string;
  programmes: string;
  programmeOne: string;
  sportsCount: string;
  /** A sport tile's line: "Ages 4 to 12 · 2 branches". */
  branchesCount: string;
  /** "Week of Saturday 14 November · 19 sessions". */
  weekOf: string;
  sessions: string;
  sessionOne: string;
  /** The generated programme page. */
  bookTrial: string;
  nextTrials: string;
  nextTrialsNote: string;
  where: string;
  when: string;
  /** The waiting list wording of a full group. */
  fullNote: string;
  /** A full group with a waiting list (the academy's register link takes the request). */
  fullWaitNote: string;
  joinWaitlist: string;
  /** The same group at another branch: "Same group at Al Ain". */
  sameGroupAt: string;
  /** A group taken off the website (canvas SiteGenStates). */
  removedTitle: string;
  removedBody: string;
  seeAllProgrammes: string;
  /** The programme page's bands (canvas SiteProgrammeP1, P2). */
  groupCoaches: string;
  timetableEyebrow: string;
  trainingTimes: string;
  timesCaption: string;
  day: string;
  time: string;
  timeRange: string;
  feesEyebrow: string;
  whatItCosts: string;
  cadenceTitle: { monthly: string; termly: string; annual: string };
  reviewsEyebrow: string;
  familiesSay: string;
  quotesNote: string;
  ctaTitle: string;
  /** The CTA band's line on a generated page. */
  ctaBody: string;
  /** A branches list with no place on the map yet (canvas SiteGenStates). */
  mapLater: string;
  /** A coach card's qualifications list (its accessible name). */
  qualifications: string;
  /** The generated branch page (canvas SiteBranch P1 and P2). */
  sportsForAges: string;
  sportsOnly: string;
  daysSpan: string;
  fromFee: string;
  nextTrial: string;
  trialAt: string;
  bookHere: string;
  branchGroups: string;
  weeklyTimes: string;
  weekStartsOn: string;
  sessionsLast: string;
  sessionsLastOne: string;
  group: string;
  weeklyAt: string;
  trialsEyebrow: string;
  trialsHere: string;
  contactEyebrow: string;
  visitOrCall: string;
  aboutBranch: string;
  programmesEyebrow: string;
}

export const CONTENT: Record<SiteLocale, ContentStrings> = {
  en: {
    galleryEyebrow: "Gallery",
    coachesEyebrow: "Coaches",
    familiesEyebrow: "Families",
    sportsEyebrow: "Sports",
    chooseSport: "Choose a sport",
    galleryNote:
      "Every picture is checked before it goes up. It shows no people, or only children whose families said yes to photos on this website.",
    photos: "{count} photos",
    photo: "1 photo",
    openPhoto: "Open photo {n}: {alt}",
    photoOf: "Photo {n} of {count}",
    close: "Close",
    previous: "Previous",
    next: "Next",
    showing: "Showing {from} to {to} of {count}",
    nextPhotos: "Next {count} photos",
    previousPhotos: "Previous photos",
    takedownTitle: "Want a photo taken down?",
    takedownBody:
      "Tell us and it comes off this website within the hour. If you change your mind about photos in the family app, the same happens on its own.",
    contactUs: "Contact us",
    privacy: "Privacy policy",
    reviewsNote: "Shared with each parent's written permission.",
    coachCount: "{count} coaches",
    coachCountOne: "1 coach",
    verifiedPhoto: "Verified staff photo",
    photoOfName: "Photo of {name}",
    drawnCharacter: "Drawn character for {name}",
    branch: "Branch",
    allBranches: "All branches",
    filters: "Filters",
    clearFilters: "Clear filters",
    noSportAt: "No {sport} at {branch}",
    noSport: "No {sport} right now",
    nothingAt: "Nothing at {branch} right now",
    runsAt: "{sport} runs at {branches}.",
    runsAtOn: "{sport} runs at {branches} on {days}.",
    programmesIn: "{programmes} in {sports}",
    programmes: "{count} programmes",
    programmeOne: "1 programme",
    sportsCount: "{count} sports",
    branchesCount: "{count} branches",
    weekOf: "Week of {date} · {sessions}",
    sessions: "{count} sessions",
    sessionOne: "1 session",
    bookTrial: "Book a free trial",
    nextTrials: "Next free trials",
    nextTrialsNote: "Pick a date. We confirm within one working day.",
    where: "Where",
    when: "When",
    fullNote: "This term is full. Ask us about the next free place.",
    fullWaitNote:
      "This term is full. Join the waiting list and we offer the next free place, in order.",
    joinWaitlist: "Join the waiting list",
    sameGroupAt: "Same group at {branch}",
    removedTitle: "This group isn't on the website any more",
    removedBody:
      "It may have moved to a new name or a new term. Every group we run is on the programmes page.",
    seeAllProgrammes: "See all programmes",
    groupCoaches: "Who coaches this group",
    timetableEyebrow: "Timetable",
    trainingTimes: "Training times",
    timesCaption: "Training times for {name}",
    day: "Day",
    time: "Time",
    timeRange: "{start} to {end}",
    feesEyebrow: "Fees",
    whatItCosts: "What it costs",
    cadenceTitle: { monthly: "Monthly", termly: "Term", annual: "Year" },
    reviewsEyebrow: "Reviews",
    familiesSay: "What families say",
    quotesNote: "Quotes shared with each family's permission.",
    ctaTitle: "Ready for a first session?",
    ctaBody: "The first session is free.",
    mapLater: "The map shows once a branch has a location.",
    qualifications: "Qualifications",
    sportsForAges: "{sports} for ages {min} to {max}.",
    sportsOnly: "{sports}.",
    daysSpan: "{from} to {to}",
    fromFee: "From {fee}.",
    nextTrial: "Next free trial",
    trialAt: "{date}, {time}",
    bookHere: "Book a free trial here",
    branchGroups: "Groups at this branch",
    weeklyTimes: "Training times each week",
    weekStartsOn: "Week starts {day}.",
    sessionsLast: "Sessions last {min} to {max} minutes.",
    sessionsLastOne: "Sessions last {min} minutes.",
    group: "Group",
    weeklyAt: "Training times each week at {branch}",
    trialsEyebrow: "Trials",
    trialsHere: "Next free trials here",
    contactEyebrow: "Contact",
    visitOrCall: "Visit or call",
    aboutBranch: "About this branch",
    programmesEyebrow: "Programmes",
  },
  ar: {
    galleryEyebrow: "معرض الصور",
    coachesEyebrow: "المدربون",
    familiesEyebrow: "العائلات",
    sportsEyebrow: "الرياضات",
    chooseSport: "اختر رياضة",
    galleryNote:
      "نراجع كل صورة قبل نشرها. لا تظهر فيها أي أشخاص، أو تظهر فقط أطفال وافقت عائلاتهم على نشر صورهم في هذا الموقع.",
    photos: "{count} صورة",
    photo: "صورة واحدة",
    openPhoto: "افتح الصورة {n}: {alt}",
    photoOf: "الصورة {n} من {count}",
    close: "إغلاق",
    previous: "السابقة",
    next: "التالية",
    showing: "عرض {from} إلى {to} من {count}",
    nextPhotos: "الصور الـ{count} التالية",
    previousPhotos: "الصور السابقة",
    takedownTitle: "هل تريد حذف صورة؟",
    takedownBody:
      "أخبرنا وسنحذفها من هذا الموقع خلال ساعة. وإذا غيّرت رأيك بشأن الصور في تطبيق العائلة، تُحذف تلقائيًا.",
    contactUs: "تواصلوا معنا",
    privacy: "سياسة الخصوصية",
    reviewsNote: "تُنشر بإذن كتابي من كل وليّ أمر.",
    coachCount: "{count} مدربين",
    coachCountOne: "مدرب واحد",
    verifiedPhoto: "صورة موظف موثّقة",
    photoOfName: "صورة {name}",
    drawnCharacter: "شخصية مرسومة تمثّل {name}",
    branch: "الفرع",
    allBranches: "كل الفروع",
    filters: "عوامل التصفية",
    clearFilters: "إزالة عوامل التصفية",
    noSportAt: "لا توجد حصص {sport} في {branch}",
    noSport: "لا توجد حصص {sport} حاليًا",
    nothingAt: "لا توجد حصص في {branch} حاليًا",
    runsAt: "تُقام حصص {sport} في {branches}.",
    runsAtOn: "تُقام حصص {sport} في {branches} أيام {days}.",
    programmesIn: "{programmes} في {sports}",
    programmes: "{count} برامج",
    programmeOne: "برنامج واحد",
    sportsCount: "{count} رياضات",
    branchesCount: "{count} فروع",
    weekOf: "أسبوع {date} · {sessions}",
    sessions: "{count} حصص",
    sessionOne: "حصة واحدة",
    bookTrial: "احجز حصة تجريبية مجانية",
    nextTrials: "الحصص التجريبية المجانية القادمة",
    nextTrialsNote: "اختر موعدًا، وسنؤكد حجزك خلال يوم عمل واحد.",
    where: "المكان",
    when: "المواعيد",
    fullNote: "اكتملت المقاعد في هذا الفصل. اسألونا عن أول مقعد يتوفر.",
    fullWaitNote:
      "اكتملت المقاعد في هذا الفصل. سجّلوا في قائمة الانتظار وسنعرض عليكم أول مقعد يتوفر، حسب الترتيب.",
    joinWaitlist: "التسجيل في قائمة الانتظار",
    sameGroupAt: "المجموعة نفسها في {branch}",
    removedTitle: "لم تعد هذه المجموعة على الموقع",
    removedBody:
      "ربما انتقلت إلى اسم جديد أو فصل جديد. كل المجموعات التي ندرّبها موجودة في صفحة البرامج.",
    seeAllProgrammes: "عرض كل البرامج",
    groupCoaches: "من يدرّب هذه المجموعة",
    timetableEyebrow: "الجدول",
    trainingTimes: "مواعيد التدريب",
    timesCaption: "مواعيد تدريب {name}",
    day: "اليوم",
    time: "الوقت",
    timeRange: "من {start} إلى {end}",
    feesEyebrow: "الرسوم",
    whatItCosts: "كم تكلّف",
    cadenceTitle: { monthly: "شهري", termly: "فصلي", annual: "سنوي" },
    reviewsEyebrow: "آراء",
    familiesSay: "ماذا تقول العائلات",
    quotesNote: "تُنشر الآراء بإذن من كل عائلة.",
    ctaTitle: "هل أنتم مستعدون لأول حصة؟",
    ctaBody: "الحصة الأولى مجانية.",
    mapLater: "تظهر الخريطة عندما يُحدَّد موقع الفرع.",
    qualifications: "المؤهلات",
    sportsForAges: "{sports} للأعمار من {min} إلى {max}.",
    sportsOnly: "{sports}.",
    daysSpan: "من {from} إلى {to}",
    fromFee: "ابتداءً من {fee}.",
    nextTrial: "الحصة التجريبية المجانية القادمة",
    trialAt: "{date}، {time}",
    bookHere: "احجز حصة تجريبية مجانية هنا",
    branchGroups: "المجموعات في هذا الفرع",
    weeklyTimes: "مواعيد التدريب كل أسبوع",
    weekStartsOn: "يبدأ الأسبوع يوم {day}.",
    sessionsLast: "تستمر الحصة من {min} إلى {max} دقيقة.",
    sessionsLastOne: "تستمر الحصة {min} دقيقة.",
    group: "المجموعة",
    weeklyAt: "مواعيد التدريب كل أسبوع في {branch}",
    trialsEyebrow: "الحصص التجريبية",
    trialsHere: "الحصص التجريبية المجانية القادمة هنا",
    contactEyebrow: "تواصل معنا",
    visitOrCall: "زورونا أو اتصلوا بنا",
    aboutBranch: "عن هذا الفرع",
    programmesEyebrow: "البرامج",
  },
  ru: {
    galleryEyebrow: "Галерея",
    coachesEyebrow: "Тренеры",
    familiesEyebrow: "Семьи",
    sportsEyebrow: "Виды спорта",
    chooseSport: "Выберите вид спорта",
    galleryNote:
      "Каждую фотографию мы проверяем перед публикацией. На ней нет людей или есть только дети, чьи семьи разрешили публиковать их фото на этом сайте.",
    photos: "Фотографий: {count}",
    photo: "1 фотография",
    openPhoto: "Открыть фото {n}: {alt}",
    photoOf: "Фото {n} из {count}",
    close: "Закрыть",
    previous: "Назад",
    next: "Дальше",
    showing: "Показаны {from}–{to} из {count}",
    nextPhotos: "Следующие фото: {count}",
    previousPhotos: "Предыдущие фото",
    takedownTitle: "Хотите убрать фотографию?",
    takedownBody:
      "Напишите нам, и мы уберём её с сайта в течение часа. Если вы передумаете насчёт фото в семейном приложении, это произойдёт само.",
    contactUs: "Связаться с нами",
    privacy: "Политика конфиденциальности",
    reviewsNote: "Публикуем с письменного согласия каждого родителя.",
    coachCount: "Тренеров: {count}",
    coachCountOne: "1 тренер",
    verifiedPhoto: "Проверенное фото сотрудника",
    photoOfName: "Фото: {name}",
    drawnCharacter: "Нарисованный персонаж: {name}",
    branch: "Филиал",
    allBranches: "Все филиалы",
    filters: "Фильтры",
    clearFilters: "Сбросить фильтры",
    noSportAt: "Нет занятий ({sport}) в филиале {branch}",
    noSport: "Сейчас нет занятий ({sport})",
    nothingAt: "Сейчас нет занятий в филиале {branch}",
    runsAt: "{sport}: занятия проходят в филиале {branches}.",
    runsAtOn: "{sport}: занятия проходят в филиале {branches}, дни: {days}.",
    programmesIn: "{programmes}, {sports}",
    programmes: "Программ: {count}",
    programmeOne: "1 программа",
    sportsCount: "видов спорта: {count}",
    branchesCount: "Филиалов: {count}",
    weekOf: "Неделя с {date} · {sessions}",
    sessions: "занятий: {count}",
    sessionOne: "1 занятие",
    bookTrial: "Записаться на бесплатное занятие",
    nextTrials: "Ближайшие бесплатные занятия",
    nextTrialsNote: "Выберите дату. Мы подтвердим запись в течение рабочего дня.",
    where: "Где",
    when: "Когда",
    fullNote: "В этой четверти мест нет. Спросите нас о ближайшем свободном месте.",
    fullWaitNote:
      "В этой четверти мест нет. Запишитесь в лист ожидания, и мы предложим ближайшее свободное место по очереди.",
    joinWaitlist: "Записаться в лист ожидания",
    sameGroupAt: "Такая же группа: {branch}",
    removedTitle: "Этой группы больше нет на сайте",
    removedBody:
      "Возможно, у неё новое название или новая четверть. Все наши группы есть на странице программ.",
    seeAllProgrammes: "Все программы",
    groupCoaches: "Кто тренирует эту группу",
    timetableEyebrow: "Расписание",
    trainingTimes: "Время тренировок",
    timesCaption: "Время тренировок: {name}",
    day: "День",
    time: "Время",
    timeRange: "с {start} до {end}",
    feesEyebrow: "Стоимость",
    whatItCosts: "Сколько это стоит",
    cadenceTitle: { monthly: "Помесячно", termly: "За четверть", annual: "За год" },
    reviewsEyebrow: "Отзывы",
    familiesSay: "Что говорят семьи",
    quotesNote: "Отзывы опубликованы с разрешения каждой семьи.",
    ctaTitle: "Готовы к первому занятию?",
    ctaBody: "Первое занятие бесплатное.",
    mapLater: "Карта появится, когда у филиала будет указано местоположение.",
    qualifications: "Квалификация",
    sportsForAges: "{sports} для детей от {min} до {max} лет.",
    sportsOnly: "{sports}.",
    daysSpan: "{from} – {to}",
    fromFee: "От {fee}.",
    nextTrial: "Ближайшее бесплатное пробное занятие",
    trialAt: "{date}, {time}",
    bookHere: "Записаться на бесплатное пробное занятие здесь",
    branchGroups: "Группы в этом филиале",
    weeklyTimes: "Расписание тренировок на неделю",
    weekStartsOn: "Неделя начинается: {day}.",
    sessionsLast: "Занятие длится от {min} до {max} минут.",
    sessionsLastOne: "Занятие длится {min} минут.",
    group: "Группа",
    weeklyAt: "Расписание тренировок на неделю в филиале {branch}",
    trialsEyebrow: "Пробные занятия",
    trialsHere: "Ближайшие бесплатные пробные занятия здесь",
    contactEyebrow: "Контакты",
    visitOrCall: "Приходите или позвоните",
    aboutBranch: "Об этом филиале",
    programmesEyebrow: "Программы",
  },
};
