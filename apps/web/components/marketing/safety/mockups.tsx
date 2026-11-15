/**
 * Illustrative product mockups for the earlier safety sections still in use (ratio guard, data
 * protection). Pure presentation: each is wrapped in
 * `MockFrame` (role="img" + aria-label, inner markup hidden). No child faces anywhere —
 * people are pictogram tiles or abstract figures.
 */
import { Lock, Persons } from "@gravity-ui/icons";
import { cn } from "@heroui/styles";

import type { DataProtectionSection, RatioGuardSection } from "@/lib/marketing/content";

import { Status } from "../badge";
import { cardCls } from "../sections/shell";
import { MockFrame, MockHeader } from "./parts";

const sub = "rounded-[6px] bg-surface-secondary/70 p-3";

/* ------------------------------------------------------------- ratio guard */

export function RatioMockup({ section }: { section: RatioGuardSection }) {
  const s = section.session;
  return (
    <MockFrame
      label={`Illustration: ratio rules by age group (${section.rules.map((r) => `${r.group} ${r.ratio}`).join(", ")}), and the ${s.name} session flagged below ratio with ${s.athletes} athletes and ${s.coaches} of ${s.required} coaches, its start button blocked.`}
      plain
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_1.2fr]">
        <div className={cn(cardCls, "p-4")}>
          <MockHeader meta="Academy settings" title="Ratio rules" />
          <dl className="divide-y divide-separator">
            {section.rules.map((r) => (
              <div key={r.group} className="flex items-center justify-between gap-3 py-2">
                <dt className="text-sm">{r.group}</dt>
                <dd className="font-mono text-sm font-semibold tabular-nums">{r.ratio}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className={cn(cardCls, "flex flex-col gap-4 p-4 ring-1 ring-danger/40")}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">{s.name}</p>
              <p className="text-xs text-muted tabular-nums">{s.time}</p>
            </div>
            <Status kind="danger">Below ratio</Status>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className={sub}>
              <p className="type-label text-muted">Checked in</p>
              <p className="font-display text-4xl leading-none font-black tabular-nums">
                {s.athletes}
              </p>
            </div>
            <div className={sub}>
              <p className="type-label text-muted">Coaches</p>
              <p className="font-display text-4xl leading-none font-black tabular-nums">
                {s.coaches}
                <span className="text-xl text-muted">/{s.required}</span>
              </p>
            </div>
          </div>
          <div className="flex gap-1.5">
            {Array.from({ length: s.required }, (_, i) => (
              <span
                key={i}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center rounded-(--radius)",
                  i < s.coaches
                    ? "bg-(--programme-team-soft) text-(--programme-team-soft-foreground)"
                    : "border-2 border-dashed border-danger/50 text-danger",
                )}
              >
                {i < s.coaches ? (
                  <Persons className="size-4" />
                ) : (
                  <span className="text-xs font-bold">Needed</span>
                )}
              </span>
            ))}
          </div>
          <p className="text-xs text-muted">{section.blockedMessage}</p>
          <span className="inline-flex items-center justify-center gap-2 rounded-(--radius) bg-default px-4 py-2.5 text-sm font-semibold text-muted">
            <Lock className="size-4" /> Start session
          </span>
        </div>
      </div>
    </MockFrame>
  );
}

/* --------------------------------------------------------- data protection */

export function RecordMockup({ section }: { section: DataProtectionSection }) {
  const kept = section.record.filter((r) => r.kept).map((r) => r.field);
  const never = section.record.filter((r) => !r.kept).map((r) => r.field);
  return (
    <MockFrame
      label={`Illustration: an example child record. Kept: ${kept.join(", ")}. Never collected: ${never.join(", ")}.`}
    >
      <MockHeader meta="Example record" title="What a child's record holds" />
      <ul className="flex flex-col gap-2">
        {section.record.map((r) => (
          <li key={r.field} className="flex items-center justify-between gap-3">
            <span className={cn("text-sm", !r.kept && "text-muted line-through")}>{r.field}</span>
            {r.kept ? <Status kind="ok">Kept</Status> : <Status kind="info">Not collected</Status>}
          </li>
        ))}
      </ul>
    </MockFrame>
  );
}
