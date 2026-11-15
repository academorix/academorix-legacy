import type { SiteLocale } from "@academorix/domain";

/*
 * Words the revamped site frame says itself (header, phone menu, footer, states), beside the
 * older `LABELS` (lib/labels.ts) and `V2_LABELS` (lib/v2-labels.ts) which it keeps using. Arabic and
 * Russian are drafts for the owner's native read. Each build area keeps its own strings file in
 * this folder (pages, booking, widgets, trust), so no two builders edit one file.
 */
export interface FrameStrings {
  homeOf: string;
  /** The phone menu's close button (its accessible name is `closeMenu`). */
  close: string;
  closeMenu: string;
  explore: string;
  getInTouch: string;
  policies: string;
  /** "© {year} {name}" */
  copyright: string;
  poweredBy: string;
  /** The phone menu's group headings. */
  pages: string;
  language: string;
  /** The branch switcher (two or more branches): its end words and its accessible name. */
  changeBranch: string;
  branchIs: string;
  /** The phone's sticky booking bar (canvas SiteHomePhone): the first line, then the next date. */
  stickyTitle: string;
  /** "Next: {date}, {time}" */
  stickyNext: string;
}

export const FRAME: Record<SiteLocale, FrameStrings> = {
  en: {
    homeOf: "{name}, home",
    close: "Close",
    closeMenu: "Close menu",
    explore: "Explore",
    getInTouch: "Get in touch",
    policies: "Policies",
    copyright: "© {year} {name}",
    poweredBy: "Powered by",
    pages: "Pages",
    language: "Language",
    changeBranch: "Change branch",
    branchIs: "Branch: {name}. Change branch",
    stickyTitle: "First session free",
    stickyNext: "Next: {date}, {time}",
  },
  ar: {
    homeOf: "{name}، الصفحة الرئيسية",
    close: "إغلاق",
    closeMenu: "إغلاق القائمة",
    explore: "تصفّح",
    getInTouch: "تواصل معنا",
    policies: "السياسات",
    copyright: "© {year} {name}",
    poweredBy: "بدعم من",
    pages: "الصفحات",
    language: "اللغة",
    changeBranch: "تغيير الفرع",
    branchIs: "الفرع: {name}. تغيير الفرع",
    stickyTitle: "الحصة الأولى مجانية",
    stickyNext: "التالية: {date} {time}",
  },
  ru: {
    homeOf: "{name}, главная",
    close: "Закрыть",
    closeMenu: "Закрыть меню",
    explore: "Разделы",
    getInTouch: "Связаться",
    policies: "Документы",
    copyright: "© {year} {name}",
    poweredBy: "Работает на",
    pages: "Страницы",
    language: "Язык",
    changeBranch: "Сменить филиал",
    branchIs: "Филиал: {name}. Сменить филиал",
    stickyTitle: "Первое занятие бесплатно",
    stickyNext: "Ближайшее: {date}, {time}",
  },
};

/** `{key}` placeholders filled from `vars`. */
export const fill = (s: string, vars: Record<string, string | number>): string =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
