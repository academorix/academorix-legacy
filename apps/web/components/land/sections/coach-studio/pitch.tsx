/**
 * The Coach Studio showcase's pitch drawings (board LandCoachStudioShowcase): a diagram of the
 * mechanism, how the board plays a drill in steps and how a shape moves the players, so it is drawn
 * here (allow-listed in ci/scripts/illustration-allowlist.json). The ground comes from the sport
 * registry's real geometry (`pitchGeometry`), mapped into the board's own drawing box; players are
 * `<g>` groups moved by transform only (CSS keyframes for the playback, a transition for a shape).
 *
 * The pitch is content and keeps its colours in light and dark, like a printed board; it never
 * mirrors in right-to-left (a pitch has no reading direction): `.cx-pitch` sets `direction: ltr`.
 */
import { pitchGeometry, type Marking } from "@academorix/domain";
import { cn } from "@heroui/styles";
import type { CSSProperties } from "react";

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

/** An arc of a marking as a path (degrees, 0 along +x, clockwise with y down). */
function arcPath(cx: number, cy: number, r: number, start: number, end: number): string {
  const rad = (d: number) => (d * Math.PI) / 180;
  const sx = cx + r * Math.cos(rad(start));
  const sy = cy + r * Math.sin(rad(start));
  const ex = cx + r * Math.cos(rad(end));
  const ey = cy + r * Math.sin(rad(end));
  const large = Math.abs(end - start) > 180 ? 1 : 0;
  return `M${r1(sx)} ${r1(sy)}A${r1(r)} ${r1(r)} 0 ${large} 1 ${r1(ex)} ${r1(ey)}`;
}

/**
 * The ground of a surface drawn into `box` (the playing area, in the drawing's own units): grass,
 * mowing stripes, line markings, spots and goals.
 */
export function Ground({ surface, box }: { surface: string; box: Box }) {
  const g = pitchGeometry(surface);
  const k = box.w / g.length;
  const X = (m: number) => r1(box.x + (m - g.field.x) * k);
  const Y = (m: number) => r1(box.y + (m - g.field.y) * k);
  const line = (m: Marking, i: number) => {
    const dash = m.dashed ? "6 5" : undefined;
    switch (m.kind) {
      case "rect":
        return (
          <rect
            key={i}
            className={m.fill ? "cx-dot" : "cx-line"}
            height={r1(m.h * k)}
            strokeDasharray={dash}
            width={r1(m.w * k)}
            x={X(m.x)}
            y={Y(m.y)}
          />
        );
      case "line": {
        const p = m.points;
        let d = "";
        for (let j = 0; j + 1 < p.length; j += 2)
          d += `${j ? "L" : "M"}${X(p[j]!)} ${Y(p[j + 1]!)}`;
        return <path key={i} className="cx-line" d={d} strokeDasharray={dash} />;
      }
      case "circle":
        return m.fill || m.r <= 0.3 ? (
          <circle key={i} className="cx-dot" cx={X(m.x)} cy={Y(m.y)} r={2.5} />
        ) : (
          <circle
            key={i}
            className="cx-line"
            cx={X(m.x)}
            cy={Y(m.y)}
            r={r1(m.r * k)}
            strokeDasharray={dash}
          />
        );
      case "arc":
        return (
          <path
            key={i}
            className="cx-line"
            d={arcPath(X(m.x), Y(m.y), m.r * k, m.start, m.end)}
            strokeDasharray={dash}
          />
        );
    }
  };
  const stripes = g.stripes
    ? Array.from({ length: g.stripes.count / 2 }, (_, i) => (
        <rect
          key={i}
          className="cx-stripe"
          height={r1(box.h)}
          width={r1(g.stripes!.width * k)}
          x={X(g.field.x + 2 * i * g.stripes!.width)}
          y={r1(box.y)}
        />
      ))
    : null;
  return (
    <g>
      <rect className="cx-grass" height={r1(box.h)} width={r1(box.w)} x={r1(box.x)} y={r1(box.y)} />
      {stripes}
      {g.lines.map(line)}
      {g.goals
        .filter((goal) => goal.kind === "goal")
        .map((goal) => (
          <rect
            key={goal.side}
            className="cx-goal"
            height={r1(goal.width * k)}
            width={r1(goal.depth * k)}
            x={goal.side === "home" ? X(goal.x - goal.depth) : X(goal.x)}
            y={Y(goal.y - goal.width / 2)}
          />
        ))}
    </g>
  );
}

/** A player or the ball on the board. */
function Token({
  x,
  y,
  label,
  side,
  r = 13,
}: {
  x: number;
  y: number;
  label: string;
  side: "us" | "them";
  r?: number;
}) {
  return (
    <g>
      <circle className={side === "us" ? "cx-us" : "cx-them"} cx={x} cy={y} r={r} />
      <text className="cx-num" x={x} y={y}>
        {label}
      </text>
    </g>
  );
}

/** A step badge: the order a pass or run happens in. */
function StepBadge({ x, y, n }: { x: number; y: number; n: number }) {
  return (
    <g>
      <circle className="cx-sb" cx={x} cy={y} r={9} />
      <text className="cx-sbt" x={x} y={y}>
        {n}
      </text>
    </g>
  );
}

/* ------------------------------------------------------------------------------- the hero board */

/** Players of "Press in pairs" at step 1 (board units, a 1064 × 600 drawing); keyframes in coach-studio.css. */
const HERO_PLAYERS: { id: string; x: number; y: number; label: string; side: "us" | "them" }[] = [
  { id: "u2", x: 573.7, y: 216.6, label: "2", side: "us" },
  { id: "u4", x: 573.7, y: 383.4, label: "4", side: "us" },
  { id: "u6", x: 669, y: 169, label: "6", side: "us" },
  { id: "u8", x: 669, y: 431, label: "8", side: "us" },
  { id: "b1", x: 406.9, y: 300, label: "B1", side: "them" },
  { id: "b2", x: 502.2, y: 169, label: "B2", side: "them" },
  { id: "b3", x: 502.2, y: 431, label: "B3", side: "them" },
  { id: "b4", x: 621.3, y: 300, label: "B4", side: "them" },
];

/**
 * The board inside the hero's editor: the 9-a-side pitch with the press zone, the drill's passes and
 * runs, the players at step 1 (faint) and the players and ball that play the three steps. Decorative:
 * the editor picture's alt text describes the playback.
 */
export function HeroBoard({ pill, className }: { pill: string; className?: string }) {
  return (
    <svg
      aria-hidden="true"
      className={cn("cx-pitch", className)}
      focusable="false"
      viewBox="0 0 1064 600"
    >
      <defs>
        <marker
          id="cx-mw"
          markerHeight="6"
          markerWidth="6"
          orient="auto-start-reverse"
          refX="8"
          refY="5"
          viewBox="0 0 10 10"
        >
          <path className="cx-mk-w" d="M0 0L10 5L0 10z" />
        </marker>
        <marker
          id="cx-ma"
          markerHeight="6"
          markerWidth="6"
          orient="auto-start-reverse"
          refX="8"
          refY="5"
          viewBox="0 0 10 10"
        >
          <path className="cx-mk-a" d="M0 0L10 5L0 10z" />
        </marker>
      </defs>
      <rect className="cx-runoff" height="600" width="1064" x="0" y="0" />
      <Ground box={{ x: 97.2, y: 26, w: 869.7, h: 548 }} surface="football-9" />
      <rect className="cx-zone" height="357.4" width="357.4" x="353.3" y="121.3" />
      {[
        [353.3, 114.3],
        [710.7, 114.3],
        [353.3, 471.7],
        [710.7, 471.7],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} className="cx-cone" d={`M${x} ${y}l5.6 11.2h-11.2z`} />
      ))}
      <path className="cx-pass" d="M609.4 300L430.7 300" markerEnd="url(#cx-mw)" />
      <StepBadge n={1} x={526} y={276.2} />
      <path className="cx-run" d="M561.8 226.1L466.5 264.3" markerEnd="url(#cx-ma)" />
      <path className="cx-run" d="M561.8 376.2L478.4 341.7" markerEnd="url(#cx-ma)" />
      <StepBadge n={2} x={526} y={210.7} />
      <path className="cx-pass" d="M454.6 282.1L621.3 389.3" markerEnd="url(#cx-mw)" />
      <StepBadge n={3} x={555.8} y={361.9} />
      {HERO_PLAYERS.filter((p) => p.side === "us").map((p) => (
        <g key={`ghost-${p.id}`} className="cx-ghost">
          <Token label={p.label} side="us" x={p.x} y={p.y} />
        </g>
      ))}
      {HERO_PLAYERS.map((p) => (
        <g key={p.id} className="cx-an" data-m={p.id}>
          {p.id === "u4" ? (
            <rect className="cx-sel" height="38" rx="3" width="38" x="554.7" y="364.4" />
          ) : null}
          <Token label={p.label} side={p.side} x={p.x} y={p.y} />
        </g>
      ))}
      <g className="cx-an" data-m="ball">
        <circle className="cx-ball" cx="640.4" cy="300" r="6" />
      </g>
      <g>
        <rect className="cx-pill" height="24" rx="12" width="118" x="488.5" y="357.7" />
        <text className="cx-pt" x="500.5" y="373.7">
          {pill}
        </text>
      </g>
    </svg>
  );
}

/* ------------------------------------------------------------------------- the formations board */

/** The 3-3-2 places (a 470 × 290 drawing) and how far each player moves for the other shapes. */
const SHAPE_PLAYERS = [
  { x: 47.1, y: 145 },
  { x: 122.2, y: 64 },
  { x: 122.2, y: 145 },
  { x: 122.2, y: 226 },
  { x: 203.2, y: 64 },
  { x: 203.2, y: 145 },
  { x: 203.2, y: 226 },
  { x: 289.9, y: 104.5 },
  { x: 289.9, y: 185.5 },
];
const SHAPE_MOVES: Record<string, readonly (readonly [number, number])[]> = {
  "323": [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
    [-5.8, 34.7],
    [-5.8, 46.3],
    [81, -167.7],
    [11.6, 40.5],
    [-5.8, 46.3],
  ],
  "2321": [
    [0, 0],
    [-5.8, 34.7],
    [-5.8, 46.3],
    [63.6, -167.7],
    [-17.3, 81],
    [-17.3, 86.7],
    [57.8, -127.2],
    [-28.9, 86.7],
    [40.5, -40.5],
  ],
};

/** The formations tile's pitch: the players take the chosen shape's places (transform only). */
export function ShapeBoard({ shape, label }: { shape: string; label: string }) {
  const moves = SHAPE_MOVES[shape];
  return (
    <svg className="cx-pitch cx-shape" role="img" viewBox="0 0 470 290">
      <title>{label}</title>
      <rect className="cx-runoff" height="290" width="470" x="0" y="0" />
      <Ground box={{ x: 23.9, y: 12, w: 422.1, h: 266 }} surface="football-9" />
      {SHAPE_PLAYERS.map((p, i) => {
        const [dx, dy] = moves?.[i] ?? [0, 0];
        return (
          <g
            key={i}
            className="cx-fd"
            style={{ transform: `translate(${dx}px, ${dy}px)` } as CSSProperties}
          >
            <Token label={String(i + 1)} r={12} side="us" x={p.x} y={p.y} />
          </g>
        );
      })}
    </svg>
  );
}
