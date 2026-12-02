import { useTrack } from "@academorix/analytics/react";
import { ChevronLeft, ChevronRight, Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import type { AuthContextKind, Slide } from "./slides";

/*
 * The brand panel's carousel — the WAI-ARIA APG carousel pattern (spec 044, Requirement 3):
 *
 *   - advances every 7 s; pauses while hovered, while anything inside has focus, and when the
 *     pause button is pressed (WCAG 2.2.2);
 *   - previous / next / pause and one dot per slide, all keyboard reachable;
 *   - reduced motion: the first slide, no automatic advance and no transition (3.5);
 *   - a live region announces the new slide's TITLE only, and only when the person moved it or
 *     rotation is paused (3.6) — automatic rotation is not read out;
 *   - right-to-left: the controls and the slide motion mirror (2.5).
 */

export const SLIDE_INTERVAL_MS = 7_000;

/** Whether `index` should move on by itself (pure; exported for tests). */
export function shouldAutoAdvance(s: {
  reducedMotion: boolean;
  paused: boolean;
  hovered: boolean;
  focused: boolean;
  count: number;
}): boolean {
  return !s.reducedMotion && !s.paused && !s.hovered && !s.focused && s.count > 1;
}

export function Carousel({
  slides,
  context,
  held = false,
}: {
  slides: readonly Slide[];
  context: AuthContextKind;
  /** The person is working in the form: hold rotation so nothing moves beside them. */
  held?: boolean;
}) {
  const { t, locale } = useI18n();
  const track = useTrack();
  const reducedMotion = useReducedMotion() ?? false;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [userMoved, setUserMoved] = useState(false);
  const seen = useRef(new Set<string>());
  const count = slides.length;
  const rtl = typeof document !== "undefined" && document.documentElement.dir === "rtl";
  void locale; // re-render on a language switch (direction may change)

  const auto = shouldAutoAdvance({
    reducedMotion,
    paused: paused || held,
    hovered,
    focused,
    count,
  });
  useEffect(() => {
    if (!auto) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % count), SLIDE_INTERVAL_MS);
    return () => window.clearTimeout(id);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `index` is the trigger: each new slide starts its own timer
  }, [auto, index, count]);

  const slide = slides[index % count]!;
  useEffect(() => {
    if (seen.current.has(slide.id)) return;
    seen.current.add(slide.id);
    track("auth_slide_viewed", { slide_id: slide.id, context });
  }, [slide.id, context, track]);

  const go = (next: number) => {
    setUserMoved(true);
    setIndex((next + count) % count);
  };
  const announce = paused || userMoved || reducedMotion;
  const dx = (rtl ? -1 : 1) * 24;

  return (
    <section
      aria-label={t("auth.carousel.label")}
      aria-roledescription={t("auth.carousel.roledescription")}
      className="flex h-full min-h-0 w-full flex-col"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      onFocus={() => setFocused(true)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* The slide may be taller than the room it has (a short window, a tall visual). It then
          starts at the top and is cut off at the bottom with a fade: centring it would push the
          heading up over the panel's label and the visual down over the controls. */}
      <div className="relative grid min-h-0 flex-1 overflow-hidden [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)]">
        <AnimatePresence initial={false} mode="wait">
          <motion.div
            key={slide.id}
            animate={{ opacity: 1, x: 0 }}
            aria-label={t("auth.carousel.slideOf", { n: index + 1, total: count })}
            aria-roledescription={t("auth.carousel.slide")}
            className="flex min-h-0 flex-col gap-8 [justify-content:safe_center] xl:gap-10 [@media(min-height:60rem)]:xl:gap-12"
            exit={reducedMotion ? { opacity: 1 } : { opacity: 0, x: -dx }}
            initial={reducedMotion ? false : { opacity: 0, x: dx }}
            role="group"
            transition={{ duration: reducedMotion ? 0 : 0.4, ease: [0.22, 1, 0.36, 1] }}
          >
            <div className="max-w-[40rem] space-y-4">
              <h2 className="auth-hero text-[clamp(2.75rem,min(4.4vw,7.5vh),4.75rem)]">
                {slide.title}
              </h2>
              <p className="max-w-[34rem] type-body-lg leading-relaxed text-muted xl:type-h3">
                {slide.body}
              </p>
            </div>
            <slide.Visual />
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Title only, and only when the change was the person's or rotation is stopped. */}
      <p aria-atomic aria-live={announce ? "polite" : "off"} className="sr-only">
        {announce ? slide.title : ""}
      </p>

      {count > 1 ? (
        <div className="mt-8 flex items-center gap-2">
          <Button
            isIconOnly
            aria-label={t(paused ? "auth.carousel.play" : "auth.carousel.pause")}
            className="rounded-full"
            size="sm"
            variant="secondary"
            onPress={() => setPaused((p) => !p)}
          >
            {paused ? (
              <Play aria-hidden className="size-4" />
            ) : (
              <Pause aria-hidden className="size-4" />
            )}
          </Button>
          <Button
            isIconOnly
            aria-label={t("auth.carousel.previous")}
            className="rounded-full"
            size="sm"
            variant="ghost"
            onPress={() => go(index - 1)}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <Button
            isIconOnly
            aria-label={t("auth.carousel.next")}
            className="rounded-full"
            size="sm"
            variant="ghost"
            onPress={() => go(index + 1)}
          >
            <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
          </Button>
          <div className="ms-2 flex items-center">
            {slides.map((s, i) => (
              <button
                key={s.id}
                aria-current={i === index ? "true" : undefined}
                aria-label={t("auth.carousel.goTo", { n: i + 1, title: s.title })}
                className="grid h-6 min-w-6 place-items-center rounded-full px-1 outline-none focus-visible:ring-2 focus-visible:ring-focus"
                type="button"
                onClick={() => go(i)}
              >
                <span
                  aria-hidden
                  className={clsx(
                    "relative block h-1.5 overflow-hidden rounded-full transition-all duration-300",
                    i === index ? "w-10 bg-foreground/20" : "w-1.5 bg-foreground/30",
                  )}
                >
                  {i === index ? (
                    // Time to the next slide while it rotates; a full bar while it is held.
                    <motion.span
                      key={`${slide.id}-${auto ? "run" : "hold"}`}
                      animate={{ scaleX: 1 }}
                      className="absolute inset-0 origin-left rounded-full bg-foreground rtl:origin-right"
                      initial={{ scaleX: auto ? 0 : 1 }}
                      transition={{ duration: auto ? SLIDE_INTERVAL_MS / 1000 : 0, ease: "linear" }}
                    />
                  ) : null}
                </span>
              </button>
            ))}
          </div>
          <span
            aria-hidden
            className="ms-auto font-mono type-data text-muted tabular-nums"
            dir="ltr"
          >
            {String(index + 1).padStart(2, "0")} / {String(count).padStart(2, "0")}
          </span>
        </div>
      ) : null}
    </section>
  );
}
