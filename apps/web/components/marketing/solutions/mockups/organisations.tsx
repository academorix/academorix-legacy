"use client";

/**
 * Coded mockups for the six organisation pages. Illustrative data only: first names, no
 * real schools, clubs or locations, no photos.
 */
import { cn } from "@heroui/styles";

import { Status } from "../../badge";
import { Phone } from "../../phone";
import { Avatar, ConsoleFrame, Lean, Meter, tile } from "./frames";
import { useTx } from "@/components/site/use-tx";

interface MockProps {
  label: string;
}

/* ─── Sports academies ───────────────────────────────────────────────────── */

export function MultiBranch({ label }: MockProps) {
  const tx = useTx();
  const branches = [
    { b: tx("North"), athletes: 312, att: 88, rev: tx("AED 94k") },
    { b: tx("Marina"), athletes: 204, att: 83, rev: tx("AED 61k") },
    { b: tx("East"), athletes: 118, att: 91, rev: tx("AED 33k") },
  ];
  return (
    <ConsoleFrame label={label} path="Academy / Branches">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">{tx("All branches · this month")}</p>
        <span className="flex gap-1 text-[11px]">
          <span className="rounded-full bg-foreground px-2 py-0.5 font-semibold text-background">
            {tx("All")}
          </span>
          <span className="rounded-full bg-default px-2 py-0.5">{tx("North")}</span>
          <span className="rounded-full bg-default px-2 py-0.5">{tx("Marina")}</span>
        </span>
      </div>
      <div className="overflow-hidden rounded-[6px] border border-separator">
        <div className="grid grid-cols-4 gap-2 bg-surface-secondary px-3 py-2 text-[10px] font-semibold tracking-wide text-muted uppercase">
          <span>{tx("Branch")}</span>
          <span className="text-end">{tx("Athletes")}</span>
          <span className="text-end">{tx("Attendance")}</span>
          <span className="text-end">{tx("Collected")}</span>
        </div>
        {branches.map((r) => (
          <div
            key={r.b}
            className="grid grid-cols-4 gap-2 border-t border-separator px-3 py-2 tabular-nums whitespace-nowrap"
          >
            <span className="font-semibold">{r.b}</span>
            <span className="text-end">{r.athletes}</span>
            <span className="text-end">{r.att}%</span>
            <span className="text-end">{r.rev}</span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted">
        {tx("One academy, one set of prices and policies · each branch runs its own week")}
      </p>
    </ConsoleFrame>
  );
}

export function Pathway({ label }: MockProps) {
  const tx = useTx();
  const steps = [
    { s: tx("Foundation"), age: "U6–U8", n: 140, c: "bg-programme-youth" },
    { s: tx("Development"), age: "U9–U12", n: 260, c: "bg-programme-team" },
    { s: tx("Performance"), age: "U13–U16", n: 150, c: "bg-programme-individual" },
    { s: tx("Elite squad"), age: "U17+", n: 34, c: "bg-programme-elite" },
  ];
  return (
    <ConsoleFrame label={label} path="Programmes / Pathway">
      <p className="type-h3">{tx("Player pathway")}</p>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
        {steps.map((s, i) => (
          <div key={s.s} className="flex flex-1 items-center gap-2 sm:flex-col sm:items-stretch">
            <div className={cn(tile, "relative flex flex-1 flex-col gap-1 overflow-hidden ps-4")}>
              <span className={cn("absolute inset-y-0 start-0 w-1", s.c)} />
              <span className="font-semibold">{s.s}</span>
              <span className="text-[11px] text-muted">{s.age}</span>
              <span className="type-data text-[15px] tabular-nums whitespace-nowrap">{s.n}</span>
            </div>
            {i < steps.length - 1 ? (
              <span aria-hidden className="text-muted sm:hidden">
                ↓
              </span>
            ) : null}
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted">
        {tx("Promotion needs a head-coach review · every move is kept on the athlete’s record")}
      </p>
    </ConsoleFrame>
  );
}

export function TrialsFunnel({ label }: MockProps) {
  const tx = useTx();
  const stages = [
    [tx("Trial requests"), 86, 100],
    [tx("Trial attended"), 64, 74],
    [tx("Offer sent"), 41, 48],
    [tx("Enrolled & paid"), 33, 38],
  ] as const;
  return (
    <ConsoleFrame label={label} path="Enquiries / Trials">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Trials · last 30 days")}</p>
        <span className="text-[11px] text-muted">{tx("From your website form")}</span>
      </div>
      {stages.map(([s, n, w]) => (
        <div key={s} className="flex items-center gap-3">
          <span className="w-28 shrink-0 text-[11px] text-muted">{s}</span>
          <span className="h-6 flex-1">
            <span
              className="flex h-full items-center rounded-(--radius) bg-accent-soft px-2 text-[11px] font-semibold text-accent-soft-foreground tabular-nums whitespace-nowrap"
              style={{ width: `${w}%` }}
            >
              {n}
            </span>
          </span>
        </div>
      ))}
      <div className={cn(tile, "flex items-center justify-between")}>
        <span>{tx("12 trials booked for Saturday")}</span>
        <span className="font-semibold text-link">{tx("Open list")}</span>
      </div>
    </ConsoleFrame>
  );
}

/* ─── Clubs ──────────────────────────────────────────────────────────────── */

export function SquadsFixtures({ label }: MockProps) {
  const tx = useTx();
  const fixtures = [
    { team: tx("U11 Blues"), vs: tx("Home · Sat 09:00"), avail: [11, 2, 1] },
    { team: tx("U13 Whites"), vs: tx("Away · Sat 11:30"), avail: [9, 3, 4] },
    { team: "U15", vs: tx("Home · Sun 10:00"), avail: [14, 1, 0] },
  ];
  return (
    <ConsoleFrame label={label} path="Club / Fixtures">
      <p className="type-h3">{tx("This weekend")}</p>
      {fixtures.map((f) => (
        <div key={f.team} className={cn(tile, "flex flex-wrap items-center justify-between gap-2")}>
          <div>
            <p className="font-semibold">{f.team}</p>
            <p className="text-[11px] text-muted">{f.vs}</p>
          </div>
          <div className="flex gap-1 text-[10px] font-semibold tabular-nums whitespace-nowrap">
            <span className="rounded-full bg-success-soft px-2 py-0.5 text-success-soft-foreground">
              {tx("{n} available", { n: f.avail[0]! })}
            </span>
            <span className="rounded-full bg-default px-2 py-0.5">
              {tx("{n} out", { n: f.avail[1]! })}
            </span>
            {f.avail[2] ? (
              <span className="rounded-full bg-warning-soft px-2 py-0.5 text-warning-soft-foreground">
                {tx("{n} no reply", { n: f.avail[2] })}
              </span>
            ) : null}
          </div>
        </div>
      ))}
      <p className="text-[11px] text-muted">
        {tx("Pick the squad from who’s available · families get the kit and meet time")}
      </p>
    </ConsoleFrame>
  );
}

export function ClubMembership({ label }: MockProps) {
  const tx = useTx();
  return (
    <ConsoleFrame label={label} path="Club / Memberships">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Season renewals")}</p>
        <span className="type-data text-[13px] tabular-nums whitespace-nowrap">214 / 260</span>
      </div>
      <Meter value={82} />
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          [tx("Player"), tx("AED 1,200 / season"), "168"],
          [tx("Junior social"), tx("AED 300 / season"), "31"],
          [tx("Family add-on"), tx("AED 150 / season"), "15"],
        ].map(([p, price, n]) => (
          <div key={p} className={cn(tile, "flex flex-col gap-1")}>
            <span className="font-semibold">{p}</span>
            <span className="text-[11px] text-muted">{price}</span>
            <span className="type-data text-[15px] tabular-nums whitespace-nowrap">{n}</span>
          </div>
        ))}
      </div>
      <div className={cn(tile, "flex items-center justify-between")}>
        <span className="flex items-center gap-2">
          <Status kind="warning">{tx("Not renewed")}</Status> {tx("46 members")}
        </span>
        <span className="font-semibold text-link">{tx("Send reminder")}</span>
      </div>
    </ConsoleFrame>
  );
}

export function TeamManagers({ label }: MockProps) {
  const tx = useTx();
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Team manager · U13 Whites")}</p>
      <p className="type-title text-[22px] italic">{tx("Hi, Faisal")}</p>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">{tx("You can")}</p>
        <ul className="mt-1.5 flex flex-col gap-1 text-[12px] text-muted">
          {[
            tx("See your squad and fixtures"),
            tx("Message U13 families"),
            tx("Record match availability"),
          ].map((x) => (
            <li key={x} className="flex items-center gap-2">
              <Lean /> {x}
            </li>
          ))}
        </ul>
      </div>
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">{tx("You can’t")}</p>
        <p className="text-[12px] text-muted">{tx("See payments, medical notes or other teams")}</p>
      </div>
      <div className="flex items-center justify-between rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <span className="text-[12px]">{tx("Safeguarding check")}</span>
        <Status kind="ok">{tx("Verified")}</Status>
      </div>
      <div className="mt-auto flex h-9 items-center justify-center rounded-(--radius) bg-accent text-[13px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
        {tx("Message the squad")}
      </div>
    </Phone>
  );
}

/* ─── Schools ────────────────────────────────────────────────────────────── */

export function TermTimetable({ label }: MockProps) {
  const tx = useTx();
  const days = [tx("Mon"), tx("Tue"), tx("Wed"), tx("Thu"), tx("Fri")];
  const slots = [
    { day: 0, t: tx("Y3 Football"), c: "bg-programme-team" },
    { day: 1, t: tx("Y5 Swimming"), c: "bg-programme-aquatic" },
    { day: 2, t: tx("Y4 Gymnastics"), c: "bg-programme-individual" },
    { day: 3, t: tx("Y6 Basketball"), c: "bg-programme-team" },
    { day: 4, t: tx("After-school club"), c: "bg-programme-community" },
  ];
  return (
    <ConsoleFrame label={label} path="School / Term 2 timetable">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">{tx("Term 2 · 12 weeks")}</p>
        <span className="text-[11px] text-muted">{tx("Half-term and exam weeks skipped")}</span>
      </div>
      <div className="grid gap-1.5 sm:grid-cols-5">
        {days.map((d, i) => (
          <div
            key={d}
            className="flex min-w-0 items-center gap-2 sm:flex-col sm:items-stretch sm:gap-1.5"
          >
            <span className="type-label w-9 shrink-0 text-muted sm:w-auto sm:text-center">{d}</span>
            <div
              className={cn(
                "relative flex min-w-0 flex-1 items-baseline justify-between gap-2 overflow-hidden sm:block sm:min-h-16 rounded-[6px] bg-surface-secondary p-1.5 ps-2.5",
              )}
            >
              <span className={cn("absolute inset-y-0 start-0 w-1", slots[i]!.c)} />
              <span className="block text-[10px] leading-tight font-semibold">{slots[i]!.t}</span>
              <span className="block text-[10px] text-muted">14:10</span>
            </div>
          </div>
        ))}
      </div>
      <div className="flex gap-1">
        {Array.from({ length: 12 }, (_, i) => (
          <span
            key={i}
            className={cn("h-2 flex-1 rounded-sm", i === 5 ? "bg-default" : "bg-mark")}
          />
        ))}
      </div>
      <p className="text-[11px] text-muted">{tx("Week 6 is half-term: no sessions, no charges")}</p>
    </ConsoleFrame>
  );
}

export function SchoolInvoice({ label }: MockProps) {
  const tx = useTx();
  return (
    <ConsoleFrame label={label} path="Finance / Invoices / INV-2031">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="type-h3">{tx("Invoice to the school")}</p>
          <p className="text-[11px] text-muted">
            {tx("Bill to: Oakfield Primary (example) · PO 4471")}
          </p>
        </div>
        <Status kind="info">{tx("Net 30")}</Status>
      </div>
      <div className="overflow-hidden rounded-[6px] border border-separator">
        {[
          [tx("PE curriculum · Y3–Y6 · 48 sessions"), tx("AED 14,400")],
          [tx("Swimming · Y5 · 12 sessions"), tx("AED 4,800")],
          [tx("Half-term (week 6)"), tx("AED 0")],
        ].map(([l, a]) => (
          <div
            key={l}
            className="flex justify-between gap-3 border-b border-separator px-3 py-2 last:border-0"
          >
            <span className="min-w-0">{l}</span>
            <span className="shrink-0 tabular-nums whitespace-nowrap">{a}</span>
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between">
        <span className="text-muted">{tx("Total for term 2")}</span>
        <span className="type-data text-[16px] font-semibold tabular-nums whitespace-nowrap">
          {tx("AED 19,200")}
        </span>
      </div>
      <p className="text-[11px] text-muted">
        {tx("After-school club is billed to families separately")}
      </p>
    </ConsoleFrame>
  );
}

export function CoachCover({ label }: MockProps) {
  const tx = useTx();
  return (
    <ConsoleFrame label={label} path="Staff / Cover">
      <p className="type-h3">{tx("Thursday cover")}</p>
      <div className={cn(tile, "flex items-center justify-between gap-2")}>
        <span className="flex items-center gap-2">
          <Avatar name={tx("Karim")} />
          <span>
            <span className="font-semibold">{tx("Karim")}</span>{" "}
            <span className="text-muted">{tx("· Y6 Basketball")}</span>
          </span>
        </span>
        <Status kind="warning">{tx("Off sick")}</Status>
      </div>
      <p className="text-[11px] text-muted">{tx("Suggested cover · qualified and checked")}</p>
      {[
        [tx("Dana"), tx("Basketball L2 · free 14:00–16:00")],
        [tx("Sami"), tx("Multi-sport · free after 14:30")],
      ].map(([n, d], i) => (
        <div key={n} className={cn(tile, "flex items-center justify-between gap-2")}>
          <span className="flex items-center gap-2">
            <Avatar name={n!} />
            <span className="flex flex-col">
              <span className="font-semibold">{n}</span>
              <span className="text-[11px] text-muted">{d}</span>
            </span>
          </span>
          {i === 0 ? (
            <span className="rounded-(--radius) bg-accent px-2 py-1 text-[11px] font-semibold text-accent-foreground shadow-[0_0_0_1.5px_var(--keyline)]">
              {tx("Assign")}
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-link">{tx("Assign")}</span>
          )}
        </div>
      ))}
      <div className="flex items-center gap-2 text-[11px] text-muted">
        <Status kind="ok">{tx("Checks valid")}</Status>{" "}
        {tx("School contact is notified automatically")}
      </div>
    </ConsoleFrame>
  );
}

/* ─── Swim schools ───────────────────────────────────────────────────────── */

export function LaneSets({ label }: MockProps) {
  const tx = useTx();
  const lanes = [
    { l: 1, g: tx("Level 1 · Water confidence"), n: 6, c: "bg-programme-youth" },
    { l: 2, g: tx("Level 2 · Floats & glides"), n: 6, c: "bg-programme-aquatic" },
    { l: 3, g: tx("Level 4 · Front crawl"), n: 8, c: "bg-programme-aquatic" },
    { l: 4, g: tx("Squad · 4×50 free"), n: 10, c: "bg-programme-elite" },
  ];
  return (
    <ConsoleFrame label={label} path="Pool A / Sat 09:00">
      <div className="flex items-center justify-between">
        <p className="type-h3">{tx("Pool A · lanes")}</p>
        <span className="text-[11px] text-muted">{tx("25 m · 4 lanes")}</span>
      </div>
      <div className="flex flex-col gap-1.5 rounded-[6px] bg-programme-aquatic/10 p-2">
        {lanes.map((l) => (
          <div
            key={l.l}
            className="relative flex items-center gap-3 rounded-(--radius) bg-surface px-3 py-2"
          >
            <span className="type-data w-5 text-muted tabular-nums whitespace-nowrap">{l.l}</span>
            <span className={cn("h-4 w-1", l.c)} />
            <span className="min-w-0 flex-1 truncate font-semibold">{l.g}</span>
            <span className="text-[11px] text-muted tabular-nums whitespace-nowrap">
              {l.n}/{l.l === 4 ? 10 : l.l === 3 ? 8 : 6}
            </span>
          </div>
        ))}
      </div>
      <div className={cn(tile)}>
        <p className="font-semibold">{tx("Lane 4 set")}</p>
        <p className="text-[11px] text-muted">
          {tx("200 warm-up · 4×50 free on 1:10 · 100 kick · 200 easy")}
        </p>
      </div>
    </ConsoleFrame>
  );
}

export function PbTimes({ label }: MockProps) {
  const tx = useTx();
  const times = [
    { e: "50 m freestyle", t: "0:41.82", pb: true, d: "−1.06" },
    { e: "50 m backstroke", t: "0:49.30", pb: false, d: "+0.40" },
    { e: "100 m freestyle", t: "1:32.15", pb: true, d: "−2.31" },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Times · Lina")}</p>
      <p className="type-title text-[22px] italic">{tx("Club gala")}</p>
      {times.map((x) => (
        <div
          key={x.e}
          className="flex items-center justify-between rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)"
        >
          <div>
            <p className="text-[12px] font-semibold">{tx(x.e)}</p>
            <p className="type-data text-[18px] tabular-nums whitespace-nowrap">{x.t}</p>
          </div>
          <span className="flex flex-col items-end gap-1">
            {x.pb ? (
              <span className="rounded-full bg-volt px-2 py-0.5 text-[10px] font-semibold text-ink shadow-[0_0_0_1.5px_var(--keyline)]">
                {tx("PB")}
              </span>
            ) : null}
            <span className="text-[11px] text-muted tabular-nums whitespace-nowrap">{x.d}</span>
          </span>
        </div>
      ))}
      <div className="rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <p className="text-[12px] font-semibold">{tx("50 m free · this season")}</p>
        <div className="mt-2 flex h-12 items-end gap-1">
          {[70, 64, 60, 58, 52, 46].map((h, i) => (
            <span
              key={i}
              className={cn("flex-1 rounded-t-sm", i === 5 ? "bg-mark" : "bg-default")}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </div>
    </Phone>
  );
}

export function LevelBadges({ label }: MockProps) {
  const tx = useTx();
  const skills = [
    [tx("Push and glide 5 m"), true],
    [tx("Front crawl 10 m"), true],
    [tx("Back float 10 s"), true],
    [tx("Tread water 30 s"), false],
  ] as const;
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Level 3 · Hana")}</p>
      <div className="flex items-center gap-3 rounded-[6px] bg-night p-3 text-chalk">
        <span className="flex size-14 items-center justify-center rounded-full bg-programme-aquatic font-display text-[26px] font-black italic">
          3
        </span>
        <span className="flex flex-col">
          <span className="text-[14px] font-semibold">{tx("3 of 4 skills")}</span>
          <span className="type-label text-volt">{tx("One to go for level 4")}</span>
        </span>
      </div>
      {skills.map(([s, ok]) => (
        <div
          key={s}
          className="flex items-center justify-between rounded-[6px] bg-surface p-2.5 shadow-(--surface-shadow)"
        >
          <span className="text-[12px]">{s}</span>
          {ok ? (
            <Status kind="ok">{tx("Signed off")}</Status>
          ) : (
            <Status kind="info">{tx("Working on")}</Status>
          )}
        </div>
      ))}
      <div className="mt-auto flex gap-1.5">
        {[1, 2, 3, 4, 5].map((l) => (
          <span
            key={l}
            className={cn(
              "flex h-8 flex-1 items-center justify-center rounded-(--radius) text-[12px] font-semibold tabular-nums",
              l <= 3 ? "bg-programme-aquatic text-chalk" : "bg-default text-muted",
            )}
          >
            {l}
          </span>
        ))}
      </div>
    </Phone>
  );
}

/* ─── Multi-sport centres ────────────────────────────────────────────────── */

export function SportProgrammes({ label }: MockProps) {
  const tx = useTx();
  const rows = [
    { s: tx("Football"), groups: 14, card: tx("Rating card"), c: "bg-programme-team" },
    { s: tx("Swimming"), groups: 22, card: tx("Times & levels"), c: "bg-programme-aquatic" },
    { s: tx("Tennis"), groups: 8, card: tx("Skill ladder"), c: "bg-programme-individual" },
    { s: tx("Karate"), groups: 6, card: tx("Belt grading"), c: "bg-programme-combat" },
  ];
  return (
    <ConsoleFrame label={label} path="Programmes">
      <p className="type-h3">{tx("Programmes by sport")}</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.s} className={cn(tile, "relative flex flex-col gap-1 overflow-hidden ps-4")}>
            <span className={cn("absolute inset-y-0 start-0 w-1", r.c)} />
            <span className="font-semibold">{r.s}</span>
            <span className="text-[11px] text-muted">
              {tx("{n} groups · {card}", { n: r.groups, card: r.card })}
            </span>
          </div>
        ))}
      </div>
      <p className="text-[11px] text-muted">
        {tx("Each sport keeps its own terms, levels and progress card")}
      </p>
    </ConsoleFrame>
  );
}

export function VenueClash({ label }: MockProps) {
  const tx = useTx();
  const hours = ["16:00", "17:00", "18:00", "19:00"];
  const rows = [
    {
      v: tx("Sports hall"),
      b: [
        [tx("Basketball U12"), 0, 2, "bg-programme-team"],
        [tx("Karate"), 2, 2, "bg-programme-combat"],
      ],
    },
    { v: tx("Pool"), b: [[tx("Swim L1–L3"), 0, 3, "bg-programme-aquatic"]] },
    { v: tx("Court 1"), b: [[tx("Tennis U10"), 1, 2, "bg-programme-individual"]] },
  ] as const;
  return (
    <ConsoleFrame label={label} path="Venues / Wednesday">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">{tx("Venues · Wed")}</p>
        <Status kind="warning">{tx("1 clash")}</Status>
      </div>
      <div className="grid grid-cols-[72px_1fr] gap-x-2 gap-y-1.5">
        <span />
        <div className="grid grid-cols-4 text-[10px] text-muted">
          {hours.map((h) => (
            <span key={h}>{h}</span>
          ))}
        </div>
        {rows.map((r) => (
          <div key={r.v} className="contents">
            <span className="truncate text-[11px] font-semibold">{r.v}</span>
            <div className="relative grid h-7 grid-cols-4 rounded-(--radius) bg-surface-secondary">
              {r.b.map(([t, start, span, c]) => (
                <span
                  key={t}
                  className={cn(
                    "absolute inset-y-0.5 truncate rounded-sm px-1.5 text-[10px] leading-6 font-semibold text-chalk",
                    c,
                  )}
                  style={{ insetInlineStart: `${start * 25}%`, width: `calc(${span * 25}% - 2px)` }}
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className={cn(tile, "flex items-center justify-between gap-2")}>
        <span>{tx("Futsal 18:00 wants the sports hall")}</span>
        <span className="font-semibold text-link">{tx("Move to Court 2")}</span>
      </div>
    </ConsoleFrame>
  );
}

export function FamilyBundle({ label }: MockProps) {
  const tx = useTx();
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("One family · three sports")}</p>
      <p className="type-title text-[22px] italic">{tx("Term 2 bill")}</p>
      {[
        { n: tx("Omar"), s: tx("Football"), a: tx("AED 546"), c: "bg-programme-team" },
        { n: tx("Lina"), s: tx("Swimming"), a: tx("AED 390"), c: "bg-programme-aquatic" },
        { n: tx("Hana"), s: tx("Karate"), a: tx("AED 310"), c: "bg-programme-combat" },
      ].map((x) => (
        <div
          key={x.n}
          className="relative flex items-center justify-between rounded-[6px] bg-surface py-2.5 ps-4 pe-3 shadow-(--surface-shadow)"
        >
          <span className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[6px]", x.c)} />
          <span className="text-[12px]">
            <span className="font-semibold">{x.n}</span> · {x.s}
          </span>
          <span className="type-data text-[12px] tabular-nums whitespace-nowrap">{x.a}</span>
        </div>
      ))}
      <div className="flex items-center justify-between rounded-[6px] bg-success-soft p-3 text-success-soft-foreground">
        <span className="text-[12px] font-semibold">{tx("Sibling discount · 10%")}</span>
        <span className="type-data text-[12px] tabular-nums whitespace-nowrap">
          {tx("− AED 125")}
        </span>
      </div>
      <div className="mt-auto flex items-center justify-between border-t border-separator pt-3">
        <span className="text-[12px] text-muted">{tx("One payment")}</span>
        <span className="type-data text-[18px] font-semibold tabular-nums whitespace-nowrap">
          {tx("AED 1,121")}
        </span>
      </div>
    </Phone>
  );
}

/* ─── Gyms & activity centres ────────────────────────────────────────────── */

export function ClassTimetable({ label }: MockProps) {
  const tx = useTx();
  const classes = [
    { t: tx("Kids parkour"), time: "16:00", c: "bg-programme-individual", left: 3 },
    { t: tx("Toddler gym"), time: "16:30", c: "bg-programme-youth", left: 0 },
    { t: tx("Teen strength"), time: "17:30", c: "bg-programme-elite", left: 6 },
    { t: tx("Family climbing"), time: "18:30", c: "bg-programme-community", left: 2 },
  ];
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("Classes · today")}</p>
      <div className="flex gap-1.5 text-[11px] font-semibold">
        {[tx("Mon"), tx("Tue"), tx("Wed"), tx("Thu"), tx("Fri")].map((d, i) => (
          <span
            key={d}
            className={cn(
              "flex-1 rounded-(--radius) py-1 text-center",
              i === 2 ? "bg-foreground text-background" : "bg-default",
            )}
          >
            {d}
          </span>
        ))}
      </div>
      {classes.map((c) => (
        <div
          key={c.t}
          className="relative flex items-center justify-between rounded-[6px] bg-surface py-2.5 ps-4 pe-3 shadow-(--surface-shadow)"
        >
          <span className={cn("absolute inset-y-0 start-0 w-1 rounded-s-[6px]", c.c)} />
          <span className="flex flex-col">
            <span className="text-[12px] font-semibold">{c.t}</span>
            <span className="text-[11px] text-muted tabular-nums whitespace-nowrap">
              {tx("{time} · {n} min", { time: c.time, n: 45 })}
            </span>
          </span>
          {c.left === 0 ? (
            <span className="text-[11px] font-semibold text-link">{tx("Join waitlist")}</span>
          ) : (
            <span className="rounded-(--radius) bg-accent px-2 py-1 text-[11px] font-semibold text-accent-foreground">
              {tx("Book")}
            </span>
          )}
        </div>
      ))}
    </Phone>
  );
}

export function CapacityWaitlist({ label }: MockProps) {
  const tx = useTx();
  return (
    <ConsoleFrame label={label} path="Classes / Toddler gym 16:30">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="type-h3">{tx("Toddler gym · 16:30")}</p>
        <Status kind="warning">{tx("Full")}</Status>
      </div>
      <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
        {Array.from({ length: 12 }, (_, i) => (
          <span key={i} className="h-6 rounded-(--radius) bg-mark" />
        ))}
      </div>
      <p className="text-[11px] text-muted tabular-nums whitespace-nowrap">
        {tx("12 of 12 places · 2 coaches · ratio 1:6")}
      </p>
      <div className={cn(tile, "flex flex-col gap-2")}>
        <p className="font-semibold">{tx("Waitlist")}</p>
        {[tx("Rayan"), tx("Mia"), tx("Isa")].map((n, i) => (
          <div key={n} className="flex items-center justify-between">
            <span className="flex items-center gap-2">
              <span className="type-data w-4 text-muted tabular-nums whitespace-nowrap">
                {i + 1}
              </span>
              {n}
            </span>
            <span className="text-[11px] text-muted">
              {i === 0 ? tx("Offered · 2h to accept") : tx("Waiting")}
            </span>
          </div>
        ))}
      </div>
    </ConsoleFrame>
  );
}

export function Passes({ label }: MockProps) {
  const tx = useTx();
  return (
    <Phone className="light" label={label}>
      <p className="type-label text-muted">{tx("My passes")}</p>
      <div className="flex flex-col gap-3 rounded-[6px] bg-night p-4 text-chalk">
        <div className="flex items-center justify-between">
          <span className="type-label text-volt">{tx("10-class pass")}</span>
          <span className="text-[11px] text-chalk/70">{tx("Rayan")}</span>
        </div>
        <div className="flex gap-1">
          {Array.from({ length: 10 }, (_, i) => (
            <span
              key={i}
              className={cn("h-3 flex-1 rounded-sm", i < 6 ? "bg-volt" : "bg-chalk/20")}
            />
          ))}
        </div>
        <span className="text-[12px] tabular-nums whitespace-nowrap">
          {tx("4 classes left · expires 30 Nov")}
        </span>
      </div>
      <div className="flex flex-col items-center gap-2 rounded-[6px] bg-surface p-4 shadow-(--surface-shadow)">
        <div className="grid size-24 grid-cols-6 gap-0.5 rounded-sm bg-surface p-1">
          {Array.from({ length: 36 }, (_, i) => (
            <span
              key={i}
              className={cn(
                "rounded-[1px]",
                (i * 7 + (i % 5)) % 3 === 0 ? "bg-foreground" : "bg-transparent",
              )}
            />
          ))}
        </div>
        <span className="text-[11px] text-muted">
          {tx("Scan at the door, or tap your wristband")}
        </span>
      </div>
      <div className="mt-auto flex items-center justify-between rounded-[6px] bg-surface p-3 shadow-(--surface-shadow)">
        <span className="text-[12px]">{tx("Monthly unlimited")}</span>
        <span className="text-[11px] font-semibold text-link">{tx("Upgrade")}</span>
      </div>
    </Phone>
  );
}
