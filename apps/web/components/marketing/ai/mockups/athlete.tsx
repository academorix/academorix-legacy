"use client";

import { cn } from "@heroui/styles";
import { useState } from "react";

import { Status } from "../../badge";
import { Icon } from "../../icon";
import { BasedOn, MockFrame, MockHeading } from "./parts";

type Mode = "teen" | "junior";

const CHOICES = [
  {
    key: "kicking",
    label: "Kicking",
    drill: "Pass a soft ball against a wall, 20 times with each foot. Count them out loud!",
    basedOn: "your coach's last assessment: weaker-foot passing 2 of 5.",
  },
  {
    key: "balance",
    label: "Balance",
    drill: "Stand on one foot and count to 20, then switch. Try it with your eyes closed.",
    basedOn: "your coach's last assessment: balance 2 of 5.",
  },
  {
    key: "speed",
    label: "Speed",
    drill: "Quick feet on the spot for 10 seconds, rest for 20. Do it five times.",
    basedOn: "your 3 fastest sprints this month.",
  },
] as const;

const segCls =
  "rounded-(--radius) px-3 py-1.5 text-sm font-medium transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

function TeenMode() {
  return (
    <>
      <p className="text-sm">
        Hi <span className="font-semibold">Sara</span>, here&apos;s your week.
      </p>
      <div className="flex flex-col gap-2 rounded-(--radius) border border-separator p-3">
        <MockHeading>This month&apos;s goal</MockHeading>
        <p className="text-sm font-semibold">50 m freestyle under 40 s</p>
        <div className="flex items-center gap-3">
          <div aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-default">
            <div className="h-full w-[70%] rounded-full bg-mark" />
          </div>
          <span className="text-xs tabular-nums">41.2 s → 40.0 s</span>
        </div>
        <BasedOn>your own times since June, not anyone else&apos;s.</BasedOn>
      </div>
      <div className="flex flex-col gap-2 rounded-(--radius) border border-separator p-3">
        <MockHeading>What to work on next</MockHeading>
        <p className="text-sm">
          <span className="font-semibold">Streamline off the wall.</span> Home drill: wall
          streamline holds, 3 × 20 s.
        </p>
        <BasedOn>last 3 assessments: streamline 2 of 5, everything else 3 or more.</BasedOn>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center gap-2 rounded-(--radius) border border-separator px-3 py-2 text-sm text-muted">
          <Icon className="size-4 shrink-0" name="comments" />
          Ask about your training…
        </div>
        <p className="type-caption text-muted">
          Guardrails on: training topics only. Your coach can see suggestions.
        </p>
      </div>
    </>
  );
}

function JuniorMode() {
  const [pick, setPick] = useState<(typeof CHOICES)[number]["key"] | null>(null);
  const chosen = CHOICES.find((c) => c.key === pick);
  return (
    <>
      <Status className="self-start" kind="info">
        Under-13 mode: choices only, no open chat
      </Status>
      <p className="text-sm">
        Hi <span className="font-semibold">Yusuf</span>! What do you want to practise today?
      </p>
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Choose what to practise">
        {CHOICES.map((c) => (
          <button
            key={c.key}
            aria-pressed={pick === c.key}
            className={cn(
              "flex flex-col items-center gap-1 rounded-[6px] border px-2 py-3 text-sm font-semibold transition-colors motion-reduce:transition-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
              pick === c.key
                ? "border-mark bg-accent-soft text-accent-soft-foreground"
                : "border-separator hover:bg-default",
            )}
            type="button"
            onClick={() => setPick(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="min-h-[96px]">
        {chosen ? (
          <div className="flex flex-col gap-2 rounded-(--radius) border border-separator p-3">
            <MockHeading>Your home drill</MockHeading>
            <p className="text-sm">{chosen.drill}</p>
            <BasedOn>{chosen.basedOn}</BasedOn>
          </div>
        ) : (
          <p className="type-caption text-muted">
            Pick one to see a short drill you can do at home.
          </p>
        )}
      </div>
    </>
  );
}

/** Athlete assistant preview with the 13+ and structured under-13 modes. */
export function AthleteMockup() {
  const [mode, setMode] = useState<Mode>("teen");
  return (
    <div className="flex w-full flex-col gap-3">
      <div
        aria-label="Athlete age mode"
        className="flex gap-1 self-start rounded-[6px] bg-default p-1"
        role="group"
      >
        {(
          [
            ["teen", "13 and over"],
            ["junior", "Under 13"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            aria-pressed={mode === k}
            className={cn(
              segCls,
              mode === k
                ? "bg-surface shadow-(--surface-shadow)"
                : "text-muted hover:text-foreground",
            )}
            type="button"
            onClick={() => setMode(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <MockFrame
        className="mx-auto max-w-md"
        context={mode === "teen" ? "Swimming · age 15" : "Football · age 9"}
        icon="target"
        title="Athlete assistant"
      >
        {mode === "teen" ? <TeenMode /> : <JuniorMode />}
      </MockFrame>
    </div>
  );
}
