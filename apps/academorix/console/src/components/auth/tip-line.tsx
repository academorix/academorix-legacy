import { Pause, Play } from "@gravity-ui/icons";
import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

import { useI18n } from "@/components/i18n/i18n";

import { SLIDE_INTERVAL_MS } from "./carousel";
import type { Slide } from "./slides";

/*
 * The narrow layout's replacement for the carousel (spec 044, Requirement 3.7): the same slides'
 * titles and copy, no images, rotating every 7 s. It stops for good on the first interaction with
 * the form (`stopped`), on its own pause button (WCAG 2.2.2), and never moves under reduced
 * motion. Rotation is not announced (no live region): it is supplementary.
 */
export function TipLine({ slides, stopped }: { slides: readonly Slide[]; stopped: boolean }) {
  const { t } = useI18n();
  const reducedMotion = useReducedMotion() ?? false;
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const moving = !stopped && !paused && !reducedMotion && slides.length > 1;

  useEffect(() => {
    if (!moving) return;
    const id = window.setTimeout(() => setIndex((i) => (i + 1) % slides.length), SLIDE_INTERVAL_MS);
    return () => window.clearTimeout(id);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- `index` is the trigger: each new tip starts its own timer
  }, [moving, index, slides.length]);

  const slide = slides[index % slides.length];
  if (!slide) return null;
  return (
    <aside
      aria-label={t("auth.tipLine.label")}
      className="flex items-start gap-3 rounded-surface border border-separator bg-surface/80 p-3"
    >
      <div className="min-w-0 flex-1">
        <p className="type-small font-semibold">{slide.title}</p>
        <p className="type-small text-muted">{slide.body}</p>
      </div>
      {slides.length > 1 && !stopped && !reducedMotion ? (
        <button
          aria-label={t(paused ? "auth.carousel.play" : "auth.carousel.pause")}
          className="grid size-8 shrink-0 place-items-center rounded-control text-muted outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-focus"
          type="button"
          onClick={() => setPaused((p) => !p)}
        >
          {paused ? (
            <Play aria-hidden className="size-3.5" />
          ) : (
            <Pause aria-hidden className="size-3.5" />
          )}
        </button>
      ) : null}
    </aside>
  );
}
