"use client";

/**
 * Coded mockups for the four role pages (owners, coaches, families, athletes). Illustrative
 * data only: first names, no schools or locations, no photos.
 */
import { cn } from "@heroui/styles";

import { Status } from "../../badge";
import { Phone } from "../../phone";
import { Avatar, ConsoleFrame, Lean, Meter, tile } from "./frames";
import { useTx } from "@/components/site/use-tx";

interface MockProps {
  label: string;
}

/* ─── Academy owners ─────────────────────────────────────────────────────── */

export function ArrearsBoard({ label }: MockProps) {
  const tx = useTx();
  const cols = [
    {
      head: tx("Due this week"),
      total: tx("AED 4,280"),
      rows: [
        [tx("Omar's family"), tx("AED 546")],
        [tx("Lina's family"), tx("AED 390")],
      ],
      kind: "info" as const,
    },
    {
      head: tx("1–14 days late"),
      total: tx("AED 2,145"),
      rows: [
        [tx("Yusuf's family"), tx("AED 715")],
        [tx("Sara's family"), tx("AED 430")],
      ],
      kind: "warning" as const,
    },
    {
      head: tx("Over 14 days"),
      total: tx("AED 1,320"),
      rows: [[tx("Adam's family"), tx("AED 880")]],
      kind: "danger" as const,
    },
  ];
  return (
    <ConsoleFrame label={label} path="Finance / Arrears">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Arrears")}</p>
        <span className="rounded-(--radius) bg-accent px-2 py-1 text-[11px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          {tx("Send reminders (6)")}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {cols.map((c) => (
          <div key={c.head} className={cn(tile, "flex flex-col gap-2")}>
            <Status kind={c.kind}>
              {c.kind === "info" ? tx("Due") : c.kind === "warning" ? tx("Late") : tx("Overdue")}
            </Status>
            <p className="text-[11px] text-muted">{c.head}</p>
            <p className="type-data text-[15px] font-semibold tabular-nums whitespace-nowrap">
              {c.total}
            </p>
            {c.rows.map(([who, amt]) => (
              <div
                key={who}
                className="flex flex-wrap justify-between gap-x-2 rounded-(--radius) bg-surface px-2 py-1.5"
              >
                <span className="truncate">{who}</span>
                <span className="whitespace-nowrap tabular-nums">{amt}</span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </ConsoleFrame>
  );
}

export function BranchCapacity({ label }: MockProps) {
  const tx = useTx();
  const rows = [
    {
      branch: tx("North branch"),
      fill: 92,
      groups: tx("{n} groups", { n: 18 }),
      kind: "warning" as const,
      word: tx("Nearly full"),
    },
    {
      branch: tx("Marina branch"),
      fill: 74,
      groups: tx("{n} groups", { n: 12 }),
      kind: "ok" as const,
      word: tx("Healthy"),
    },
    {
      branch: tx("East branch"),
      fill: 41,
      groups: tx("{n} groups", { n: 9 }),
      kind: "info" as const,
      word: tx("Room to grow"),
    },
  ];
  return (
    <ConsoleFrame label={label} path="Branches / Capacity">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Capacity this term")}</p>
        <span className="text-[11px] text-muted">{tx("Places filled")}</span>
      </div>
      {rows.map((r) => (
        <div key={r.branch} className={cn(tile, "flex flex-col gap-2")}>
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">{r.branch}</span>
            <Status kind={r.kind}>{r.word}</Status>
          </div>
          <Meter className={r.fill > 90 ? "bg-warning" : undefined} value={r.fill} />
          <div className="flex justify-between text-[11px] text-muted">
            <span>{r.groups}</span>
            <span className="tabular-nums whitespace-nowrap">{r.fill}%</span>
          </div>
        </div>
      ))}
    </ConsoleFrame>
  );
}

export function StaffAccess({ label }: MockProps) {
  const tx = useTx();
  const staff = [
    {
      name: tx("Sami"),
      role: "Head coach",
      scope: tx("North · all squads"),
      perms: [tx("Attendance"), tx("Assessments"), tx("Messages")],
    },
    {
      name: tx("Noor"),
      role: "Front desk",
      scope: tx("Marina"),
      perms: [tx("Check-in"), tx("Invoices")],
    },
    { name: tx("Karim"), role: "Coach", scope: tx("U10 Swim only"), perms: [tx("Attendance")] },
  ];
  return (
    <ConsoleFrame label={label} path="Staff / Access">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Who can see what")}</p>
        <span className="text-[11px] font-semibold text-link">{tx("Invite staff")}</span>
      </div>
      {staff.map((s) => (
        <div key={s.name} className={cn(tile, "flex items-start gap-3")}>
          <Avatar name={s.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-semibold">
                {s.name} · {tx(s.role)}
              </span>
              <span className="text-[11px] text-muted">{s.scope}</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {s.perms.map((p) => (
                <span
                  key={p}
                  className="rounded-full bg-surface px-2 py-0.5 text-[10px] font-semibold"
                >
                  {p}
                </span>
              ))}
            </div>
          </div>
        </div>
      ))}
      <p className="text-[11px] text-muted">
        {tx("Medical notes: head coaches only · every change is logged")}
      </p>
    </ConsoleFrame>
  );
}

/* ─── Coaches ────────────────────────────────────────────────────────────── */

export function OfflineRegister({ label }: MockProps) {
  const tx = useTx();
  const kids = [
    [tx("Omar"), "here"],
    [tx("Yusuf"), "here"],
    [tx("Adam"), "late"],
    [tx("Zaid"), "here"],
    [tx("Rami"), "absent"],
    [tx("Ali"), "here"],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <div className="flex items-center justify-between">
        <p className="type-label text-muted">{tx("Register · U12")}</p>
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning-soft-foreground">
          {tx("Offline · saved")}
        </span>
      </div>
      <p className="type-title text-[22px] italic">{tx("Tue 17:00")}</p>
      <div className="flex flex-col gap-1.5">
        {kids.map(([n, s]) => (
          <div
            key={n}
            className="flex items-center justify-between rounded-[6px] bg-surface px-3 py-2 shadow-(--surface-shadow)"
          >
            <span className="flex items-center gap-2 text-[13px] font-semibold">
              <Avatar className="size-6" name={n} />
              {n}
            </span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[10px] font-semibold",
                s === "here" && "bg-success-soft text-success-soft-foreground",
                s === "late" && "bg-warning-soft text-warning-soft-foreground",
                s === "absent" && "bg-default text-muted",
              )}
            >
              {s === "here" ? tx("Here") : s === "late" ? tx("Late") : tx("Absent")}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-auto text-center text-[11px] text-muted">
        {tx("Syncs when you’re back online")}
      </p>
    </Phone>
  );
}

export function AssessmentEntry({ label }: MockProps) {
  const tx = useTx();
  const attrs = [
    [tx("First touch"), 4],
    [tx("Passing"), 3],
    [tx("Positioning"), 4],
    [tx("Work rate"), 5],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Assessment · Football")}</p>
      <div className="flex items-center gap-3 rounded-[6px] bg-night p-3 text-chalk">
        <span className="font-display text-[44px] leading-[0.85] font-black italic tabular-nums whitespace-nowrap">
          68
        </span>
        <span className="flex flex-col">
          <span className="text-[14px] font-semibold">{tx("Yusuf")}</span>
          <span className="type-label text-volt">{tx("Card updates on save")}</span>
        </span>
      </div>
      {attrs.map(([a, v]) => (
        <div
          key={a}
          className="flex flex-col gap-1.5 rounded-[6px] bg-surface p-2.5 shadow-(--surface-shadow)"
        >
          <span className="text-[12px] font-semibold">{a}</span>
          <span className="flex gap-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <span
                key={i}
                className={cn(
                  "h-5 flex-1 rounded-(--radius) text-center text-[10px] leading-5 font-semibold tabular-nums",
                  i <= v ? "bg-accent text-accent-foreground" : "bg-default text-muted",
                )}
              >
                {i}
              </span>
            ))}
          </span>
        </div>
      ))}
      <div className="mt-auto flex h-9 items-center justify-center rounded-(--radius) bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
        {tx("Save to card")}
      </div>
    </Phone>
  );
}

export function SessionPlan({ label }: MockProps) {
  const tx = useTx();
  const blocks = [
    { t: tx("Warm-up · rondos"), m: 10, w: 17 },
    { t: tx("Passing gates"), m: 15, w: 25 },
    { t: tx("3v2 to goal"), m: 20, w: 33 },
    { t: tx("Small-sided game"), m: 15, w: 25 },
  ];
  return (
    <ConsoleFrame label={label} path="Sessions / U12 Tue / Plan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">{tx("Session plan · 60 min")}</p>
        <span className="text-[11px] text-muted">{tx("Focus: passing under pressure")}</span>
      </div>
      <div className="flex h-3 overflow-hidden rounded-full">
        {blocks.map((b, i) => (
          <span
            key={b.t}
            className={cn(
              "h-full",
              [
                "bg-programme-team",
                "bg-programme-aquatic",
                "bg-programme-individual",
                "bg-programme-community",
              ][i],
            )}
            style={{ width: `${b.w}%` }}
          />
        ))}
      </div>
      <ol className="flex flex-col gap-2">
        {blocks.map((b, i) => (
          <li key={b.t} className={cn(tile, "flex items-center justify-between gap-2")}>
            <span className="flex items-center gap-2">
              <span className="type-data w-4 text-muted tabular-nums whitespace-nowrap">
                {i + 1}
              </span>
              <span className="font-semibold">{b.t}</span>
            </span>
            <span className="tabular-nums whitespace-nowrap text-muted">
              {tx("{n} min", { n: b.m })}
            </span>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted">
        {tx("From the U12 curriculum · shared with assistant coaches")}
      </p>
    </ConsoleFrame>
  );
}

/* ─── Families ────────────────────────────────────────────────────────────── */

export function FamilyWeek({ label }: MockProps) {
  const tx = useTx();
  const days = [
    { d: tx("Mon"), items: [] as { who: string; what: string; tab: string; rsvp?: boolean }[] },
    {
      d: tx("Tue"),
      items: [{ who: tx("Lina"), what: tx("Swim 16:00"), tab: "bg-programme-aquatic", rsvp: true }],
    },
    {
      d: tx("Wed"),
      items: [
        { who: tx("Omar"), what: tx("Football 17:00"), tab: "bg-programme-team", rsvp: true },
      ],
    },
    {
      d: tx("Thu"),
      items: [{ who: tx("Hana"), what: tx("Gymnastics 16:30"), tab: "bg-programme-individual" }],
    },
    {
      d: tx("Sat"),
      items: [
        { who: tx("Omar"), what: tx("Match 09:00"), tab: "bg-programme-team" },
        { who: tx("Lina"), what: tx("Gala 11:00"), tab: "bg-programme-aquatic" },
      ],
    },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("This week · 3 children")}</p>
      <div className="flex flex-col gap-2">
        {days.map((day) => (
          <div key={day.d} className="flex gap-2">
            <span className="type-label w-8 pt-2 text-muted">{day.d}</span>
            <div className="flex flex-1 flex-col gap-1.5">
              {day.items.length === 0 ? (
                <span className="rounded-[6px] border border-dashed border-separator px-3 py-2 text-[11px] text-muted">
                  {tx("Free")}
                </span>
              ) : (
                day.items.map((it) => (
                  <div
                    key={it.who + it.what}
                    className="relative rounded-[6px] bg-surface py-2 ps-4 pe-2 shadow-(--surface-shadow)"
                  >
                    <span
                      className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[6px]", it.tab)}
                    />
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[12px]">
                        <span className="font-semibold">{it.who}</span> · {it.what}
                      </span>
                      {it.rsvp ? (
                        <span className="rounded-(--radius) bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-foreground">
                          {tx("Going")}
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-link">{tx("Reply")}</span>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>
    </Phone>
  );
}

export function PickupCode({ label }: MockProps) {
  const tx = useTx();
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Pickup · Omar")}</p>
      <p className="type-title text-[22px] italic">{tx("Today 18:30")}</p>
      <div className="flex flex-col items-center gap-3 rounded-[6px] bg-night p-4 text-chalk">
        <span className="type-label text-volt">{tx("Show this at the gate")}</span>
        <span className="font-display text-[56px] leading-[0.85] font-black tracking-[0.12em] tabular-nums whitespace-nowrap italic">
          4 7 2 9
        </span>
        <span className="text-[11px] text-chalk/70">
          {tx("Changes every session · expires 19:00")}
        </span>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">{tx("Who can collect today")}</p>
        <ul className="mt-2 flex flex-col gap-1.5 text-[12px]">
          <li className="flex items-center justify-between">
            <span>{tx("Mariam (you)")}</span>
            <Status kind="ok">{tx("Approved")}</Status>
          </li>
          <li className="flex items-center justify-between">
            <span>{tx("Khalid")}</span>
            <Status kind="ok">{tx("Approved")}</Status>
          </li>
          <li className="flex items-center justify-between">
            <span>{tx("Aunt Rana")}</span>
            <span className="text-[11px] font-semibold text-link">{tx("Add for today")}</span>
          </li>
        </ul>
      </div>
      <p className="mt-auto text-center text-[11px] text-muted">
        {tx("You’re notified the moment Omar is handed over")}
      </p>
    </Phone>
  );
}

export function FamilyWallet({ label }: MockProps) {
  const tx = useTx();
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Payments")}</p>
      <div className="rounded-[6px] bg-night p-3 text-chalk">
        <p className="type-label text-volt">{tx("Family wallet")}</p>
        <p className="type-data mt-1 text-[24px] font-semibold tabular-nums whitespace-nowrap">
          {tx("AED 120.00")}
        </p>
        <p className="text-[11px] text-chalk/70">{tx("Credit from a cancelled session")}</p>
      </div>
      {[
        { t: tx("Omar · Football term 2"), a: tx("AED 546"), s: "due" },
        { t: tx("Lina · Swim level 3"), a: tx("AED 390"), s: "paid" },
        { t: tx("Hana · Gymnastics"), a: tx("AED 310"), s: "paid" },
      ].map((i) => (
        <div
          key={i.t}
          className="flex items-center justify-between rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)"
        >
          <div>
            <p className="text-[12px] font-semibold">{i.t}</p>
            <p className="type-data text-[12px] text-muted tabular-nums whitespace-nowrap">{i.a}</p>
          </div>
          {i.s === "due" ? (
            <Status kind="warning">{tx("Due Fri")}</Status>
          ) : (
            <Status kind="ok">{tx("Paid")}</Status>
          )}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-2">
        <div className="flex h-9 items-center justify-center rounded-(--radius) bg-foreground text-[13px] font-semibold text-background">
          {tx("Pay with Apple Pay")}
        </div>
        <p className="text-center text-[11px] text-muted">
          {tx("Wallet credit applied first · AED 426 to pay")}
        </p>
      </div>
    </Phone>
  );
}

/* ─── Athletes ───────────────────────────────────────────────────────────── */

export function ProgressCard({ label }: MockProps) {
  const tx = useTx();
  const stats = [
    [tx("Pace"), 81, "+3"],
    [tx("Passing"), 74, "+5"],
    [tx("Shooting"), 66, "+1"],
    [tx("Defending"), 60, "0"],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("My card · Term 2")}</p>
      <div className="relative overflow-hidden rounded-[6px] bg-night p-4 text-chalk">
        <span
          aria-hidden
          className="absolute -end-6 -top-6 h-24 w-10 bg-volt/80 [transform:skewX(var(--lean))]"
        />
        <div className="flex items-end gap-3">
          <span className="font-display text-[72px] leading-[0.85] font-black italic tabular-nums whitespace-nowrap">
            74
          </span>
          <span className="mb-1 flex flex-col">
            <span className="type-label text-volt">{tx("Gold")}</span>
            <span className="text-[13px] font-semibold">{tx("Zaid · Winger")}</span>
          </span>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
          {stats.map(([k, v, d]) => (
            <div key={k} className="flex items-baseline justify-between text-[12px]">
              <span className="text-chalk/70">{k}</span>
              <span className="tabular-nums whitespace-nowrap">
                <span className="font-semibold">{v}</span>{" "}
                <span className="text-volt">{d === "0" ? "" : d}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">{tx("Coach’s note")}</p>
        <p className="text-[12px] text-muted">
          {tx("Great scanning before you receive. Next: use your left foot more.")}
        </p>
      </div>
    </Phone>
  );
}

export function Goals({ label }: MockProps) {
  const tx = useTx();
  const goals = [
    { g: tx("Hit 10 juggles in a row"), p: 70, by: tx("Set by you") },
    { g: tx("Attend 8 of 10 sessions"), p: 80, by: tx("Set with Coach Sami") },
    { g: tx("Weak-foot passing: 3 → 4"), p: 40, by: tx("From your assessment") },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Goals")}</p>
      <p className="type-title text-[22px] italic">{tx("This term")}</p>
      {goals.map((x) => (
        <div
          key={x.g}
          className="flex flex-col gap-2 rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)"
        >
          <p className="text-[13px] font-semibold">{x.g}</p>
          <Meter value={x.p} />
          <div className="flex justify-between text-[11px] text-muted">
            <span>{x.by}</span>
            <span className="tabular-nums whitespace-nowrap">{x.p}%</span>
          </div>
        </div>
      ))}
      <div className="mt-auto rounded-[6px] border border-dashed border-separator p-3 text-center text-[12px] font-semibold text-link">
        {tx("+ Add a goal")}
      </div>
    </Phone>
  );
}

export function Streaks({ label }: MockProps) {
  const tx = useTx();
  const weeks = [
    [1, 1, 0, 1],
    [1, 1, 1, 1],
    [1, 0, 1, 1],
    [1, 1, 1, 1],
    [1, 1, 1, 0],
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Streak")}</p>
      <div className="flex items-end gap-3 rounded-[6px] bg-night p-4 text-chalk">
        <span className="font-display text-[64px] leading-[0.85] font-black italic tabular-nums whitespace-nowrap">
          9
        </span>
        <span className="mb-1 flex flex-col">
          <span className="type-label text-volt">{tx("Sessions in a row")}</span>
          <span className="text-[12px] text-chalk/70">{tx("Best this year: 12")}</span>
        </span>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="mb-2 text-[12px] font-semibold">{tx("Last 5 weeks")}</p>
        <div className="flex flex-col gap-1.5">
          {weeks.map((w, i) => (
            <div key={i} className="flex gap-1.5">
              {w.map((v, j) => (
                <span
                  key={j}
                  className={cn("h-5 flex-1 rounded-(--radius)", v ? "bg-mark" : "bg-default")}
                />
              ))}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[tx("First 5"), tx("Early bird"), tx("Full month")].map((b) => (
          <span
            key={b}
            className="flex items-center gap-1.5 rounded-full bg-accent-soft px-2 py-1 text-[11px] font-semibold text-accent-soft-foreground"
          >
            <Lean /> {b}
          </span>
        ))}
      </div>
    </Phone>
  );
}
