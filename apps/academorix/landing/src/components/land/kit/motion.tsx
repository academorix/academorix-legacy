/**
 * The motion primitives of the landing (PAGE-TYPES 8), ported from the Landing Motion Lab. Server
 * components: each one only writes attributes and CSS variables that src/styles/land/motion.css reads;
 * the page's one client script (`MotionRuntime`, ./motion-client) marks what is in view. The HTML
 * always holds the final state (the real number, the whole line, every card), so nothing a visitor
 * reads depends on motion, and reduced motion or no JavaScript shows the settled end state.
 *
 * Every primitive also works as plain attributes on any element (see src/components/land/README.md,
 * "Motion"); `motion("wipe", "mark")` spreads the attribute.
 */
import { cn } from "@heroui/styles";
import { Children, type CSSProperties, type ElementType, type ReactNode } from "react";

export { MotionRuntime } from "./motion-client";

/** An entrance or loop a `data-motion` attribute can name. */
export type MotionToken =
  | "wipe"
  | "land"
  | "mark"
  | "roll"
  | "rise"
  | "runner"
  | "stagger"
  | "fan"
  | "live"
  | "moment";

/** `{ "data-motion": "wipe mark" }`, to spread on any element. */
export function motion(...list: MotionToken[]): { "data-motion": string } {
  return { "data-motion": list.join(" ") };
}

/** The press class: buttons and cards sink 2% and spring back (CSS only). */
export const PRESS = "ld-press";

type Vars = CSSProperties & Record<`--${string}`, string | number | undefined>;

const ms = (n: number | undefined) => (n === undefined ? undefined : `${n}ms`);

/* ------------------------------------------------------------------------- speed-bar wipe */

/** The three leaning bars of a wipe; put it as the last child of any `data-motion~="wipe"` box. */
export function WipeBars() {
  return (
    <span aria-hidden="true" className="ld-wipe-bars">
      <i style={{ "--n": 0 } as Vars} />
      <i style={{ "--n": 1 } as Vars} />
      <i style={{ "--n": 2 } as Vars} />
    </span>
  );
}

/**
 * Speed-bar wipe: three slanted bars cross the block (--motion-sweep, 60 ms apart) and the content
 * is there when they have passed. `bg` is the colour behind the block (a token, e.g.
 * `var(--surface)`), the bars' tail.
 */
export function Wipe({
  children,
  as: Tag = "div",
  className,
  delay,
  bg,
  also = [],
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  /** Start after this many milliseconds. */
  delay?: number;
  bg?: string;
  /** Other primitives on the same element (`live` for a frame that loops once it is in). */
  also?: MotionToken[];
}) {
  return (
    <Tag
      className={className}
      {...motion("wipe", ...also)}
      style={{ "--mo-delay": ms(delay), "--wipe-bg": bg } as Vars}
    >
      {children}
      <WipeBars />
    </Tag>
  );
}

/* ------------------------------------------------------------------- line lands + marker */

/**
 * One headline line that lands along the slant from under its baseline (--motion-sprint,
 * --ease-burst). Lines of one heading take `delay` 0, 60, 120.
 */
export function Land({ children, delay }: { children: ReactNode; delay?: number }) {
  return (
    <span className="ld-land" {...motion("land")} style={{ "--ld": ms(delay) } as Vars}>
      <span>{children}</span>
    </span>
  );
}

/**
 * Marker sweep: the highlighted word on its lime slab (`.ld-hl`), the slab growing from the start
 * edge on the lean (--motion-sprint, 280 ms after the line by default). For a title drawn by
 * `Title` / `Section` (kit/base) put `data-motion="mark"` on any ancestor instead: the script
 * gives each `.ld-hl` inside the same treatment.
 */
export function Mark({ children, delay }: { children: string; delay?: number }) {
  return (
    <span
      className="ld-hl"
      data-t={children}
      {...motion("mark")}
      style={{ "--md": ms(delay) } as Vars}
    >
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------------ scoreboard roll */

const isDigit = (c: string) => c >= "0" && c <= "9";
const NUMBER_RUN = /\d(?:[\d.,:٫٬  ]*\d)?/g;

/** The digits a column rolls through before it lands on `to`: a full turn from 0, or forward from `from`. */
function strip(to: number, from?: number): string {
  if (from === undefined) return "0123456789" + "0123456789".slice(0, to);
  let s = "";
  for (let d = from; d !== to; d = (d + 1) % 10) s += String(d);
  return s;
}

/**
 * Scoreboard roll: each digit rolls on its own column (--motion-sweep x 2, --ease-burst, columns
 * 60 ms apart) and settles with a 1 px overshoot. The HTML holds the final value as real text
 * (search, copy and screen readers read "AED 249.00"); the strip of digits above each column is
 * drawn by CSS from `data-s`. Pass `from` (same shape) to roll forward from an earlier value.
 * Format money with the price book's formatter before passing it; never type a price.
 */
export function Roll({
  value,
  from,
  delay,
  className,
}: {
  value: string;
  from?: string;
  delay?: number;
  className?: string;
}) {
  const prev = from && from.length === value.length ? from : undefined;
  let col = 0;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const m of value.matchAll(NUMBER_RUN)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(value.slice(last, at));
    const run = [...m[0]].map((ch, j) => {
      if (!isDigit(ch)) return ch;
      const to = Number(ch);
      const p = prev?.[at + j];
      const s = strip(to, p !== undefined && isDigit(p) ? Number(p) : undefined);
      const i = col++;
      return (
        <span className="ld-roll-d" key={j}>
          <span className="ld-roll-s" data-s={s} style={{ "--k": s.length, "--mo-i": i } as Vars}>
            {ch}
          </span>
        </span>
      );
    });
    parts.push(
      <span dir="ltr" key={at}>
        {run}
      </span>,
    );
    last = at + m[0].length;
  }
  if (last < value.length) parts.push(value.slice(last));
  return (
    <span
      className={cn("ld-roll", className)}
      {...motion("roll")}
      style={{ "--mo-delay": ms(delay) } as Vars}
    >
      {parts}
    </span>
  );
}

/* ------------------------------------------------------------------------------------ rise */

/**
 * Rise: a chart whose bars grow from the baseline with a slanted cap, 40 ms apart. Put `RiseBar`s
 * (or any element with `data-rise` and `--i`) inside; the chart's own layout is the caller's.
 */
export function Rise({
  children,
  as: Tag = "div",
  className,
  label,
  delay,
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  /** The chart in words (role="img"); leave out when the figures are in the HTML beside it. */
  label?: string;
  delay?: number;
}) {
  return (
    <Tag
      aria-label={label}
      className={className}
      role={label ? "img" : undefined}
      {...motion("rise")}
      style={{ "--mo-delay": ms(delay) } as Vars}
    >
      {children}
    </Tag>
  );
}

/**
 * One bar: `value` is its height in percent of the chart (or its width with `row`). `chase` is the
 * second bar of a pair (collected after billed): it starts 140 ms later and runs longer.
 */
export function RiseBar({
  value,
  i = 0,
  chase,
  row,
  className,
}: {
  value: number;
  i?: number;
  chase?: boolean;
  row?: boolean;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("ld-rise-bar", className)}
      data-rise={row ? "row" : chase ? "chase" : ""}
      style={
        {
          "--i": i,
          [row ? "inlineSize" : "blockSize"]: `${Math.max(0, Math.min(100, value))}%`,
        } as Vars
      }
    />
  );
}

/* ------------------------------------------------------------------------------ runner line */

/**
 * Runner line: a lime dot draws the line and leaves it behind (--motion-sweep x 3.4,
 * --ease-sweep), rests on the last point and pulses once. The path is computed here, in a
 * `width` x `height` box that scales with its column.
 */
export function Runner({
  values,
  lo,
  hi,
  label,
  width = 600,
  height = 160,
  className,
}: {
  values: readonly number[];
  lo: number;
  hi: number;
  /** The chart in words, e.g. "Attendance between 91 and 96 percent over 12 weeks". */
  label: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const pad = 8;
  const span = hi - lo || 1;
  const pts = values.map((v, i) => {
    const x = pad + (i * (width - pad * 2)) / Math.max(1, values.length - 1);
    const y = pad + (1 - (v - lo) / span) * (height - pad * 2);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))] as const;
  });
  const d = pts.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("");
  const [lx, ly] = pts.at(-1) ?? [0, 0];
  return (
    <svg
      aria-label={label}
      className={cn("ld-runner", className)}
      role="img"
      viewBox={`0 0 ${width} ${height}`}
      {...motion("runner")}
    >
      <path className="ld-runner-line" d={d} pathLength={1} />
      <g className="ld-runner-dot-g" transform={`translate(${lx} ${ly})`}>
        <circle className="ld-runner-pulse" r={5} />
        <circle className="ld-runner-dot" r={4.5} />
      </g>
    </svg>
  );
}

/* ---------------------------------------------------------------------------- live moment */

/**
 * Live moment: a frame whose one small loop (4 to 6 s) plays only while it is the frame most in
 * view and the tab is visible. Inside, mark the moving parts with `data-live-fx` (arrive, pop,
 * tick, press, fill, draw, flip, pulse) and `--at` (when in the loop), or write
 * `[data-live] .axl .<class> { … }` rules for a live product screen.
 */
export function LiveMoment({
  children,
  as: Tag = "div",
  className,
  duration = 5000,
  label,
  also = [],
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  /** The loop in milliseconds, 4000 to 6000. */
  duration?: number;
  /** What the frame shows, in words (role="img"), when its parts are not readable on their own. */
  label?: string;
  also?: MotionToken[];
}) {
  const loop = Math.min(6000, Math.max(4000, duration));
  return (
    <Tag
      aria-label={label}
      className={className}
      role={label ? "img" : undefined}
      {...motion(...also, "live")}
      style={{ "--live-dur": `${loop}ms` } as Vars}
    >
      {children}
    </Tag>
  );
}

/* --------------------------------------------------------------------------- stagger + fan */

/** Stagger rise for a row of cards: each card rises from its baseline on the lean, 60 ms apart. */
export function Stagger({
  children,
  as: Tag = "div",
  className,
  delay,
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  delay?: number;
}) {
  return (
    <Tag className={className} {...motion("stagger")} style={{ "--mo-delay": ms(delay) } as Vars}>
      {children}
    </Tag>
  );
}

/** Fan: the cards start as a stack in the middle of the row and fan out to their places, 60 ms apart. */
export function Fan({
  children,
  as: Tag = "div",
  className,
  gap = 16,
  delay,
}: {
  children: ReactNode;
  as?: ElementType;
  className?: string;
  /** The row's gap in px, so the stack lines up. */
  gap?: number;
  delay?: number;
}) {
  return (
    <Tag
      className={className}
      {...motion("fan")}
      style={
        {
          "--n": Children.count(children),
          "--fan-gap": `${gap}px`,
          "--mo-delay": ms(delay),
        } as Vars
      }
    >
      {children}
    </Tag>
  );
}
