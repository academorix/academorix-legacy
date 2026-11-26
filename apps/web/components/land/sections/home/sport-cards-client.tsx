"use client";

import { ArrowsRotateRight, Pause, Play } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import type { HomeSportCardsSection } from "@/lib/marketing/content";

import { PlayerCardStageContext, type PlayerCardStage } from "../../kit/player-card-client";

type Labels = HomeSportCardsSection["labels"];

/** How long a sport holds the stage, and the wipe's two halves (the Player Card Lab's timings). */
const HOLD = 3500;
const HALF = 450;
const SETTLE = 520;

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
    <button
      aria-label={playing ? labels.pause : labels.play}
      aria-pressed={!playing}
      className="hsc-pause ld-press"
      type="button"
      onClick={p.toggle}
    >
      {playing ? (
        <Pause aria-hidden="true" className="size-3.5" />
      ) : (
        <Play aria-hidden="true" className="size-3.5 rtl:-scale-x-100" />
      )}
      <span>{playing ? labels.pauseShort : labels.playShort}</span>
    </button>
  );
}

/**
 * The stage of "Every sport, one card": the shelf (server-rendered, in the kit's Rail) and the
 * large card. It plays one loop through the ten sports, 3.5 s each: the lime ring on the shelf card,
 * the shelf scrolling to keep it in view, and the large card changing with the tier-up wipe; then it
 * rests on the first sport. It waits while the pointer is over it, a control has focus, it is off
 * screen or the tab is hidden; it stops for good when the visitor drags, scrolls, uses the arrows or
 * the keys on the shelf, picks a card, turns the large card or presses pause. With reduced motion it
 * never plays.
 */
export function SportStage({
  keys,
  stage,
  shelf,
  captions,
  labels,
}: {
  keys: readonly string[];
  stage: readonly ReactNode[];
  shelf: ReactNode;
  captions: { name: string; what: string }[];
  labels: Labels;
}) {
  const [index, setIndex] = useState(0);
  const [back, setBack] = useState(false);
  const [on, setOn] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wipe, setWipe] = useState<PlayerCardStage["wipe"]>(null);
  const timers = useRef<number[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const clear = useCallback(() => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      setReduced(mq.matches);
      if (mq.matches) setOn(false);
    };
    sync();
    mq.addEventListener("change", sync);
    const vis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", vis);
    const io = new IntersectionObserver((es) => setSeen(Boolean(es[0]?.isIntersecting)), {
      threshold: 0.35,
    });
    if (box.current) io.observe(box.current);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
      clear();
    };
  }, [clear]);

  /** Scroll the shelf so card `i` is in view: it moves only once the card passes the third place. */
  const follow = useCallback((i: number) => {
    const row = box.current?.querySelector<HTMLElement>(".ld-rail-row");
    if (!row) return;
    const items = row.children;
    const target = items[Math.max(0, i - 2)] as HTMLElement | undefined;
    const first = items[0] as HTMLElement | undefined;
    if (!target || !first) return;
    const delta = target.getBoundingClientRect().left - first.getBoundingClientRect().left;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    row.scrollTo({ left: delta, behavior: reduce ? "auto" : "smooth" });
  }, []);

  const stop = useCallback(() => {
    clear();
    setOn(false);
    setBusy(false);
    setWipe(null);
  }, [clear]);

  const waiting = held || !seen || hidden;

  // One loop: after 3.5 s the wipe crosses the card and the next sport arrives under it. When the
  // loop comes round to the first sport it rests there.
  useEffect(() => {
    if (!on || waiting || busy || keys.length < 2) return;
    const t = window.setTimeout(() => {
      const from = keys[index];
      const next = (index + 1) % keys.length;
      setBusy(true);
      setWipe({ key: from ?? "", half: "out" });
      timers.current.push(
        window.setTimeout(() => {
          setIndex(next);
          setBack(false);
          follow(next);
          setWipe({ key: keys[next] ?? "", half: "in" });
          timers.current.push(
            window.setTimeout(() => {
              setWipe(null);
              setBusy(false);
              if (next === 0) setOn(false);
            }, SETTLE),
          );
        }, HALF),
      );
    }, HOLD);
    return () => window.clearTimeout(t);
  }, [on, waiting, busy, index, keys, follow]);

  const ctx = useMemo<PlayerCardStage>(
    () => ({
      active: keys[index] ?? "",
      back,
      setBack,
      wipe,
      sway: on && seen && !hidden && !reduced,
      pick: (key) => {
        stop();
        const i = keys.indexOf(key);
        if (i >= 0) setIndex(i);
        setBack(false);
      },
      touched: stop,
    }),
    [keys, index, back, wipe, on, seen, hidden, reduced, stop],
  );

  const play = useMemo<Play>(
    () => ({
      on,
      held,
      reduced,
      toggle: () => {
        clear();
        setBusy(false);
        setWipe(null);
        setOn((v) => !v);
      },
    }),
    [on, held, reduced, clear],
  );

  /** A visitor moving the shelf themself (drag, wheel, arrows, keys) ends the loop. */
  const fromShelf = (target: EventTarget) =>
    target instanceof Element && Boolean(target.closest(".ld-rail-row, .ld-rail-arrow"));

  const cap = captions[index];

  return (
    <PlayerCardStageContext.Provider value={ctx}>
      <PlayContext.Provider value={play}>
        <div
          ref={box}
          className="hsc-body"
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false);
          }}
          onFocus={() => setHeld(true)}
          onKeyDownCapture={(e) => {
            if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && fromShelf(e.target)) stop();
          }}
          onPointerCancel={() => undefined}
          onPointerDownCapture={(e) => {
            if (fromShelf(e.target)) stop();
          }}
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") setHeld(true);
          }}
          onPointerLeave={() => setHeld(false)}
          onTouchStartCapture={(e) => {
            if (fromShelf(e.target)) stop();
          }}
          onWheelCapture={(e) => {
            if (fromShelf(e.target)) stop();
          }}
        >
          <div className="hsc-shelf">{shelf}</div>
          <div className="hsc-big">
            <div className="hsc-card">
              {stage.map((node, i) => (i === index ? <div key={keys[i] ?? i}>{node}</div> : null))}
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
                className="rounded-(--radius) whitespace-nowrap"
                size="sm"
                variant="outline"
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
