"use client";

import { cn } from "@heroui/styles";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { AiEngineItem, AiEngineSection, UiLabels } from "@/lib/marketing/content";

import { Badge } from "../badge";
import { Icon } from "../icon";
import { cardCls } from "../sections/shell";

/** Seconds for one dot to cross a connector. */
const TRAVEL = 1.8;
/** Milliseconds between highlight steps inside a column. */
const STEP = 1100;

/**
 * Data dots travelling along a connector. Horizontal between columns on wide screens,
 * vertical when the diagram stacks. Static (evenly spaced dots) under reduced motion or
 * while the diagram is off screen.
 */
function Flow({ animate, vertical }: { animate: boolean; vertical: boolean }) {
  const prop = vertical ? "top" : "left";
  return (
    <div
      aria-hidden
      className={cn(
        "relative mx-auto",
        vertical ? "h-14 w-4 lg:hidden" : "hidden h-4 w-full self-center lg:block",
      )}
    >
      <span
        className={cn(
          "absolute rounded-full bg-separator",
          vertical
            ? "inset-y-0 left-1/2 w-0.5 -translate-x-1/2"
            : "inset-x-0 top-1/2 h-0.5 -translate-y-1/2",
        )}
      />
      {[0, 1, 2].map((i) =>
        animate ? (
          <motion.span
            key={i}
            animate={{ [prop]: ["0%", "100%"], opacity: [0, 1, 1, 0] }}
            className={cn(
              "absolute size-2 rounded-full bg-mark",
              vertical ? "left-1/2 -translate-x-1/2" : "top-1/2 -translate-y-1/2",
            )}
            initial={{ [prop]: "0%", opacity: 0 }}
            transition={{
              duration: TRAVEL,
              delay: (i * TRAVEL) / 3,
              ease: "linear",
              repeat: Infinity,
              times: [0, 0.15, 0.85, 1],
            }}
          />
        ) : (
          <span
            key={i}
            className={cn(
              "absolute size-2 rounded-full bg-mark",
              vertical ? "left-1/2 -translate-x-1/2" : "top-1/2 -translate-y-1/2",
            )}
            style={{ [prop]: `${25 * (i + 1)}%` }}
          />
        ),
      )}
      {/* Arrow head */}
      <span
        className={cn(
          "absolute size-0 border-transparent",
          vertical
            ? "-bottom-1 left-1/2 -translate-x-1/2 border-x-[5px] border-t-[6px] border-t-separator"
            : "top-1/2 -right-1 -translate-y-1/2 border-y-[5px] border-l-[6px] border-l-separator rtl:right-auto rtl:-left-1 rtl:rotate-180",
        )}
      />
    </div>
  );
}

function Column({
  label,
  step,
  items,
  active,
  later,
  children,
}: {
  label: string;
  /** Badge text for items marked `later`. */
  later: string;
  step: number;
  items: AiEngineItem[];
  active: number | null;
  children?: ReactNode;
}) {
  const headingId = `ai-engine-col-${step}`;
  return (
    <div aria-labelledby={headingId} className="flex flex-col gap-3" role="group">
      <h3 className="type-label flex items-center gap-2 text-muted" id={headingId}>
        <span className="flex size-5 items-center justify-center rounded-full bg-default text-[10px] text-foreground tabular-nums">
          {step}
        </span>
        {label}
      </h3>
      <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
        {items.map((item, i) => {
          const on = active === i;
          return (
            <li
              key={item.label}
              className={cn(
                "flex items-center gap-3 rounded-(--radius) border px-3 py-2 transition-colors duration-300 motion-reduce:transition-none",
                on ? "border-mark bg-accent-soft/60" : "border-separator bg-surface",
                item.later && "border-dashed",
              )}
            >
              <span
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-(--radius)",
                  on ? "bg-mark text-background" : "bg-default text-foreground",
                )}
              >
                <Icon className="size-4" name={item.icon} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">{item.label}</span>
                {item.note ? <span className="type-caption text-muted">{item.note}</span> : null}
              </span>
              {item.later ? <Badge tone="example">{later}</Badge> : null}
            </li>
          );
        })}
      </ul>
      {children}
    </div>
  );
}

/**
 * Academorix Intelligence engine: inputs → analysis → outputs. Dots flow along the
 * connectors and one item per column lights up in turn, so a visitor can follow a record
 * becoming an insight. Three columns on desktop; a vertical stack below `lg`.
 */
export function EngineDiagram({
  section,
  labels,
}: {
  section: AiEngineSection;
  labels: UiLabels["common"];
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-10% 0px" });
  const reduce = useReducedMotion();
  const animate = inView && !reduce;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!animate) return;
    const id = window.setInterval(() => setTick((t) => t + 1), STEP);
    return () => window.clearInterval(id);
  }, [animate]);

  // A record lights up in the inputs, then (one step later) an analysis, then an output.
  const at = (len: number, lag: number) => (animate ? (((tick - lag) % len) + len) % len : null);

  return (
    <div ref={ref} className={cn(cardCls, "flex flex-col gap-6 p-4 sm:p-6 md:p-8")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4 text-mark" name="sparkles" />
          Academorix Intelligence
        </p>
        <Badge>{section.badge}</Badge>
      </div>

      <div className="grid gap-2 lg:grid-cols-[1fr_56px_1fr_56px_1fr] lg:gap-3">
        <Column
          active={at(section.inputs.length, 0)}
          items={section.inputs}
          label={section.inputsLabel}
          later={labels.later}
          step={1}
        />
        <Flow animate={animate} vertical={false} />
        <Flow animate={animate} vertical />
        <Column
          active={at(section.analysis.length, 1)}
          items={section.analysis}
          label={section.analysisLabel}
          later={labels.later}
          step={2}
        >
          <p className="flex items-start gap-2 rounded-(--radius) bg-default px-3 py-2 text-sm">
            <Icon className="mt-0.5 size-4 shrink-0" name="heartPulse" />
            <span>{section.guardrail}</span>
          </p>
        </Column>
        <Flow animate={animate} vertical={false} />
        <Flow animate={animate} vertical />
        <Column
          active={at(section.outputs.length, 2)}
          items={section.outputs}
          label={section.outputsLabel}
          later={labels.later}
          step={3}
        />
      </div>

      <div className="flex flex-col gap-2 rounded-[6px] border border-separator bg-surface-secondary/60 p-4 sm:flex-row sm:items-start sm:gap-4">
        <span className="type-label shrink-0 text-muted">{labels.exampleInsight}</span>
        <div className="flex flex-col gap-1">
          <p className="font-semibold">{section.example.insight}</p>
          <p className="text-sm text-muted">
            <span className="font-semibold text-foreground">{labels.basedOn}</span>{" "}
            {section.example.basedOn}
          </p>
        </div>
      </div>
      <p className="type-caption text-muted">{section.note}</p>
    </div>
  );
}
