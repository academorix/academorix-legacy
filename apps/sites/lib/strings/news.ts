import type { SiteLocale, SiteNewsTopicWord } from "@academorix/domain";

/*
 * Words the site's news says itself (sites revamp, w3-news; canvas SiteNews, SiteNewsPost,
 * SiteNewsMore): the /news page, a post's page, the news section and their empty states. The
 * posts are the academy's own words. Arabic and Russian are drafts for the owner's native read.
 * `{name}`-style placeholders are filled with `fill` (lib/strings/frame.ts).
 */
export interface NewsStrings {
  eyebrow: string;
  /** The /news page's head when the academy wrote none: "News from the academy". */
  title: string;
  /** "Camps, results and changes to times, from {academy}." */
  lead: string;
  filterLabel: string;
  topic: string;
  allNews: string;
  /** "18 posts", "1 post". */
  posts: string;
  post: string;
  readPost: string;
  latestEyebrow: string;
  moreNews: string;
  loadMore: string;
  /** "3 min read". */
  readMinutes: string;
  photoOf: string;
  verifiedPhoto: string;
  drawnCharacter: string;
  crumbs: string;
  home: string;
  share: string;
  copyLink: string;
  copied: string;
  email: string;
  keepReadingEyebrow: string;
  keepReading: string;
  emptyTitle: string;
  emptyBody: string;
  emptyLink: string;
  /** A topic filter with no post. */
  noMatch: string;
  /** The Home section's way to every post. */
  seeAll: string;
  /** The brand band under the /news list: "Ready for a first session?" */
  ctaTitle: string;
  ctaBody: string;
  bookTrial: string;
  /** "Read the post: {title}" for a card's accessible name where the title is not in the link. */
  topics: Record<SiteNewsTopicWord, string>;
}

export const NEWS: Record<SiteLocale, NewsStrings> = {
  en: {
    eyebrow: "News",
    title: "News from the academy",
    lead: "Camps, results and changes to times, from {academy}.",
    filterLabel: "Filter news by topic",
    topic: "Topic",
    allNews: "All news",
    posts: "{count} posts",
    post: "1 post",
    readPost: "Read the post",
    latestEyebrow: "Latest",
    moreNews: "More news",
    loadMore: "Load more posts",
    readMinutes: "{count} min read",
    photoOf: "Photo of {name}",
    verifiedPhoto: "Verified staff photo",
    drawnCharacter: "Drawing for {name}",
    crumbs: "You are here",
    home: "Home",
    share: "Share this post",
    copyLink: "Copy link",
    copied: "Link copied",
    email: "Email",
    keepReadingEyebrow: "More news",
    keepReading: "Keep reading",
    emptyTitle: "No news yet",
    emptyBody: "Camps, results and changes to times are posted here first.",
    emptyLink: "See camps and events",
    noMatch: "No posts on this topic yet.",
    seeAll: "All news",
    ctaTitle: "Ready for a first session?",
    ctaBody: "The first session is free.",
    bookTrial: "Book a free trial",
    topics: { academy: "Academy", camps: "Camps", results: "Results", events: "Events" },
  },
  ar: {
    eyebrow: "الأخبار",
    title: "أخبار المدرسة",
    lead: "المعسكرات والنتائج وتغييرات المواعيد من {academy}.",
    filterLabel: "تصفية الأخبار حسب الموضوع",
    topic: "الموضوع",
    allNews: "كل الأخبار",
    posts: "{count} منشورًا",
    post: "منشور واحد",
    readPost: "اقرأ المنشور",
    latestEyebrow: "الأحدث",
    moreNews: "مزيد من الأخبار",
    loadMore: "عرض مزيد من المنشورات",
    readMinutes: "قراءة في {count} دقائق",
    photoOf: "صورة {name}",
    verifiedPhoto: "صورة موظف موثقة",
    drawnCharacter: "رسم يمثل {name}",
    crumbs: "أنت هنا",
    home: "الرئيسية",
    share: "شارك هذا المنشور",
    copyLink: "نسخ الرابط",
    copied: "تم نسخ الرابط",
    email: "البريد الإلكتروني",
    keepReadingEyebrow: "مزيد من الأخبار",
    keepReading: "تابع القراءة",
    emptyTitle: "لا توجد أخبار بعد",
    emptyBody: "ننشر هنا أولًا أخبار المعسكرات والنتائج وتغييرات المواعيد.",
    emptyLink: "اطلع على المعسكرات والفعاليات",
    noMatch: "لا توجد منشورات في هذا الموضوع بعد.",
    seeAll: "كل الأخبار",
    ctaTitle: "هل أنتم مستعدون لأول حصة؟",
    ctaBody: "الحصة الأولى مجانية.",
    bookTrial: "احجز حصة تجريبية مجانية",
    topics: { academy: "المدرسة", camps: "المعسكرات", results: "النتائج", events: "الفعاليات" },
  },
  ru: {
    eyebrow: "Новости",
    title: "Новости академии",
    lead: "Лагеря, результаты и изменения в расписании от {academy}.",
    filterLabel: "Фильтр новостей по теме",
    topic: "Тема",
    allNews: "Все новости",
    posts: "Публикаций: {count}",
    post: "1 публикация",
    readPost: "Читать публикацию",
    latestEyebrow: "Последние",
    moreNews: "Другие новости",
    loadMore: "Показать ещё",
    readMinutes: "{count} мин чтения",
    photoOf: "Фото: {name}",
    verifiedPhoto: "Проверенное фото сотрудника",
    drawnCharacter: "Рисунок: {name}",
    crumbs: "Вы здесь",
    home: "Главная",
    share: "Поделиться публикацией",
    copyLink: "Скопировать ссылку",
    copied: "Ссылка скопирована",
    email: "Эл. почта",
    keepReadingEyebrow: "Другие новости",
    keepReading: "Читайте также",
    emptyTitle: "Новостей пока нет",
    emptyBody: "Здесь первыми появляются новости о лагерях, результатах и изменениях в расписании.",
    emptyLink: "Лагеря и мероприятия",
    noMatch: "По этой теме пока нет публикаций.",
    seeAll: "Все новости",
    ctaTitle: "Готовы к первому занятию?",
    ctaBody: "Первое занятие бесплатное.",
    bookTrial: "Записаться на бесплатное занятие",
    topics: { academy: "Академия", camps: "Лагеря", results: "Результаты", events: "Мероприятия" },
  },
};
