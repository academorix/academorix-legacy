import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

import { Status } from "../badge";

/**
 * Console mockups for the home page — illustrative HTML drawings of the web console, not
 * screenshots. Pure illustration: the frame is `role="img"` with a label and the inside is
 * hidden from assistive tech. Demo data is invented.
 */
export function ConsoleFrame({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure
      aria-label={label}
      className={cn(
        "w-full overflow-hidden rounded-[8px] bg-surface shadow-(--overlay-shadow)",
        className,
      )}
      role="img"
    >
      <div
        aria-hidden
        className="flex h-8 items-center gap-1.5 border-b border-separator bg-surface-secondary px-3"
      >
        <span className="size-2 rounded-full bg-foreground/20" />
        <span className="size-2 rounded-full bg-foreground/20" />
        <span className="size-2 rounded-full bg-foreground/20" />
        <span className="ms-3 h-4 flex-1 rounded-full bg-background/80 px-2 text-[9px] leading-4 text-muted">
          console.academorix.com
        </span>
      </div>
      <div aria-hidden className="grid grid-cols-[112px_1fr] text-foreground">
        <aside className="flex flex-col gap-1 border-e border-separator p-2 text-[10px]">
          {["Overview", "Schedule", "Athletes", "Finance", "Safeguarding", "Reports"].map(
            (i, idx) => (
              <span
                key={i}
                className={cn(
                  "rounded-[3px] px-2 py-1",
                  idx === 0
                    ? "bg-accent-soft font-semibold text-accent-soft-foreground"
                    : "text-muted",
                )}
              >
                {i}
              </span>
            ),
          )}
        </aside>
        <div className="flex min-h-[260px] flex-col gap-2.5 p-3">{children}</div>
      </div>
    </figure>
  );
}

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-[4px] bg-surface-secondary p-2">
      <p className="text-[9px] text-muted">{label}</p>
      <p className="font-display text-[22px] leading-none font-black italic tabular-nums">
        {value}
      </p>
      {note ? <p className="text-[9px] text-muted">{note}</p> : null}
    </div>
  );
}

export function ConsoleOverview() {
  const bars = [62, 71, 68, 80, 77, 84, 88, 83, 91, 86, 90, 94];
  return (
    <>
      <p className="text-[12px] font-semibold">Overview · All branches</p>
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Active athletes" note="+38 this term" value="642" />
        <Kpi label="Attendance" note="last 4 weeks" value="87%" />
        <Kpi label="Overdue" note="11 invoices" value="AED 4.9k" />
      </div>
      <div className="flex flex-1 items-end gap-1 rounded-[4px] bg-surface-secondary p-2">
        {bars.map((b, i) => (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-t-[2px]",
              i === bars.length - 1 ? "bg-mark" : "bg-foreground/20",
            )}
            style={{ height: `${b}%` }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <Status kind="warning">U10 Swim below ratio</Status>
        <Status kind="ok">Payouts reconciled</Status>
      </div>
    </>
  );
}

export function ConsoleSchedule() {
  const rows = [
    { t: "16:00", what: "U10 Swim · Pool A", tab: "bg-programme-aquatic", n: "12/14" },
    { t: "17:00", what: "U12 Squad · Pitch 2", tab: "bg-programme-team", n: "14/18" },
    { t: "17:30", what: "Tuesday Class · Dojo", tab: "bg-programme-combat", n: "16/16" },
    { t: "18:15", what: "Performance Group · Court 3", tab: "bg-programme-individual", n: "6/8" },
  ];
  return (
    <>
      <p className="text-[12px] font-semibold">Today · Main branch</p>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li
            key={r.t}
            className="relative flex items-center justify-between rounded-[4px] bg-surface-secondary py-1.5 ps-3 pe-2 text-[10px]"
          >
            <span className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[4px]", r.tab)} />
            <span>
              <span className="font-semibold tabular-nums">{r.t}</span> · {r.what}
            </span>
            <span className="tabular-nums text-muted">{r.n}</span>
          </li>
        ))}
      </ul>
      <Status className="self-start" kind="info">
        Pitch 2 double-booking prevented
      </Status>
    </>
  );
}

export function ConsoleFinance() {
  const rows = [
    { who: "Family of Omar", amt: "AED 546", s: "ok" as const, word: "Paid" },
    { who: "Family of Lina", amt: "AED 390", s: "warning" as const, word: "Due Fri" },
    { who: "Family of Adam", amt: "AED 420", s: "danger" as const, word: "Overdue 12d" },
  ];
  return (
    <>
      <p className="text-[12px] font-semibold">Finance · This month</p>
      <div className="grid grid-cols-3 gap-2">
        <Kpi label="Collected" value="AED 118k" />
        <Kpi label="Due" value="AED 9.2k" />
        <Kpi label="Overdue" value="AED 4.9k" />
      </div>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li
            key={r.who}
            className="flex items-center justify-between rounded-[4px] bg-surface-secondary px-2 py-1.5 text-[10px]"
          >
            <span>{r.who}</span>
            <span className="flex items-center gap-2">
              <span className="tabular-nums">{r.amt}</span>
              <Status kind={r.s}>{r.word}</Status>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ConsoleProgress() {
  const rows = [
    ["Pace", 84],
    ["Passing", 80],
    ["Dribbling", 83],
    ["Defending", 52],
  ] as const;
  return (
    <>
      <p className="text-[12px] font-semibold">Omar · U12 Squad · Assessment</p>
      <div className="flex flex-col gap-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[64px_1fr_24px] items-center gap-2 text-[10px]">
            <span className="text-muted">{k}</span>
            <span className="h-1.5 overflow-hidden rounded-[2px] bg-foreground/10">
              <span className="block h-full bg-mark" style={{ width: `${v}%` }} />
            </span>
            <span className="text-end font-semibold tabular-nums">{v}</span>
          </div>
        ))}
      </div>
      <p className="rounded-[4px] bg-surface-secondary p-2 text-[10px] text-muted">
        Coach note: “Great first touch. Work on tracking back.” Shared with guardians after review.
      </p>
    </>
  );
}

/** Owner · phone — the day's numbers at a glance. */
export function OwnerScreen() {
  return (
    <>
      <p className="type-label text-muted">Academy · Today</p>
      <p className="type-title text-[24px] italic">Hi, Rana</p>
      <div className="rounded-[6px] bg-night p-3 text-chalk">
        <p className="type-label text-volt">Right now</p>
        <p className="mt-1 text-[15px] font-semibold">6 sessions running</p>
        <p className="text-[12px] text-chalk/70">148 athletes checked in · 3 branches</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
          <p className="text-[10px] text-muted">Collected</p>
          <p className="type-data text-[14px] font-semibold">AED 118k</p>
        </div>
        <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
          <p className="text-[10px] text-muted">Attendance</p>
          <p className="type-data text-[14px] font-semibold">87%</p>
        </div>
      </div>
      <div className="flex flex-col gap-1.5 rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <Status className="self-start" kind="warning">
          1 session below ratio
        </Status>
        <p className="text-[11px] text-muted">U10 Swim needs one more coach before 16:00.</p>
      </div>
    </>
  );
}
