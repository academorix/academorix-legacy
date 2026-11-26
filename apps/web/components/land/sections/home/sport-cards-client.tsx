"use client";

import { ArrowsRotateRight, Pause, Play } from "@gravity-ui/icons";
import { Button, ToggleButton } from "@heroui/react";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { HomeSportCardsSection } from "@/lib/marketing/content";

import { useDemoInView, useLoop } from "../../kit/in-view";
import { PlayerCardStageContext, type PlayerCardStage } from "../../kit/player-card-client";

type Labels = HomeSportCardsSection["labels"];

/** How long a sport holds the stage, and the wipe's two halves (the Player Card Lab's timings). */
const HOLD = 3500;
const HALF = 450;
const SETTLE = 520;
/** From one change of sport to the next: the hold plus the wipe. */
const EVERY = HOLD + HALF + SETTLE;
/** How far a finger moves (px) before its direction counts. */
const SLOP = 10;

/** Fetch and decode a card's picture ahead of its first showing (ACA-2382), at low priority. */
function warm(src: string) {
  const img = new window.Image();
  img.decoding = "async";
  try {
    (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
  } catch {
    /* older browsers: the default priority */
  }
  img.src = src;
  img.decode().catch(() => {
    /* a picture that fails to decode loads again when it is shown */
  });
}

/** When the browser is idle (or soon, where it has no idle callback). */
function whenIdle(fn: () => void): () => void {
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(fn, { timeout: 1500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(fn, 200);
  return () => window.clearTimeout(id);
}

/**
 * One large card on the stage. Memoised, so a switch only re-renders the two wrappers whose `shown`
 * changes; a card stays mounted once it has been on the stage, was the next one or was mounted
 * ahead while the browser was idle, so a switch is a class change, never a mount (ACA-2382).
 */
const StageCard = memo(function StageCard({ shown, node }: { shown: boolean; node: ReactNode }) {
  return (
    <div className="hsc-slot" hidden={!shown}>
      {node}
    </div>
  );
});

interface Play {
  on: boolean;
  held: boolean;
  reduced: boolean;
  toggle: () => void;
}
const PlayContext = createContext<Play | null>(null);

/**
 * The pause control that sits in the shelf's bar: "Pause" while the shelf plays, "Play" once it has
 * stopped or rested. Its state is the stage's.
 */
export function PauseControl({ labels }: { labels: Labels }) {
  const p = useContext(PlayContext);
  if (!p || p.reduced) return null;
  const playing = p.on;
  return (
    <ToggleButton
      // the stage's own control: focus on it never holds the loop (kit/in-view.ts)
      data-demo-free=""
      aria-label={playing ? labels.pause : labels.play}
      isSelected={!playing}
      size="sm"
      variant="ghost"
      onChange={p.toggle}
    >
      {playing ? (
        <Pause aria-hidden="true" className="size-3.5" />
      ) : (
        <Play aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
      )}
      <span>{playing ? labels.pauseShort : labels.playShort}</span>
    </ToggleButton>
  );
}

/**
 * The stage of "Every sport, one card": the shelf (server-rendered, in the kit's Rail) and the
 * large card. It goes round the ten sports for as long as it is on screen (the landing's loop rule,
 * kit/in-view.ts, ACA-2384): the first change 1.2 s after it comes into view, then one every 3.5 s
 * plus the wipe; the lime ring on the shelf card, the shelf scrolling to keep it in view, and the
 * large card changing with the tier-up wipe. It pauses while the pointer is over it, a control has
 * focus or the tab is hidden; off screen it goes back to the first sport, so it starts its round
 * again on return. It stops for good when the visitor drags, scrolls, uses the arrows or the keys
 * on the shelf, picks a card, turns the large card or presses pause. Only a sideways move counts:
 * the page scrolled up or down with the pointer or a finger on the shelf (a trackpad's wheel, a
 * swipe on a phone) leaves the loop playing. Pressing Play while the pointer is over the stage
 * plays it: the pause control never holds the loop. With reduced motion it never
 * plays. Once the stage is in view the cards' pictures are fetched and decoded while the browser is
 * idle, so the first switch to a card never waits for its picture (ACA-2382).
 */
export function SportStage({
  keys,
  stage,
  shelf,
  captions,
  photos,
  labels,
}: {
  keys: readonly string[];
  stage: readonly ReactNode[];
  shelf: ReactNode;
  captions: { name: string; what: string }[];
  /** Every card's picture, fetched and decoded ahead of its first showing. */
  photos: readonly string[];
  labels: Labels;
}) {
  const [index, setIndex] = useState(0);
  const [back, setBack] = useState(false);
  const [on, setOn] = useState(true);
  const [wipe, setWipe] = useState<PlayerCardStage["wipe"]>(null);
  // the stage cards mounted so far: the first, every one shown since, the next one, and (once the
  // stage has been in view) the rest, one per idle moment
  const [mounted, setMounted] = useState<ReadonlySet<number>>(() => new Set([0]));
  const box = useRef<HTMLDivElement>(null);
  const onRef = useRef(on);
  useEffect(() => {
    onRef.current = on;
  });

  /** Scroll the shelf so card `i` is in view: it moves only once the card passes the third place. */
  const follow = useCallback((i: number, instant = false) => {
    const row = box.current?.querySelector<HTMLElement>(".ld-rail-row");
    if (!row) return;
    const items = row.children;
    const target = items[Math.max(0, i - 2)] as HTMLElement | undefined;
    const first = items[0] as HTMLElement | undefined;
    if (!target || !first) return;
    const delta = target.getBoundingClientRect().left - first.getBoundingClientRect().left;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({ left: delta, behavior: reduce || instant ? "auto" : "smooth" });
  }, []);

  const demo = useDemoInView(box, {
    // Off screen a playing stage goes back to the first sport: it starts its round again on return.
    onLeave: () => {
      if (!onRef.current) return;
      setWipe(null);
      setBack(false);
      setIndex(0);
      follow(0, true);
    },
  });
  const { reduced, entered } = demo;

  const stop = useCallback(() => {
    setOn(false);
    setWipe(null);
  }, []);

  // The next card is mounted (hidden) ahead of the wipe, so it is ready when it arrives (state
  // adjusted while rendering, React's pattern for state that follows other state).
  const ahead = keys.length > 1 ? (index + 1) % keys.length : index;
  if (!mounted.has(index) || !mounted.has(ahead)) setMounted(new Set([...mounted, index, ahead]));

  // Once the stage has come into view, every card's picture is fetched and decoded while idle.
  useEffect(() => {
    if (!entered) return;
    return whenIdle(() => {
      for (const src of new Set(photos)) warm(src);
    });
  }, [entered, photos]);

  // ...and the stage cards not mounted yet are mounted, hidden, one per idle moment, so the first
  // pick of any card is a class change, never a mount on the click (ACA-2382).
  useEffect(() => {
    if (!entered) return;
    const next = keys.findIndex((_, i) => !mounted.has(i));
    if (next < 0) return;
    return whenIdle(() => setMounted((m) => new Set([...m, next])));
  }, [entered, keys, mounted]);

  // The loop: each step starts the wipe out of the card on the stage; the wipe's two halves follow.
  useLoop(
    { ...demo, running: demo.running && on && keys.length > 1 },
    {
      every: EVERY,
      onStep: () => {
        setWipe((w) => w ?? { key: keys[index] ?? "", half: "out" });
      },
    },
  );
  useEffect(() => {
    if (!wipe) return;
    if (wipe.half === "out") {
      const t = window.setTimeout(() => {
        const next = (keys.indexOf(wipe.key) + 1) % keys.length;
        setIndex(next);
        setBack(false);
        follow(next);
        setWipe({ key: keys[next] ?? "", half: "in" });
      }, HALF);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setWipe(null), SETTLE);
    return () => window.clearTimeout(t);
  }, [wipe, keys, follow]);

  const ctx = useMemo<PlayerCardStage>(
    () => ({
      active: keys[index] ?? "",
      back,
      setBack,
      wipe,
      sway: on && demo.running,
      pick: (key) => {
        stop();
        const i = keys.indexOf(key);
        if (i >= 0) setIndex(i);
        setBack(false);
      },
      touched: stop,
    }),
    [keys, index, back, wipe, on, demo.running, stop],
  );

  const play = useMemo<Play>(
    () => ({
      on,
      held: !demo.running && demo.inView,
      reduced,
      toggle: () => {
        setWipe(null);
        setOn((v) => !v);
      },
    }),
    [on, demo.running, demo.inView, reduced],
  );

  /** A visitor moving the shelf themself (drag, wheel, arrows, keys) ends the loop. */
  const fromShelf = (target: EventTarget) =>
    target instanceof Element && Boolean(target.closest(".ld-rail-row, .ld-rail-arrow"));
  /** Where a touch on the shelf began, until it shows which way it goes. */
  const touchAt = useRef<{ x: number; y: number } | null>(null);

  const cap = captions[index];

  return (
    <PlayerCardStageContext.Provider value={ctx}>
      <PlayContext.Provider value={play}>
        <div
          ref={box}
          className="hsc-body"
          onKeyDownCapture={(e) => {
            if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && fromShelf(e.target)) stop();
          }}
          onPointerDownCapture={(e) => {
            // an arrow always moves the shelf; on the row a finger is judged by the way it moves
            // (below), and a press with the mouse counts at once
            const arrow = e.target instanceof Element && e.target.closest(".ld-rail-arrow");
            if (arrow || (e.pointerType === "mouse" && fromShelf(e.target))) stop();
          }}
          onTouchStartCapture={(e) => {
            const t = e.touches[0];
            touchAt.current = t && fromShelf(e.target) ? { x: t.clientX, y: t.clientY } : null;
          }}
          onTouchMoveCapture={(e) => {
            const from = touchAt.current;
            const t = e.touches[0];
            if (!from || !t) return;
            const dx = Math.abs(t.clientX - from.x);
            const dy = Math.abs(t.clientY - from.y);
            if (Math.max(dx, dy) < SLOP) return;
            touchAt.current = null;
            if (dx > dy) stop();
          }}
          onWheelCapture={(e) => {
            // a page scrolled up or down over the shelf is not the shelf moved
            if (fromShelf(e.target) && Math.abs(e.deltaX) > Math.abs(e.deltaY)) stop();
          }}
        >
          <div className="hsc-shelf">{shelf}</div>
          <div className="hsc-big">
            <div className="hsc-card">
              {stage.map((node, i) =>
                i === index || mounted.has(i) ? (
                  <StageCard key={keys[i] ?? i} node={node} shown={i === index} />
                ) : null,
              )}
            </div>
            {cap ? (
              <p key={index} className="hsc-cap">
                <b>{cap.name}</b>
                <span>{cap.what}</span>
              </p>
            ) : null}
            <div className="hsc-ctrl">
              <Button
                aria-pressed={back}
                className="whitespace-nowrap"
                size="sm"
                variant="secondary"
                onPress={() => {
                  setBack((b) => !b);
                  stop();
                }}
              >
                <ArrowsRotateRight aria-hidden="true" className="size-4" />
                {back ? labels.showFront : labels.showBack}
              </Button>
              <p className="ld-small hsc-hint text-muted">
                <span className="hsc-hint-hover">{labels.hint}</span>
                <span className="hsc-hint-touch">{labels.hintTouch}</span>
              </p>
            </div>
          </div>
        </div>
      </PlayContext.Provider>
    </PlayerCardStageContext.Provider>
  );
}
