"use client";

/**
 * `appFind` — from download to your academy (board LandAppSection): numbered steps beside an
 * iPhone that shows each step's screen. The steps advance on their own every few seconds; they
 * stop while the pointer or keyboard focus is on them, when the visitor picks a step or presses
 * pause, and never move under reduced motion.
 */
import { Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import Image from "next/image";
import { useEffect, useState, useSyncExternalStore } from "react";

import type { AppFindSection } from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Eyebrow, Title } from "../../kit/base";
import { PhoneFrame } from "../../kit/frames";

const STEP_MS = 4500;

const subscribeMotion = (cb: () => void) => {
  const m = window.matchMedia("(prefers-reduced-motion: reduce)");
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};
function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => true,
  );
}

export function AppFind({ section }: { section: AppFindSection }) {
  const id = section.anchor ?? section._key;
  const reduced = useReducedMotion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const count = section.steps.length;
  const playing = !reduced && !paused;

  useEffect(() => {
    if (!playing || held) return;
    const t = window.setTimeout(() => setActive((i) => (i + 1) % count), STEP_MS);
    return () => window.clearTimeout(t);
  }, [playing, held, active, count]);

  const first = section.steps[0]?.shot;
  return (
    <section
      aria-labelledby={`${id}-heading`}
      className={cn("ld-sec", section.tone === "muted" && "alt")}
      id={id}
    >
      <div
        className="ld-wrap grid items-center gap-(--ld-col-gap) min-[900px]:grid-cols-[minmax(0,1fr)_minmax(0,520px)]"
        onBlur={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onPointerEnter={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
      >
        <div className="flex min-w-0 flex-col items-start gap-4">
          {section.eyebrow ? <Eyebrow>{section.eyebrow}</Eyebrow> : null}
          <Title id={`${id}-heading`} mark={section.titleMark} size="h1">
            {section.title}
          </Title>
          {section.lede ? <p className="ld-lead text-muted">{section.lede}</p> : null}
          <ol className="mt-4 flex w-full max-w-[560px] list-none flex-col gap-1 p-0">
            {section.steps.map((s, i) => {
              const on = i === active;
              return (
                <li key={s._key ?? s.title}>
                  <button
                    aria-current={on ? "step" : undefined}
                    className={cn(
                      "ap-step flex w-full items-start gap-4 rounded-(--radius-lg) p-3 text-start transition-colors duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                      on
                        ? "bg-surface shadow-(--surface-shadow)"
                        : "hover:bg-default active:bg-surface-tertiary",
                    )}
                    type="button"
                    onClick={() => {
                      setActive(i);
                      setPaused(true);
                    }}
                  >
                    <span aria-hidden="true" className={cn("ap-num", on && "on")}>
                      {i + 1}
                    </span>
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <b className={cn("ld-h4", on ? "font-bold" : "font-semibold")}>{s.title}</b>
                      <span className="ld-small text-muted">{s.body}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          {reduced ? null : (
            <Button
              className="rounded-(--radius)"
              size="sm"
              variant="ghost"
              onPress={() => setPaused((p) => !p)}
            >
              {paused ? (
                <Play aria-hidden="true" className="size-4" />
              ) : (
                <Pause aria-hidden="true" className="size-4" />
              )}
              {paused ? section.playLabel : section.pauseLabel}
            </Button>
          )}
        </div>
        <div className="relative mx-auto w-full max-w-[320px]">
          <PhoneFrame theme={first ? (first.theme ?? SHOT_THEMES[first.src]) : undefined}>
            <div className="ap-screens">
              {section.steps.map((s, i) => (
                <Image
                  key={s.shot.src}
                  alt={s.shot.alt}
                  aria-hidden={i === active ? undefined : true}
                  className={cn(i === active ? "on" : undefined)}
                  height={s.shot.height}
                  priority={i === 0}
                  sizes="320px"
                  src={s.shot.src}
                  width={s.shot.width}
                />
              ))}
            </div>
          </PhoneFrame>
        </div>
      </div>
    </section>
  );
}
