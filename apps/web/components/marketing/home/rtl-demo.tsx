"use client";

import { cn } from "@heroui/styles";
import { useState } from "react";

import type { RtlDemoSection } from "@/lib/marketing/content";

import { Phone } from "../phone";
import { useSiteCopy } from "@/components/site/site-copy";
import { useTx } from "@/components/site/use-tx";

type Lang = "en" | "ar" | "ru";

const T = {
  en: {
    family: "Family",
    hi: "Hi, Mariam",
    kids: [
      {
        name: "Omar",
        what: "Football · Match",
        when: "Sat 09:00 · Pitch 1",
        tab: "bg-programme-team",
      },
      {
        name: "Lina",
        what: "Swimming · Training",
        when: "Tue 16:00 · Pool A",
        tab: "bg-programme-aquatic",
      },
    ],
    going: "Going",
    cant: "Can’t make it",
    due: "Invoice due Fri",
    amount: "AED 546",
    pay: "Pay now",
    tabs: ["Home", "Schedule", "Payments", "Me"],
  },
  ar: {
    family: "العائلة",
    hi: "مرحبًا، مريم",
    kids: [
      {
        name: "عمر",
        what: "كرة القدم · مباراة",
        when: "السبت 09:00 · الملعب 1",
        tab: "bg-programme-team",
      },
      {
        name: "لينا",
        what: "السباحة · تدريب",
        when: "الثلاثاء 16:00 · المسبح أ",
        tab: "bg-programme-aquatic",
      },
    ],
    going: "سأحضر",
    cant: "لا أستطيع الحضور",
    due: "فاتورة مستحقة يوم الجمعة",
    amount: "546 د.إ",
    pay: "ادفع الآن",
    tabs: ["الرئيسية", "الجدول", "المدفوعات", "حسابي"],
  },
  ru: {
    family: "Семья",
    hi: "Здравствуйте, Мариам",
    kids: [
      {
        name: "Омар",
        what: "Футбол · Матч",
        when: "Сб 09:00 · Поле 1",
        tab: "bg-programme-team",
      },
      {
        name: "Лина",
        what: "Плавание · Тренировка",
        when: "Вт 16:00 · Бассейн A",
        tab: "bg-programme-aquatic",
      },
    ],
    going: "Приду",
    cant: "Не смогу",
    due: "Счёт к оплате до пятницы",
    amount: "546 AED",
    pay: "Оплатить",
    tabs: ["Главная", "Расписание", "Платежи", "Профиль"],
  },
} as const;

/** The left-to-right side of the switch: the page's language on /ru, English elsewhere. */
const LTR_NAME: Record<"en" | "ru", string> = { en: "English", ru: "Русский" };

/** LTR ⇄ AR toggle on a family-screen mockup: the whole layout mirrors, not just the text. */
export function RtlDemo({ section }: { section: RtlDemoSection }) {
  const tx = useTx();
  const { locale } = useSiteCopy();
  const ltr = locale === "ru" ? "ru" : "en";
  // Opens in the page's own language (Arabic on /ar); the point is the switch.
  const [lang, setLang] = useState<Lang>(locale === "ar" ? "ar" : ltr);
  const t = T[lang];
  const card = "rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)";
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1fr_auto]">
      <div className="flex flex-col gap-6">
        <div
          aria-label={tx("Mockup language")}
          className="inline-flex self-start rounded-(--radius) bg-surface-secondary p-1"
          role="group"
        >
          {([ltr, "ar"] as const).map((l) => (
            <button
              key={l}
              aria-pressed={lang === l}
              className={cn(
                "h-10 min-w-24 rounded-[3px] px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                lang === l
                  ? "bg-background shadow-(--surface-shadow)"
                  : "text-muted hover:text-foreground",
              )}
              lang={l}
              type="button"
              onClick={() => setLang(l)}
            >
              {l === "ar" ? "العربية" : LTR_NAME[l]}
            </button>
          ))}
        </div>
        <ul className="flex flex-col gap-3">
          {section.points.map((p) => (
            <li key={p} className="flex gap-3">
              <span
                aria-hidden
                className="mt-2.5 h-1 w-3 shrink-0 bg-mark [transform:skewX(var(--lean))]"
              />
              <span className="type-body-lg">{p}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex justify-center">
        <Phone
          className="rotate-[2deg] motion-reduce:rotate-0 max-[400px]:w-[240px]"
          label={
            lang === "ar"
              ? tx("Family home screen in Arabic, laid out right to left")
              : lang === "ru"
                ? tx("Family home screen in Russian")
                : tx("Family home screen in English")
          }
        >
          <div
            className="flex flex-1 flex-col gap-3"
            dir={lang === "ar" ? "rtl" : "ltr"}
            lang={lang}
            style={lang === "ar" ? { fontFamily: "var(--font-arabic)" } : undefined}
          >
            <p className="type-label text-muted">{t.family}</p>
            <p className={cn("text-[24px] font-black", lang !== "ar" && "type-title italic")}>
              {t.hi}
            </p>
            {t.kids.map((c) => (
              <div key={c.name} className={cn(card, "relative ps-4")}>
                <span className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[6px]", c.tab)} />
                <p className="text-[13px] font-semibold">{c.name}</p>
                <p className="text-[11px] text-muted">
                  {c.what} · <bdi>{c.when}</bdi>
                </p>
                <div className="mt-2 flex gap-2 text-[11px] font-semibold">
                  <span className="flex h-7 flex-1 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
                    {t.going}
                  </span>
                  <span className="flex h-7 flex-1 items-center justify-center rounded-(--radius) bg-default">
                    {t.cant}
                  </span>
                </div>
              </div>
            ))}
            <div className="flex items-center justify-between rounded-[6px] bg-warning-soft p-3 text-warning-soft-foreground">
              <div>
                <p className="text-[12px] font-semibold">{t.due}</p>
                <p className="type-data text-[13px]">
                  <bdi>{t.amount}</bdi>
                </p>
              </div>
              <span className="text-[12px] font-semibold underline underline-offset-2">
                {t.pay}
              </span>
            </div>
            <div className="mt-auto flex justify-between border-t border-separator pt-2 text-[10px] font-semibold">
              {t.tabs.map((i, idx) => (
                <span
                  key={i}
                  className={cn(
                    "flex flex-1 flex-col items-center gap-1",
                    idx === 0 ? "text-foreground" : "text-muted",
                  )}
                >
                  <span className={cn("h-1 w-6", idx === 0 ? "bg-mark" : "bg-transparent")} />
                  {i}
                </span>
              ))}
            </div>
          </div>
        </Phone>
      </div>
    </div>
  );
}
