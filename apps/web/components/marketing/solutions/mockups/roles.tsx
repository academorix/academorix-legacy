/**
 * Coded mockups for the four role pages (owners, coaches, families, athletes). Illustrative
 * data only: first names, no schools or locations, no photos.
 */
import { cn } from "@heroui/styles";

import { Status } from "../../badge";
import { Phone } from "../../phone";
import { Avatar, ConsoleFrame, Lean, Meter, tile } from "./frames";

interface MockProps {
  label: string;
}

/* ─── Academy owners ─────────────────────────────────────────────────────── */

export function ArrearsBoard({ label }: MockProps) {
  const cols = [
    {
      head: "Due this week",
      total: "AED 4,280",
      rows: [
        ["Omar's family", "AED 546"],
        ["Lina's family", "AED 390"],
      ],
      kind: "info" as const,
    },
    {
      head: "1–14 days late",
      total: "AED 2,145",
      rows: [
        ["Yusuf's family", "AED 715"],
        ["Sara's family", "AED 430"],
      ],
      kind: "warning" as const,
    },
    {
      head: "Over 14 days",
      total: "AED 1,320",
      rows: [["Adam's family", "AED 880"]],
      kind: "danger" as const,
    },
  ];
  return (
    <ConsoleFrame label={label} path="Finance / Arrears">
      <div className="flex items-center justify-between">
        <p className="type-h3">Arrears</p>
        <span className="rounded-(--radius) bg-accent px-2 py-1 text-[11px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
          Send reminders (6)
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {cols.map((c) => (
          <div key={c.head} className={cn(tile, "flex flex-col gap-2")}>
            <Status kind={c.kind}>
              {c.kind === "info" ? "Due" : c.kind === "warning" ? "Late" : "Overdue"}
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
  const rows = [
    {
      branch: "North branch",
      fill: 92,
      groups: "18 groups",
      kind: "warning" as const,
      word: "Nearly full",
    },
    {
      branch: "Marina branch",
      fill: 74,
      groups: "12 groups",
      kind: "ok" as const,
      word: "Healthy",
    },
    {
      branch: "East branch",
      fill: 41,
      groups: "9 groups",
      kind: "info" as const,
      word: "Room to grow",
    },
  ];
  return (
    <ConsoleFrame label={label} path="Branches / Capacity">
      <div className="flex items-center justify-between">
        <p className="type-h3">Capacity this term</p>
        <span className="text-[11px] text-muted">Places filled</span>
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
  const staff = [
    {
      name: "Sami",
      role: "Head coach",
      scope: "North · all squads",
      perms: ["Attendance", "Assessments", "Messages"],
    },
    { name: "Noor", role: "Front desk", scope: "Marina", perms: ["Check-in", "Invoices"] },
    { name: "Karim", role: "Coach", scope: "U10 Swim only", perms: ["Attendance"] },
  ];
  return (
    <ConsoleFrame label={label} path="Staff / Access">
      <div className="flex items-center justify-between">
        <p className="type-h3">Who can see what</p>
        <span className="text-[11px] font-semibold text-link">Invite staff</span>
      </div>
      {staff.map((s) => (
        <div key={s.name} className={cn(tile, "flex items-start gap-3")}>
          <Avatar name={s.name} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <span className="font-semibold">
                {s.name} · {s.role}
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
        Medical notes: head coaches only · every change is logged
      </p>
    </ConsoleFrame>
  );
}

/* ─── Coaches ────────────────────────────────────────────────────────────── */

export function OfflineRegister({ label }: MockProps) {
  const kids = [
    ["Omar", "here"],
    ["Yusuf", "here"],
    ["Adam", "late"],
    ["Zaid", "here"],
    ["Rami", "absent"],
    ["Ali", "here"],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <div className="flex items-center justify-between">
        <p className="type-label text-muted">Register · U12</p>
        <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-semibold text-warning-soft-foreground">
          Offline · saved
        </span>
      </div>
      <p className="type-title text-[22px] italic">Tue 17:00</p>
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
              {s === "here" ? "Here" : s === "late" ? "Late" : "Absent"}
            </span>
          </div>
        ))}
      </div>
      <p className="mt-auto text-center text-[11px] text-muted">Syncs when you’re back online</p>
    </Phone>
  );
}

export function AssessmentEntry({ label }: MockProps) {
  const attrs = [
    ["First touch", 4],
    ["Passing", 3],
    ["Positioning", 4],
    ["Work rate", 5],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">Assessment · Football</p>
      <div className="flex items-center gap-3 rounded-[6px] bg-night p-3 text-chalk">
        <span className="font-display text-[44px] leading-[0.85] font-black italic tabular-nums whitespace-nowrap">
          68
        </span>
        <span className="flex flex-col">
          <span className="text-[14px] font-semibold">Yusuf</span>
          <span className="type-label text-volt">Card updates on save</span>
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
        Save to card
      </div>
    </Phone>
  );
}

export function SessionPlan({ label }: MockProps) {
  const blocks = [
    { t: "Warm-up · rondos", m: 10, w: 17 },
    { t: "Passing gates", m: 15, w: 25 },
    { t: "3v2 to goal", m: 20, w: 33 },
    { t: "Small-sided game", m: 15, w: 25 },
  ];
  return (
    <ConsoleFrame label={label} path="Sessions / U12 Tue / Plan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">Session plan · 60 min</p>
        <span className="text-[11px] text-muted">Focus: passing under pressure</span>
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
            <span className="tabular-nums whitespace-nowrap text-muted">{b.m} min</span>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-muted">
        From the U12 curriculum · shared with assistant coaches
      </p>
    </ConsoleFrame>
  );
}

/* ─── Families ────────────────────────────────────────────────────────────── */

export function FamilyWeek({ label }: MockProps) {
  const days = [
    { d: "Mon", items: [] as { who: string; what: string; tab: string; rsvp?: boolean }[] },
    {
      d: "Tue",
      items: [{ who: "Lina", what: "Swim 16:00", tab: "bg-programme-aquatic", rsvp: true }],
    },
    {
      d: "Wed",
      items: [{ who: "Omar", what: "Football 17:00", tab: "bg-programme-team", rsvp: true }],
    },
    {
      d: "Thu",
      items: [{ who: "Hana", what: "Gymnastics 16:30", tab: "bg-programme-individual" }],
    },
    {
      d: "Sat",
      items: [
        { who: "Omar", what: "Match 09:00", tab: "bg-programme-team" },
        { who: "Lina", what: "Gala 11:00", tab: "bg-programme-aquatic" },
      ],
    },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">This week · 3 children</p>
      <div className="flex flex-col gap-2">
        {days.map((day) => (
          <div key={day.d} className="flex gap-2">
            <span className="type-label w-8 pt-2 text-muted">{day.d}</span>
            <div className="flex flex-1 flex-col gap-1.5">
              {day.items.length === 0 ? (
                <span className="rounded-[6px] border border-dashed border-separator px-3 py-2 text-[11px] text-muted">
                  Free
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
                          Going
                        </span>
                      ) : (
                        <span className="text-[10px] font-semibold text-link">Reply</span>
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
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">Pickup · Omar</p>
      <p className="type-title text-[22px] italic">Today 18:30</p>
      <div className="flex flex-col items-center gap-3 rounded-[6px] bg-night p-4 text-chalk">
        <span className="type-label text-volt">Show this at the gate</span>
        <span className="font-display text-[56px] leading-[0.85] font-black tracking-[0.12em] tabular-nums whitespace-nowrap italic">
          4 7 2 9
        </span>
        <span className="text-[11px] text-chalk/70">Changes every session · expires 19:00</span>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">Who can collect today</p>
        <ul className="mt-2 flex flex-col gap-1.5 text-[12px]">
          <li className="flex items-center justify-between">
            <span>Mariam (you)</span>
            <Status kind="ok">Approved</Status>
          </li>
          <li className="flex items-center justify-between">
            <span>Khalid</span>
            <Status kind="ok">Approved</Status>
          </li>
          <li className="flex items-center justify-between">
            <span>Aunt Rana</span>
            <span className="text-[11px] font-semibold text-link">Add for today</span>
          </li>
        </ul>
      </div>
      <p className="mt-auto text-center text-[11px] text-muted">
        You’re notified the moment Omar is handed over
      </p>
    </Phone>
  );
}

export function FamilyWallet({ label }: MockProps) {
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">Payments</p>
      <div className="rounded-[6px] bg-night p-3 text-chalk">
        <p className="type-label text-volt">Family wallet</p>
        <p className="type-data mt-1 text-[24px] font-semibold tabular-nums whitespace-nowrap">
          AED 120.00
        </p>
        <p className="text-[11px] text-chalk/70">Credit from a cancelled session</p>
      </div>
      {[
        { t: "Omar · Football term 2", a: "AED 546", s: "due" },
        { t: "Lina · Swim level 3", a: "AED 390", s: "paid" },
        { t: "Hana · Gymnastics", a: "AED 310", s: "paid" },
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
            <Status kind="warning">Due Fri</Status>
          ) : (
            <Status kind="ok">Paid</Status>
          )}
        </div>
      ))}
      <div className="mt-auto flex flex-col gap-2">
        <div className="flex h-9 items-center justify-center rounded-(--radius) bg-foreground text-[13px] font-semibold text-background">
          Pay with Apple Pay
        </div>
        <p className="text-center text-[11px] text-muted">
          Wallet credit applied first · AED 426 to pay
        </p>
      </div>
    </Phone>
  );
}

/* ─── Athletes ───────────────────────────────────────────────────────────── */

export function ProgressCard({ label }: MockProps) {
  const stats = [
    ["Pace", 81, "+3"],
    ["Passing", 74, "+5"],
    ["Shooting", 66, "+1"],
    ["Defending", 60, "0"],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">My card · Term 2</p>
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
            <span className="type-label text-volt">Gold</span>
            <span className="text-[13px] font-semibold">Zaid · Winger</span>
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
        <p className="text-[12px] font-semibold">Coach’s note</p>
        <p className="text-[12px] text-muted">
          Great scanning before you receive. Next: use your left foot more.
        </p>
      </div>
    </Phone>
  );
}

export function Goals({ label }: MockProps) {
  const goals = [
    { g: "Hit 10 juggles in a row", p: 70, by: "Set by you" },
    { g: "Attend 8 of 10 sessions", p: 80, by: "Set with Coach Sami" },
    { g: "Weak-foot passing: 3 → 4", p: 40, by: "From your assessment" },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">Goals</p>
      <p className="type-title text-[22px] italic">This term</p>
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
        + Add a goal
      </div>
    </Phone>
  );
}

export function Streaks({ label }: MockProps) {
  const weeks = [
    [1, 1, 0, 1],
    [1, 1, 1, 1],
    [1, 0, 1, 1],
    [1, 1, 1, 1],
    [1, 1, 1, 0],
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">Streak</p>
      <div className="flex items-end gap-3 rounded-[6px] bg-night p-4 text-chalk">
        <span className="font-display text-[64px] leading-[0.85] font-black italic tabular-nums whitespace-nowrap">
          9
        </span>
        <span className="mb-1 flex flex-col">
          <span className="type-label text-volt">Sessions in a row</span>
          <span className="text-[12px] text-chalk/70">Best this year: 12</span>
        </span>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="mb-2 text-[12px] font-semibold">Last 5 weeks</p>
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
        {["First 5", "Early bird", "Full month"].map((b) => (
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
