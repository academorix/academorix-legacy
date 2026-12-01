import { ChevronLeft, ChevronRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { clsx } from "clsx";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";

import { findAnchor } from "@/components/platform/guide-anchor";
import { SpotlightRing } from "@/components/platform/ui-tools/spotlight";
import { useI18n } from "@/components/i18n/i18n";

import {
  ANCHOR_WAIT_MS,
  arrowStep,
  bubblePlacement,
  playerReducer,
  samePath,
  scrollBehaviour,
  startPlayer,
  stepAnnouncement,
  type PlayerEvent,
  type PlayerState,
  type PlayerStep,
  type Rect,
} from "./guide-player-model";

/*
 * The one guide player (plan ai-full-scope §15): spotlight, bubble, dots, Back / Next / Later,
 * route changes, waiting for an anchor, RTL, reduced motion and screen-reader announcements. The
 * welcome tour (onboarding/welcome-tour.tsx), AI guides (answer blocks and saved guides through
 * `GuideHost`), coach marks (`GuideBubble` inline, help/coach-mark.tsx) and the section stories
 * (`GuideProgress` + `arrowStep`, platform/story-dialog.tsx) all use these pieces, so a guide looks
 * and behaves the same wherever it comes from. Rules are pure in guide-player-model.ts.
 *
 * It never presses a control: a `wait_for_action` step shows "Press here" and goes on only when the
 * person presses the control themself. The bubble is a non-modal dialog (the page stays usable),
 * Escape is Later, arrow keys follow reading order, and every step is announced politely.
 */

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

/** The dots and "n of total" under a guide (also the story dialog's). */
export function GuideProgress({
  index,
  total,
  label,
}: {
  index: number;
  total: number;
  label: string;
}) {
  return (
    <div className="flex w-full items-center gap-3">
      <div aria-hidden className="flex flex-1 gap-1">
        {Array.from({ length: total }, (_, i) => (
          <span
            key={i}
            className={clsx("h-1 flex-1 rounded-control", i <= index ? "bg-mark" : "bg-separator")}
          />
        ))}
      </div>
      <span className="type-small shrink-0 text-muted tabular-nums">{label}</span>
    </div>
  );
}

export interface GuideLabels {
  back: string;
  next: string;
  done: string;
  later: string;
  progress: (n: number, total: number) => string;
}

/** The guide's card: title, body, dots and Back / Next / Later (a non-modal dialog). */
export function GuideBubble({
  title,
  body,
  index,
  total,
  labels,
  canNext = true,
  extra,
  testId,
  style,
  onBack,
  onNext,
  onLater,
  inline = false,
}: {
  title: string;
  body?: string;
  index: number;
  total: number;
  labels: GuideLabels;
  /** Next is off while the step waits for the person's own press. */
  canNext?: boolean;
  extra?: ReactNode;
  testId?: string;
  style?: React.CSSProperties;
  onBack?: () => void;
  onNext: () => void;
  onLater: () => void;
  /** A coach mark: sits under its control, one step, no dots. */
  inline?: boolean;
}) {
  const { dir } = useI18n();
  const titleId = useId();
  const last = index >= total - 1;
  return (
    <div
      aria-labelledby={inline ? undefined : titleId}
      aria-modal={inline ? undefined : false}
      className={clsx(
        "w-[min(22rem,calc(100vw-2rem))] rounded-surface border border-separator bg-overlay p-4 text-start shadow-overlay",
        inline ? "absolute end-0 top-full z-20 mt-2 w-64 p-3" : "fixed z-[71]",
      )}
      data-testid={testId}
      dir={dir}
      role={inline ? "note" : "dialog"}
      style={style}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onLater();
          return;
        }
        if (inline) return;
        const step = arrowStep(e.key, dir === "rtl" ? "rtl" : "ltr");
        if (step === 1 && canNext) onNext();
        if (step === -1 && index > 0) onBack?.();
      }}
    >
      {inline ? null : (
        <div className="mb-3">
          <GuideProgress index={index} label={labels.progress(index + 1, total)} total={total} />
        </div>
      )}
      {inline ? null : (
        <h2 className="type-title type-h4" id={titleId}>
          {title}
        </h2>
      )}
      {body ? (
        <p className={clsx(inline ? "type-small text-foreground" : "mt-1 text-muted")}>{body}</p>
      ) : null}
      {extra ? <div className="mt-3 flex flex-wrap gap-2">{extra}</div> : null}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        {inline ? null : (
          <Button
            isDisabled={index === 0 || !onBack}
            size="sm"
            variant="secondary"
            onPress={() => onBack?.()}
          >
            <ChevronLeft aria-hidden className="size-4 rtl:-scale-x-100" />
            {labels.back}
          </Button>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {inline ? null : (
            <Button size="sm" variant="ghost" onPress={onLater}>
              {labels.later}
            </Button>
          )}
          <Button isDisabled={!canNext} size="sm" variant="primary" onPress={onNext}>
            {last || inline ? labels.done : labels.next}
            {last || inline ? null : (
              <ChevronRight aria-hidden className="size-4 rtl:-scale-x-100" />
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export interface GuidePlayerProps {
  steps: readonly PlayerStep[];
  labels: GuideLabels;
  /** Per step: extra buttons under the body ("Try it"). */
  extra?: (index: number) => ReactNode;
  testId?: string;
  /** Resume at this step (the welcome tour starts at the first step not seen). */
  startIndex?: number;
  /** The person moved to another step (Back / Next / a press). */
  onStep?: (index: number, from: number) => void;
  onEnd: (how: "done" | "later", index: number) => void;
}

/** Plays a guide over the console: route changes, spotlight, bubble, announcements. */
export function GuidePlayer({
  steps,
  labels,
  extra,
  testId,
  startIndex = 0,
  onStep,
  onEnd,
}: GuidePlayerProps) {
  const { dir, t } = useI18n();
  const location = useLocation();
  const navigate = useNavigate();
  // The reducer is inline: React runs queued actions during render with the reducer of that
  // render, so it reads the current path directly (no ref written while rendering).
  const [state, dispatch] = useReducer(
    (s: PlayerState, e: PlayerEvent) => playerReducer(steps, s, e, location.pathname),
    undefined,
    () => startPlayer(steps, location.pathname, startIndex),
  );
  const [rect, setRect] = useState<Rect | null>(null);
  const [live, setLive] = useState("");
  const bubble = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 352, height: 200 });
  const step = steps[state.index];
  const prev = useRef(state.index);

  // Ended: tell the host once.
  useEffect(() => {
    if (state.ended) onEnd(state.ended, state.index);
  }, [state.ended, state.index, onEnd]);

  // Step changed: tell the host.
  useEffect(() => {
    if (prev.current !== state.index) onStep?.(state.index, prev.current);
    prev.current = state.index;
  }, [state.index, onStep]);

  // A step on another page: go there (the person's own router), then wait for its anchor.
  useEffect(() => {
    if (state.phase !== "route" || !step?.path) return;
    if (samePath(step.path, location.pathname)) dispatch({ type: "routeReady" });
    else void navigate(step.path);
  }, [state.phase, step?.path, location.pathname, navigate]);

  // Waiting for the anchor: look for it until it shows, else go on without a spotlight.
  useEffect(() => {
    if (state.phase !== "anchor" || !step?.anchor) return;
    const started = Date.now();
    const id = window.setInterval(() => {
      const el = findAnchor(step.anchor!);
      if (el) {
        el.scrollIntoView({ block: "center", behavior: scrollBehaviour(reducedMotion()) });
        dispatch({ type: "anchorFound" });
      } else if (Date.now() - started > ANCHOR_WAIT_MS) dispatch({ type: "anchorMissing" });
    }, 150);
    return () => window.clearInterval(id);
  }, [state.phase, step?.anchor]);

  // Shown: follow the anchor's box; a press step listens for the person's own press.
  useLayoutEffect(() => {
    if (state.phase !== "shown" || !step) return;
    const el = step.anchor && !state.missing ? findAnchor(step.anchor) : null;
    const update = () => {
      const r = el?.getBoundingClientRect();
      setRect(r ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
      if (bubble.current)
        setSize({ width: bubble.current.offsetWidth, height: bubble.current.offsetHeight });
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    const pressed = () => dispatch({ type: "anchorPressed" });
    if (el && step.kind === "wait_for_action") el.addEventListener("click", pressed);
    // oxlint-disable-next-line react/set-state-in-effect -- announced once the step's anchor is measured and wired, in the same pass
    setLive(stepAnnouncement(step, state.index, steps.length, labels.progress));
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
      el?.removeEventListener("click", pressed);
    };
  }, [state.phase, state.index, state.missing, step, steps.length, labels]);

  const later = useCallback(() => dispatch({ type: "later" }), []);
  if (state.ended || !step || typeof document === "undefined") return null;
  const shown = state.phase === "shown";
  const place = bubblePlacement(
    shown ? rect : null,
    { width: window.innerWidth, height: window.innerHeight },
    size,
    dir === "rtl" ? "rtl" : "ltr",
  );
  const waiting = step.kind === "wait_for_action" && !state.missing;
  return createPortal(
    <>
      {shown && rect ? (
        <SpotlightRing
          box={rect}
          label={waiting ? step.title : ""}
          pressHere={waiting}
          reducedMotion={reducedMotion()}
        />
      ) : null}
      {shown ? (
        <div ref={bubble}>
          <GuideBubble
            body={step.body}
            canNext={!waiting}
            extra={extra?.(state.index)}
            index={state.index}
            labels={labels}
            // rtl-physical: viewport coordinates from getBoundingClientRect (RTL handled in the maths)
            style={{ top: place.top, left: place.left }}
            testId={testId}
            title={step.title}
            total={steps.length}
            onBack={() => dispatch({ type: "back" })}
            onLater={later}
            onNext={() => dispatch({ type: "next" })}
          />
        </div>
      ) : (
        <p className="sr-only" role="status">
          {t("console.guides.loading")}
        </p>
      )}
      <p aria-atomic aria-live="polite" className="sr-only">
        {live}
      </p>
    </>,
    document.body,
  );
}
