import { cn } from "@heroui/styles";
import type { ReactNode } from "react";

/**
 * A phone frame drawn in CSS (28px corners, per the brand's mock spec). The screen inside is
 * a static illustration: hidden from assistive tech, described by `label` instead.
 */
export function Phone({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <figure aria-label={label} className={cn("w-[260px] shrink-0", className)} role="img">
      <div className="rounded-[36px] bg-night p-2 shadow-[0_0_0_1px_oklch(0.3_0.006_125),0_24px_48px_-16px_oklch(0_0_0/0.45)]">
        <div
          aria-hidden
          className="relative flex h-[520px] flex-col overflow-hidden rounded-[28px] bg-background text-foreground"
        >
          <div className="flex h-9 items-center justify-between px-6 text-[11px] font-semibold">
            <span>9:41</span>
            <span className="h-5 w-20 rounded-full bg-night" />
            <span className="flex gap-1">
              <span className="h-2 w-3 rounded-sm bg-foreground/80" />
              <span className="h-2 w-4 rounded-sm bg-foreground/80" />
            </span>
          </div>
          <div className="flex flex-1 flex-col gap-3 overflow-hidden px-4 pb-3">{children}</div>
        </div>
      </div>
    </figure>
  );
}

function TabBar({ items, active }: { items: string[]; active: number }) {
  return (
    <div className="mt-auto flex justify-between border-t border-separator pt-2 text-[10px] font-semibold">
      {items.map((i, idx) => (
        <span
          key={i}
          className={cn(
            "flex flex-1 flex-col items-center gap-1",
            idx === active ? "text-foreground" : "text-muted",
          )}
        >
          <span
            className={cn(
              "h-1 w-6 [transform:skewX(var(--lean))]",
              idx === active ? "bg-mark" : "bg-transparent",
            )}
          />
          {i}
        </span>
      ))}
    </div>
  );
}

const card = "rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)";

/** Coach · Today — the next session, who's coming, attendance due. */
export function CoachScreen() {
  return (
    <>
      <p className="type-label text-muted">Today · Tue</p>
      <p className="type-title text-[24px] italic">Hi, Coach Sami</p>
      <div className="rounded-[6px] bg-night p-3 text-chalk">
        <p className="type-label text-volt">Next up · in 42 min</p>
        <p className="mt-1 text-[15px] font-semibold">U12 Squad · Training</p>
        <p className="text-[12px] text-chalk/70">17:00 · Pitch 2 · Main branch</p>
        <div className="mt-3 flex gap-1.5 text-[11px] font-semibold whitespace-nowrap">
          <span className="rounded-full bg-volt px-2 py-0.5 text-ink">14 going</span>
          <span className="rounded-full bg-chalk/15 px-2 py-0.5">2 not going</span>
          <span className="rounded-full bg-chalk/15 px-2 py-0.5">3 no reply</span>
        </div>
      </div>
      <div className={card}>
        <p className="text-[12px] font-semibold">Attendance due</p>
        <p className="text-[11px] text-muted">U10 Swim · 15:30 · Pool B</p>
        <div className="mt-2 flex h-9 items-center justify-center rounded-(--radius) bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          Take attendance
        </div>
      </div>
      <div className={cn(card, "flex items-center justify-between")}>
        <div>
          <p className="text-[12px] font-semibold">U14 Match · Sat</p>
          <p className="text-[11px] text-muted">Reminder sent 2h ago</p>
        </div>
        <span className="text-[11px] font-semibold text-mark">Chase</span>
      </div>
      <TabBar active={0} items={["Today", "Teams", "Schedule", "Me"]} />
    </>
  );
}

/** Family · Home — two children, next events, RSVP, an invoice. */
export function FamilyScreen() {
  return (
    <>
      <p className="type-label text-muted">Family</p>
      <p className="type-title text-[24px] italic">Hi, Mariam</p>
      {[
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
      ].map((c) => (
        <div key={c.name} className={cn(card, "relative ps-4")}>
          <span className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[6px]", c.tab)} />
          <p className="text-[13px] font-semibold">{c.name}</p>
          <p className="text-[11px] text-muted">
            {c.what} · {c.when}
          </p>
          <div className="mt-2 flex gap-2 text-[11px] font-semibold">
            <span className="flex h-7 flex-1 items-center justify-center rounded-(--radius) bg-accent text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
              Going
            </span>
            <span className="flex h-7 flex-1 items-center justify-center rounded-(--radius) bg-default">
              Can’t make it
            </span>
          </div>
        </div>
      ))}
      <div className="flex items-center justify-between rounded-[6px] bg-(--warning-soft) p-3 text-(--warning-soft-foreground)">
        <div>
          <p className="text-[12px] font-semibold">Invoice due Fri</p>
          <p className="type-data text-[13px]">AED 546</p>
        </div>
        <span className="text-[12px] font-semibold underline underline-offset-2">Pay now</span>
      </div>
      <TabBar active={0} items={["Home", "Schedule", "Payments", "Me"]} />
    </>
  );
}

/** Athlete · Progress — rating card with a display numeral. */
export function AthleteScreen() {
  const stats = [
    ["Pace", 78],
    ["Passing", 71],
    ["Shooting", 64],
    ["Defending", 58],
  ] as const;
  return (
    <>
      <p className="type-label text-muted">Progress</p>
      <div className="rounded-[6px] bg-night p-4 text-chalk">
        <div className="flex items-end gap-3">
          <span className="font-display text-[72px] leading-[0.85] font-black italic tabular-nums">
            72
          </span>
          <span className="mb-1 flex flex-col">
            <span className="type-label text-volt">Silver</span>
            <span className="text-[12px] text-chalk/70">Overall · Term 2</span>
          </span>
        </div>
        <div className="mt-4 flex flex-col gap-2">
          {stats.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[64px_1fr_24px] items-center gap-2 text-[11px]">
              <span className="text-chalk/80">{k}</span>
              <span className="h-1.5 overflow-hidden rounded-[2px] bg-chalk/15">
                <span className="block h-full bg-volt" style={{ width: `${v}%` }} />
              </span>
              <span className="text-end font-semibold tabular-nums">{v}</span>
            </div>
          ))}
        </div>
      </div>
      <div className={card}>
        <p className="text-[12px] font-semibold">This term</p>
        <p className="text-[11px] text-muted">18 of 20 sessions attended</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-[2px] bg-default">
          <span className="block h-full w-[90%] bg-mark" />
        </div>
      </div>
      <TabBar active={2} items={["Home", "Schedule", "Progress", "Me"]} />
    </>
  );
}
