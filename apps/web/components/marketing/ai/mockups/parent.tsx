"use client";

import { cn } from "@heroui/styles";
import { useState, type ReactNode } from "react";

import type { IconKey } from "@/lib/marketing/content";

import { Badge } from "../../badge";
import { Icon } from "../../icon";
import { cardCls } from "../../sections/shell";

type Lang = "en" | "ar";

interface Digest {
  title: string;
  child: string;
  week: string;
  badge: string;
  attendanceLabel: string;
  attendance: string;
  progressLabel: string;
  progress: string;
  notesLabel: string;
  notes: string;
  upcomingLabel: string;
  upcoming: string[];
  paymentsLabel: string;
  payments: string;
  basedOnLabel: string;
  basedOn: string;
}

const DIGEST: Record<Lang, Digest> = {
  en: {
    title: "Weekly digest",
    child: "Maya",
    week: "22–28 September",
    badge: "Coming soon",
    attendanceLabel: "Attendance",
    attendance: "3 of 3 sessions",
    progressLabel: "Progress",
    progress: "Backstroke kick: up from 2 to 3 of 5",
    notesLabel: "Coach notes, summarised",
    notes: "Coach Hana says Maya's kick is steadier and she's ready to try 25 m without a float.",
    upcomingLabel: "Next week",
    upcoming: ["Tuesday 17:00 · Swim squad", "Thursday 17:00 · Swim squad"],
    paymentsLabel: "Payments due",
    payments: "October fees, AED 450, due 1 October",
    basedOnLabel: "Based on:",
    basedOn: "3 check-ins, 1 assessment and 2 coach notes this week.",
  },
  ar: {
    title: "الملخص الأسبوعي",
    child: "مايا",
    week: "22–28 سبتمبر",
    badge: "قريبًا",
    attendanceLabel: "الحضور",
    attendance: "3 من 3 حصص",
    progressLabel: "التقدّم",
    progress: "ضربات الرجلين في سباحة الظهر: تحسّنت من 2 إلى 3 من 5",
    notesLabel: "ملخص ملاحظات المدرب",
    notes:
      "تقول المدربة هناء إن ضربات مايا أصبحت أكثر ثباتًا، وإنها مستعدة لتجربة 25 مترًا دون عوّامة.",
    upcomingLabel: "الأسبوع القادم",
    upcoming: ["الثلاثاء 17:00 · فريق السباحة", "الخميس 17:00 · فريق السباحة"],
    paymentsLabel: "المدفوعات المستحقة",
    payments: "رسوم أكتوبر، 450 درهمًا، تستحق في 1 أكتوبر",
    basedOnLabel: "بناءً على:",
    basedOn: "3 تسجيلات حضور، وتقييم واحد، وملاحظتين من المدربة هذا الأسبوع.",
  },
};

function Row({
  icon,
  label,
  children,
}: {
  icon: IconKey;
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3 border-t border-separator pt-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-(--radius) bg-default">
        <Icon className="size-4" name={icon} />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <p className="text-xs font-semibold text-muted">{label}</p>
        <div className="text-sm">{children}</div>
      </div>
    </div>
  );
}

/** Parent summarizer preview: one weekly digest per child, switchable between English and Arabic (RTL). */
export function ParentMockup() {
  const [lang, setLang] = useState<Lang>("en");
  const d = DIGEST[lang];
  return (
    <div className="flex w-full flex-col gap-3">
      <div
        aria-label="Digest language"
        className="flex gap-1 self-start rounded-[6px] bg-default p-1"
        role="group"
      >
        {(
          [
            ["en", "English", "en"],
            ["ar", "العربية", "ar"],
          ] as const
        ).map(([k, label, l]) => (
          <button
            key={k}
            aria-pressed={lang === k}
            className={cn(
              "rounded-(--radius) px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              lang === k
                ? "bg-surface shadow-(--surface-shadow)"
                : "text-muted hover:text-foreground",
            )}
            lang={l}
            type="button"
            onClick={() => setLang(k)}
          >
            {label}
          </button>
        ))}
      </div>

      <article
        aria-live="polite"
        className={cn(cardCls, "mx-auto flex w-full max-w-md flex-col gap-3 p-4 sm:p-5")}
        dir={lang === "ar" ? "rtl" : "ltr"}
        lang={lang}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              aria-hidden
              className="flex size-10 items-center justify-center rounded-full bg-programme-aquatic font-semibold text-ink"
            >
              {d.child.slice(0, 1)}
            </span>
            <div className="flex flex-col">
              <p className="font-semibold">
                {d.title} · {d.child}
              </p>
              <p className="type-caption text-muted tabular-nums">{d.week}</p>
            </div>
          </div>
          <Badge>{d.badge}</Badge>
        </header>
        <Row icon="calendar" label={d.attendanceLabel}>
          <span className="tabular-nums">{d.attendance}</span>
        </Row>
        <Row icon="chartLine" label={d.progressLabel}>
          <span className="tabular-nums">{d.progress}</span>
        </Row>
        <Row icon="comments" label={d.notesLabel}>
          {d.notes}
        </Row>
        <Row icon="clock" label={d.upcomingLabel}>
          <ul>
            {d.upcoming.map((u) => (
              <li key={u} className="tabular-nums">
                {u}
              </li>
            ))}
          </ul>
        </Row>
        <Row icon="wallet" label={d.paymentsLabel}>
          <span className="tabular-nums">{d.payments}</span>
        </Row>
        <p className="flex items-start gap-1.5 border-t border-separator pt-3 text-xs text-muted">
          <Icon className="mt-px size-3.5 shrink-0" name="bulb" />
          <span>
            <span className="font-semibold text-foreground">{d.basedOnLabel}</span> {d.basedOn}
          </span>
        </p>
      </article>
    </div>
  );
}
