"use client";

import { Button, Label, TextArea, TextField } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useState } from "react";

import { Status } from "../../badge";
import { Icon } from "../../icon";
import { BasedOn, MockFrame, MockHeading } from "./parts";

const ATTENTION = [
  {
    name: "Omar",
    action: "Check in before warm-up",
    kind: "warning" as const,
    tag: "Attendance",
    basedOn: "attendance fell 30% in 4 weeks (10 → 7 sessions); two RSVPs unanswered.",
  },
  {
    name: "Lina",
    action: "Ready for a step up in rondos",
    kind: "ok" as const,
    tag: "Progress",
    basedOn: "first touch up in 3 assessments running (2 → 4 of 5).",
  },
];

const PLAN = [
  { min: "10", drill: "Rondo 4 v 1, two-touch", focus: "First touch" },
  { min: "15", drill: "Scan-and-receive gates", focus: "Scanning" },
  { min: "20", drill: "3 v 2 to mini goals", focus: "Decisions" },
  { min: "15", drill: "Small-sided game", focus: "Free play" },
];

const DRAFT =
  "Hi Omar's family, we've missed Omar at a few sessions lately and the team misses him too. Thursday is a fun small-sided game night. Is there anything we can help with? Coach Karim";

type Step = "draft" | "editing" | "approved";

const STEPS: { key: Step | "sent"; label: string }[] = [
  { key: "draft", label: "Draft" },
  { key: "approved", label: "Coach approves" },
  { key: "sent", label: "Sent" },
];

/**
 * Coach assistant preview: who needs attention, the session plan, voice notes and a
 * parent-update draft that only moves on when the coach approves it. Nothing is sent.
 */
export function CoachMockup() {
  const [step, setStep] = useState<Step>("draft");
  const [text, setText] = useState(DRAFT);
  const reached = step === "approved" ? 1 : 0;

  return (
    <MockFrame context="U12 Falcons · Tuesday 17:00" icon="flag" title="Coach assistant">
      <section aria-label="Who needs attention" className="flex flex-col gap-2">
        <MockHeading>Before today&apos;s session: who needs attention</MockHeading>
        <ul className="flex flex-col gap-2">
          {ATTENTION.map((a) => (
            <li
              key={a.name}
              className="flex flex-col gap-1.5 rounded-(--radius) border border-separator p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm">
                  <span className="font-semibold">{a.name}</span>
                  <span className="text-muted"> · {a.action}</span>
                </p>
                <Status kind={a.kind}>{a.tag}</Status>
              </div>
              <BasedOn>{a.basedOn}</BasedOn>
            </li>
          ))}
        </ul>
      </section>

      <section aria-label="Suggested session plan" className="flex flex-col gap-2">
        <MockHeading>Suggested session plan · 60 min</MockHeading>
        <ol className="flex flex-col divide-y divide-separator rounded-(--radius) border border-separator">
          {PLAN.map((p) => (
            <li key={p.drill} className="flex items-center gap-3 px-3 py-2 text-sm">
              <span className="w-12 shrink-0 font-semibold tabular-nums">{p.min} min</span>
              <span className="min-w-0 flex-1">{p.drill}</span>
              <span className="hidden shrink-0 rounded-full bg-default px-2 py-0.5 text-[11px] sm:inline">
                {p.focus}
              </span>
            </li>
          ))}
        </ol>
        <BasedOn>
          curriculum week 6, plus the team&apos;s two weakest attributes: first touch and scanning.
        </BasedOn>
      </section>

      <p className="flex items-center gap-2 rounded-(--radius) bg-default px-3 py-2 text-sm">
        <Icon className="size-4 shrink-0 text-mark" name="mic" />
        <span>
          Voice note (0:48) → <span className="font-semibold">3 assessment entries</span> ready to
          review
        </span>
      </p>

      <section
        aria-label="Parent update draft"
        className="flex flex-col gap-3 rounded-(--radius) border border-separator p-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <MockHeading>Parent update · draft</MockHeading>
          <ol aria-label="Approval steps" className="flex items-center gap-1 text-[11px]">
            {STEPS.map((s, i) => (
              <li
                key={s.key}
                aria-current={i === reached ? "step" : undefined}
                className={cn(
                  "flex items-center gap-1 rounded-full px-2 py-0.5",
                  i < reached || (i === reached && step === "approved")
                    ? "bg-success-soft text-success-soft-foreground"
                    : i === reached
                      ? "bg-default font-semibold text-foreground"
                      : "text-muted",
                )}
              >
                {s.label}
              </li>
            ))}
          </ol>
        </div>

        {step === "editing" ? (
          <TextField
            className="flex flex-col gap-1.5"
            value={text}
            variant="secondary"
            onChange={setText}
          >
            <Label className="text-xs">Edit the draft</Label>
            <TextArea rows={4} />
          </TextField>
        ) : (
          <p className="text-sm leading-relaxed">{text}</p>
        )}
        <BasedOn>3 missed sessions and the coach&apos;s note from 18 September.</BasedOn>

        <div aria-live="polite" className="flex flex-wrap items-center gap-2">
          {step === "approved" ? (
            <>
              <Status kind="ok">Approved by coach</Status>
              <span className="type-caption text-muted">Preview only: nothing is sent.</span>
              <Button
                className="rounded-(--radius)"
                size="sm"
                variant="ghost"
                onPress={() => setStep("draft")}
              >
                Reset
              </Button>
            </>
          ) : (
            <>
              <Button
                className="rounded-(--radius)"
                size="sm"
                variant="secondary"
                onPress={() => setStep(step === "editing" ? "draft" : "editing")}
              >
                {step === "editing" ? "Done editing" : "Edit"}
              </Button>
              <Button
                className="rounded-(--radius)"
                size="sm"
                variant="outline"
                onPress={() => setStep("approved")}
              >
                <Icon className="size-4" name="check" />
                Approve
              </Button>
            </>
          )}
        </div>
      </section>
    </MockFrame>
  );
}
