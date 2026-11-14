import type { SiteLocale } from "@academorix/domain";

/*
 * Words the revamped site frame says itself (header, phone menu, footer, states), beside the
 * older `LABELS` (lib/labels.ts) and `V2_LABELS` (lib/v2-labels.ts) which it keeps using. Arabic and
 * Russian are drafts for the owner's native read. Each build area keeps its own strings file in
 * this folder (pages, booking, widgets, trust), so no two builders edit one file.
 */
export interface FrameStrings {
  homeOf: string;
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
}

export const FRAME: Record<SiteLocale, FrameStrings> = {
  en: {
    homeOf: "{name}, home",
    closeMenu: "Close menu",
    explore: "Explore",
    getInTouch: "Get in touch",
    policies: "Policies",
    copyright: "© {year} {name}",
    poweredBy: "Powered by",
    pages: "Pages",
    language: "Language",
  },
  ar: {
    homeOf: "{name}، الصفحة الرئيسية",
    closeMenu: "إغلاق القائمة",
    explore: "تصفّح",
    getInTouch: "تواصل معنا",
    policies: "السياسات",
    copyright: "© {year} {name}",
    poweredBy: "بدعم من",
    pages: "الصفحات",
    language: "اللغة",
  },
  ru: {
    homeOf: "{name}, главная",
    closeMenu: "Закрыть меню",
    explore: "Разделы",
    getInTouch: "Связаться",
    policies: "Документы",
    copyright: "© {year} {name}",
    poweredBy: "Работает на",
    pages: "Страницы",
    language: "Язык",
  },
};

/** `{key}` placeholders filled from `vars`. */
export const fill = (s: string, vars: Record<string, string | number>): string =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
