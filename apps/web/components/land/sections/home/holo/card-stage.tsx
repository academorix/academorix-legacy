"use client";

import { ArrowsRotateRight } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { cn } from "@heroui/styles";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import type { PlayerCardHoloSection } from "@/lib/marketing/content";

import { PlayerCardStageContext, type PlayerCardStage } from "../../../kit/player-card-client";

type Labels = PlayerCardHoloSection["labels"];

/** How long a card stays on the stage, and the wipe's two halves (the Player Card Lab's timings). */
const HOLD = 3500;
const HALF = 450;
const SETTLE = 520;

/**
 * The showcase of "A card worth earning" (Player Card Lab, the stage): one large card that plays
 * through the ten sports by itself, 3.5 s each, the tier-up wipe (three slanted bars in the new
 * metal) as the change. It waits while the pointer is over the card, a control has focus, the stage
 * is off screen or the tab is hidden; it stops for good when the visitor picks a card, turns the
 * card over or presses the Auto control; with reduced motion it never plays. The cards are rendered
 * on the server and passed in (`stage`, one per key); the shelf and the ladder sit in the row under
 * the stage, inside the same context so a shelf card can put itself on the stage.
 */
export function HoloCardStage({
  keys,
  stage,
  shelf,
  ladder,
  labels,
}: {
  keys: readonly string[];
  stage: readonly ReactNode[];
  /** "Pick a card": its heading, words and the shelf of cards (server-rendered). */
  shelf: ReactNode;
  /** "How a tier is earned" (server-rendered). */
  ladder: ReactNode;
  labels: Labels;
}) {
  const [index, setIndex] = useState(0);
  const [back, setBack] = useState(false);
  const [on, setOn] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [seen, setSeen] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [wipe, setWipe] = useState<PlayerCardStage["wipe"]>(null);
  const [lap, setLap] = useState(0);
  const timers = useRef<number[]>([]);
  const box = useRef<HTMLDivElement>(null);

  const clear = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
  };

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
    const io = new IntersectionObserver((es) => setSeen(es[0]?.isIntersecting ?? true), {
      threshold: 0.25,
    });
    if (box.current) io.observe(box.current);
    return () => {
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
      clear();
    };
  }, []);

  const held = hover || focus || !seen || hidden;
  const state = !on ? "off" : held ? "paused" : "on";

  const stop = useCallback(() => {
    clear();
    setOn(false);
    setBusy(false);
    setWipe(null);
  }, []);

  // Play: after 3.5 s the wipe crosses the card, the next sport arrives under it at the middle.
  useEffect(() => {
    if (!on || held || busy || keys.length < 2) return;
    const t = window.setTimeout(() => {
      const from = keys[index];
      const next = (index + 1) % keys.length;
      setBusy(true);
      setWipe({ key: from ?? "", half: "out" });
      timers.current.push(
        window.setTimeout(() => {
          setIndex(next);
          setBack(false);
          setWipe({ key: keys[next] ?? "", half: "in" });
          timers.current.push(
            window.setTimeout(() => {
              setWipe(null);
              setBusy(false);
              setLap((n) => n + 1);
            }, SETTLE),
          );
        }, HALF),
      );
    }, HOLD);
    return () => window.clearTimeout(t);
  }, [on, held, busy, index, keys]);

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

  return (
    <PlayerCardStageContext.Provider value={ctx}>
      <div
        ref={box}
        className="pch-stage"
        data-motion="roll"
        data-roll={lap === 0 && index === 0 ? "" : undefined}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocus(false);
        }}
        onFocus={() => setFocus(true)}
      >
        <span aria-hidden="true" className="pch-slash">
          <i />
          <i />
          <i />
        </span>
        <button
          aria-pressed={on}
          className="pch-auto"
          data-state={state}
          disabled={reduced}
          type="button"
          onClick={() => {
            clear();
            setBusy(false);
            setWipe(null);
            setOn((v) => !v);
          }}
        >
          <i aria-hidden="true" className="pch-adot" />
          <span className="sr-only">{labels.auto}: </span>
          <span>{labels.autoShort}</span>
          <em>
            {state === "off"
              ? labels.autoOff
              : state === "paused"
                ? labels.autoPaused
                : labels.autoOn}
          </em>
          <b
            key={`${lap}-${index}-${state}`}
            aria-hidden="true"
            data-run={state === "on" && !busy ? "" : undefined}
          />
        </button>
        <div
          className="pch-card"
          onPointerEnter={(e) => {
            if (e.pointerType !== "touch") setHover(true);
          }}
          onPointerLeave={() => setHover(false)}
        >
          {stage.map((node, i) => (i === index ? <div key={keys[i] ?? i}>{node}</div> : null))}
        </div>
        <div className="pch-ctrl">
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
          <p className="ld-small pch-hint text-muted">
            <span className="pch-hint-hover">{labels.hint}</span>
            <span className="pch-hint-touch">{labels.hintTouch ?? labels.hint}</span>
          </p>
        </div>
      </div>
      <div className={cn("pch-row2")}>
        {shelf}
        {ladder}
      </div>
    </PlayerCardStageContext.Provider>
  );
}
