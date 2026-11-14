"use client";

import {
  ArrowRotateLeft,
  ArrowUpRight,
  Hand,
  HandPointUp,
  PersonPlus,
  Play,
  Stop,
} from "@gravity-ui/icons";
import { buttonVariants, cn } from "@heroui/styles";
import Image from "next/image";
import {
  useCallback,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import type { StudioSandboxSection } from "@/lib/marketing/content";

/** A point on the pitch, in percent of its width (x) and height (y). */
interface Pt {
  x: number;
  y: number;
}
interface Token extends Pt {
  id: string;
  /** Shirt number (ours) or letter (theirs). */
  n: string;
  side: "us" | "them";
}

/* rtl-physical: pitch coordinates are physical; the board is drawn left to right in every language */
const START: Token[] = [
  { id: "u8", n: "8", side: "us", x: 24.7, y: 62.5 },
  { id: "u10", n: "10", side: "us", x: 61, y: 39 },
  { id: "tA", n: "A", side: "them", x: 50, y: 34 },
  { id: "tB", n: "B", side: "them", x: 72.7, y: 53 },
];
const START_END: Pt = { x: 57.5, y: 41.5 };
/** Players "Add a player" brings on, in turn, with where they start. */
const BENCH: Token[] = [
  { id: "u6", n: "6", side: "us", x: 38, y: 78 },
  { id: "u7", n: "7", side: "us", x: 40, y: 22 },
  { id: "u9", n: "9", side: "us", x: 80, y: 30 },
  { id: "u11", n: "11", side: "us", x: 78, y: 74 },
];
const clamp = (v: number) => Math.min(96, Math.max(4, v));
const STEP = 2;

type Words = Pick<
  StudioSandboxSection,
  "boardLabel" | "toolsLabel" | "tools" | "hint" | "player" | "opponent" | "moveHelp" | "arrowEnd"
>;

/**
 * The demo board (client island): drag number 8 or 10 (or any player) with a pointer or the arrow
 * keys, switch to the pass arrow and drag its end, add players, press Play to run the pass. Nothing
 * is saved. Motion is transform only and stops under reduced motion (the end of the move shows).
 */
export function SandboxBoard({
  words,
  pitch,
}: {
  words: Words;
  pitch: StudioSandboxSection["pitch"];
}) {
  const box = useRef<HTMLDivElement>(null);
  const helpId = useId();
  const [tokens, setTokens] = useState<Token[]>(START);
  const [end, setEnd] = useState<Pt>(START_END);
  const [mode, setMode] = useState<"move" | "arrow">("move");
  const [playing, setPlaying] = useState(false);
  const [moved, setMoved] = useState<ReadonlySet<string>>(new Set());
  const [bench, setBench] = useState(0);
  const drag = useRef<string | null>(null);
  // The pitch's height over its width: turns a step in y (percent of height) into x units.
  const ratio = pitch.height / pitch.width;

  const passer = tokens.find((t) => t.id === "u8") ?? START[0]!;
  const receiver = tokens.find((t) => t.id === "u10") ?? START[1]!;

  const place = useCallback((id: string, p: Pt) => {
    if (id === "end") setEnd(p);
    else setTokens((ts) => ts.map((t) => (t.id === id ? { ...t, ...p } : t)));
    setMoved((m) => (m.has(id) ? m : new Set(m).add(id)));
  }, []);

  const fromPointer = (e: PointerEvent): Pt | null => {
    const r = box.current?.getBoundingClientRect();
    if (!r || !r.width) return null;
    // rtl-physical: pitch coordinates are measured from the picture's left edge
    return {
      x: clamp(((e.clientX - r.left) / r.width) * 100),
      y: clamp(((e.clientY - r.top) / r.height) * 100),
    };
  };

  const handlers = (id: string, enabled: boolean) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (!enabled || playing) return;
      drag.current = id;
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag.current !== id) return;
      const p = fromPointer(e);
      if (p) place(id, p);
    },
    onPointerUp: () => {
      drag.current = null;
    },
    onPointerCancel: () => {
      drag.current = null;
    },
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      if (!enabled || playing) return;
      const d = e.shiftKey ? STEP * 3 : STEP;
      // rtl-physical: the arrow keys move a player on the pitch as drawn (left is left)
      const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
      const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
      if (!dx && !dy) return;
      e.preventDefault();
      const cur = id === "end" ? end : tokens.find((t) => t.id === id);
      if (cur) place(id, { x: clamp(cur.x + dx), y: clamp(cur.y + dy) });
    },
  });

  const reset = () => {
    setTokens(START);
    setEnd(START_END);
    setMode("move");
    setPlaying(false);
    setMoved(new Set());
    setBench(0);
  };

  const addPlayer = () => {
    const next = BENCH[bench];
    if (!next) return;
    setTokens((ts) => [...ts, next]);
    setBench((b) => b + 1);
  };

  // The pass arrow: from number 8 to its end, as a line turned to the right angle.
  const dx = end.x - passer.x;
  const dy = (end.y - passer.y) * ratio;
  const len = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx);
  const at = (p: Pt) => `translate(calc(${p.x} * 1cqw), calc(${p.y} * 1cqh))`;
  const label = (t: Token) => (t.side === "us" ? words.player : words.opponent).replace("{n}", t.n);

  return (
    <div className={cn("cs-sand", playing && "playing")}>
      {/* rtl-physical: the pitch is a drawing, left to right in every language */}
      <div
        ref={box}
        aria-label={words.boardLabel}
        className="cs-sbox"
        dir="ltr"
        role="group"
        style={{ aspectRatio: `${pitch.width} / ${pitch.height}` } as CSSProperties}
      >
        <Image
          alt=""
          className="cs-spitch"
          height={pitch.height}
          sizes="(max-width: 899px) 92vw, 680px"
          src={pitch.src}
          width={pitch.width}
        />
        <span
          aria-hidden="true"
          className="cs-sarrow"
          style={{
            transform: `${at(passer)} rotate(${angle}rad)`,
            width: `calc(${len} * 1cqw)`,
          }}
        />
        <span
          aria-hidden="true"
          className="cs-sball"
          style={
            {
              "--from": at(passer),
              "--to": at(end),
              transform: at(passer),
            } as CSSProperties
          }
        />
        {tokens.map((t) => {
          const run = playing && t.id === "u10";
          return (
            <button
              key={t.id}
              aria-describedby={helpId}
              aria-label={label(t)}
              className={cn(
                "cs-tok hover:ring-2 hover:ring-mark/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus",
                t.side,
                run && "run",
                mode === "arrow" && "locked",
              )}
              style={
                {
                  transform: at(t),
                  "--from": at(t),
                  "--to": at(end),
                } as CSSProperties
              }
              type="button"
              {...handlers(t.id, mode === "move")}
            >
              <span aria-hidden="true">{t.n}</span>
            </button>
          );
        })}
        {mode === "arrow" ? (
          <button
            aria-describedby={helpId}
            aria-label={words.arrowEnd}
            className="cs-send hover:ring-2 hover:ring-mark/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            style={{ transform: at(end) }}
            type="button"
            {...handlers("end", true)}
          />
        ) : null}
        {mode === "move" && !playing
          ? (["u8", "u10"] as const)
              .filter((id) => !moved.has(id))
              .map((id) => {
                const t = id === "u8" ? passer : receiver;
                return (
                  <span
                    key={id}
                    aria-hidden="true"
                    className="cs-hint"
                    style={{ transform: at(t) }}
                  >
                    <Hand />
                    {words.hint}
                  </span>
                );
              })
          : null}
        <span className="sr-only" id={helpId}>
          {words.moveHelp}
        </span>
      </div>
      <div aria-label={words.toolsLabel} className="cs-sbar" role="toolbar">
        <button
          aria-pressed={mode === "move"}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cs-tbtn")}
          onClick={() => setMode("move")}
          type="button"
        >
          <HandPointUp aria-hidden="true" />
          {words.tools.move}
        </button>
        <button
          aria-pressed={mode === "arrow"}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cs-tbtn")}
          disabled={playing}
          onClick={() => setMode("arrow")}
          type="button"
        >
          <ArrowUpRight aria-hidden="true" className="rtl:-scale-x-100" />
          {words.tools.arrow}
        </button>
        <button
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cs-tbtn")}
          disabled={playing || bench >= BENCH.length}
          onClick={addPlayer}
          type="button"
        >
          <PersonPlus aria-hidden="true" />
          {words.tools.add}
        </button>
        <span className="flex-1" />
        <button
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cs-tbtn")}
          onClick={() => {
            setMode("move");
            setPlaying((p) => !p);
          }}
          type="button"
        >
          {playing ? <Stop aria-hidden="true" /> : <Play aria-hidden="true" />}
          {playing ? words.tools.stop : words.tools.play}
        </button>
        <button
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "cs-tbtn")}
          onClick={reset}
          type="button"
        >
          <ArrowRotateLeft aria-hidden="true" className="rtl:-scale-x-100" />
          {words.tools.reset}
        </button>
      </div>
    </div>
  );
}
