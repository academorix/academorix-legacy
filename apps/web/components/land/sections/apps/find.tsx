"use client";

/**
 * `appFind` — from download to your academy (board LandAppSection): numbered steps beside an
 * iPhone that shows each step's screen, with the step's cards floating beside the phone on wide
 * screens. It opens on step 2 as the board does, then advances every few seconds; it stops while
 * the pointer or keyboard focus is on it, when the visitor picks a step or presses pause, and never
 * moves under reduced motion. Every screen and card is drawn from the start and only faded, so
 * nothing moves the layout.
 */
import { Globe, Magnifier, Palette, Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import Image from "next/image";
import {
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
  type SVGProps,
} from "react";

import type { AppFindCallout, AppFindSection } from "@/lib/marketing/content";
import { SHOT_THEMES } from "@/lib/marketing/shot-themes";

import { Eyebrow, Picto, Title } from "../../kit/base";
import { PhoneFrame } from "../../kit/frames";

const STEP_MS = 4500;
/** The board opens on "Find your academy". */
const FIRST = 1;

const CALLOUT_ICON: Record<AppFindCallout["icon"], ComponentType<SVGProps<SVGSVGElement>>> = {
  search: Magnifier,
  palette: Palette,
  globe: Globe,
};
const CALLOUT_PLACE: Record<AppFindCallout["place"], string> = {
  start: "start-0 top-[38%]",
  "end-top": "end-0 top-[14%]",
  "end-bottom": "end-0 top-[64%]",
};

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
  const count = section.steps.length;
  const [active, setActive] = useState(Math.min(FIRST, count - 1));
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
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
        className="ld-wrap grid items-center gap-x-14 gap-y-12 min-[1100px]:grid-cols-[minmax(0,1fr)_600px]"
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
          <ol className="mt-2 flex w-full max-w-[560px] list-none flex-col gap-1 p-0">
            {section.steps.map((s, i) => {
              const on = i === active;
              return (
                <li key={s._key ?? s.title}>
                  <button
                    aria-current={on ? "step" : undefined}
                    className={cn(
                      "ap-step grid w-full grid-cols-[40px_minmax(0,1fr)] items-start gap-4 rounded-(--radius-lg) py-4 ps-4 pe-5 text-start transition-[background-color,box-shadow] duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                      on
                        ? "bg-surface shadow-(--surface-shadow)"
                        : "hover:bg-surface/60 active:bg-surface-secondary",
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
                      <b className="ap-step-t">{s.title}</b>
                      <span className="ap-step-b text-muted">{s.body}</span>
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
        <div className="relative mx-auto w-full max-w-[600px]">
          <div className="mx-auto w-full max-w-[340px]">
            <PhoneFrame theme={first ? (first.theme ?? SHOT_THEMES[first.src]) : undefined}>
              <div className="ap-screens">
                {section.steps.map((s, i) => (
                  <Image
                    key={s.shot.src}
                    alt={s.shot.alt}
                    aria-hidden={i === active ? undefined : true}
                    className={cn(i === active ? "on" : undefined)}
                    height={s.shot.height}
                    priority={i === FIRST}
                    sizes="340px"
                    src={s.shot.src}
                    width={s.shot.width}
                  />
                ))}
              </div>
            </PhoneFrame>
          </div>
          {section.steps.flatMap((s, i) =>
            (s.callouts ?? []).map((c) => {
              const I = CALLOUT_ICON[c.icon];
              return (
                <div
                  key={`${s._key ?? i}-${c._key ?? c.title}`}
                  aria-hidden="true"
                  className={cn(
                    "ap-float max-[1099px]:hidden",
                    CALLOUT_PLACE[c.place],
                    i === active ? "on" : undefined,
                  )}
                >
                  <Picto size="sm">
                    <I />
                  </Picto>
                  <span className="flex flex-col">
                    {c.title}
                    <small dir="auto">{c.detail}</small>
                  </span>
                </div>
              );
            }),
          )}
        </div>
      </div>
    </section>
  );
}
