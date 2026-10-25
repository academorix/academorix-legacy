import { cn } from "@heroui/styles";

/**
 * The Academorix Engine as an isometric wireframe: five stacked layers (signals → context →
 * weighting → drafting → checks), a learning loop feeding back up the side, and a dashed
 * safety shell around everything. `step` (1–8) picks what glows in volt; 8 lights it all.
 *
 * Pure SVG, no hooks: rendered by the sticky scroll-driven engine and, below `lg`, once per
 * phase. Data flows down the leading side (left in LTR, right in RTL) and the loop returns on
 * the trailing side, so `rtl` mirrors the geometry while the text stays readable. The flow
 * animation is CSS (`engine-flow`) and stops under `prefers-reduced-motion`.
 */

const W = 400;
const H = 560;
const CX = 200;
/** Half-width and half-height of a layer's top face (2:1 isometric), and its thickness. */
const HW = 118;
const HH = 59;
const T = 12;
const TOP = 112;
const GAP = 78;
const LAYERS = 5;
/** Top of the dashed safety shell, clear of the "data in" label. */
const SHELL_TOP = 32;

const yOf = (i: number) => TOP + i * GAP;

function faces(y: number) {
  const top = `M${CX} ${y - HH} L${CX + HW} ${y} L${CX} ${y + HH} L${CX - HW} ${y} Z`;
  const left = `M${CX - HW} ${y} L${CX} ${y + HH} L${CX} ${y + HH + T} L${CX - HW} ${y + T} Z`;
  const right = `M${CX} ${y + HH} L${CX + HW} ${y} L${CX + HW} ${y + T} L${CX} ${y + HH + T} Z`;
  return { top, left, right };
}

/** A point on a layer's top face: u, v in [-1, 1] along the two isometric axes. */
function iso(y: number, u: number, v: number): [number, number] {
  return [CX + (u - v) * (HW / 2), y + (u + v) * (HH / 2)];
}

/** Wireframe detail drawn on each layer's top face, one motif per phase. */
function Detail({ index, y }: { index: number; y: number }) {
  const line = (a: [number, number], b: [number, number], k: string) => (
    <line key={k} x1={a[0]} x2={b[0]} y1={a[1]} y2={b[1]} />
  );
  switch (index) {
    case 0: // signals: a grid of inlets
      return (
        <g>
          {[-0.5, 0, 0.5].flatMap((u) =>
            [-0.5, 0, 0.5].map((v) => {
              const [x, py] = iso(y, u, v);
              return <circle key={`${u}${v}`} cx={x} cy={py} r={3.2} />;
            }),
          )}
        </g>
      );
    case 1: {
      // context: nested frames
      const ring = (s: number) =>
        [iso(y, -s, -s), iso(y, s, -s), iso(y, s, s), iso(y, -s, s)]
          .map((p) => p.join(" "))
          .join(" L");
      return (
        <g fill="none">
          <path d={`M${ring(0.62)} Z`} />
          <path d={`M${ring(0.3)} Z`} />
        </g>
      );
    }
    case 2: // weighting: bars of different heights
      return (
        <g>
          {[
            [-0.45, 26],
            [0, 40],
            [0.45, 16],
          ].map(([u, h]) => {
            const [x, py] = iso(y, u!, 0);
            return line([x, py], [x, py - h!], `b${u}`);
          })}
        </g>
      );
    case 3: // drafting: lines of text
      return (
        <g>
          {[-0.5, -0.15, 0.2, 0.55].map((v, i) =>
            line(iso(y, -0.6, v), iso(y, i === 3 ? 0.1 : 0.6, v), `t${v}`),
          )}
        </g>
      );
    default: {
      // checks: a gate with a tick
      const a = iso(y, -0.35, 0.05);
      const b = iso(y, -0.05, 0.35);
      const c = iso(y, 0.5, -0.35);
      return (
        <g fill="none">
          <path d={`M${a.join(" ")} L${b.join(" ")} L${c.join(" ")}`} strokeWidth={2.2} />
        </g>
      );
    }
  }
}

export function EngineIllustration({
  step,
  rtl = false,
  labels,
  className,
  animated = true,
}: {
  step: number;
  rtl?: boolean;
  labels: { dataIn: string; dataOut: string };
  className?: string;
  /** Flowing arrows. Off for the per-phase copies below `lg` (one moving picture at a time). */
  animated?: boolean;
}) {
  const all = step >= 8;
  const lit = (i: number) => all || step === i + 1;
  const mirror = (x: number) => (rtl ? W - x : x);
  const leadX = mirror(CX - HW - 16);
  const trailX = mirror(CX + HW + 22);
  const loopOn = all || step === 6;
  const shellOn = all || step === 7;
  const flow = animated ? "engine-flow" : "";
  const last = yOf(LAYERS - 1);
  // Unique defs per copy: below `lg` one copy per phase (distinct steps) sits beside the sticky one.
  const uid = `engine-${step}${animated ? "a" : "s"}`;

  return (
    <svg
      aria-hidden
      className={cn("h-auto w-full text-foreground", className)}
      fill="none"
      viewBox={`0 0 ${W} ${H}`}
    >
      <defs>
        <pattern height="24" id={`${uid}-grid`} patternUnits="userSpaceOnUse" width="48">
          <path d="M0 12 L24 0 L48 12 L24 24 Z" stroke="currentColor" strokeWidth="0.6" />
        </pattern>
        <marker
          id={`${uid}-arrow`}
          markerHeight="6"
          markerWidth="6"
          orient="auto-start-reverse"
          refX="5"
          refY="3"
          viewBox="0 0 6 6"
        >
          <path d="M0 0 L6 3 L0 6 Z" fill="currentColor" />
        </marker>
        <filter height="160%" id={`${uid}-glow`} width="160%" x="-30%" y="-30%">
          <feGaussianBlur result="blur" stdDeviation="7" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <rect fill={`url(#${uid}-grid)`} height={H} opacity="0.08" width={W} />

      {/* 7 · safety shell */}
      <rect
        className={cn(
          "transition-[stroke,opacity] duration-300 motion-reduce:transition-none",
          shellOn ? "stroke-volt" : "stroke-current",
        )}
        height={last + HH + T + 34 - SHELL_TOP}
        opacity={shellOn ? 1 : 0.3}
        rx="18"
        strokeDasharray="6 6"
        strokeWidth={shellOn ? 1.8 : 1}
        width={W - 36}
        x="18"
        y={SHELL_TOP}
      />

      {/* data in */}
      <text
        className="fill-current font-mono text-[11px] tracking-[0.12em] uppercase"
        opacity="0.75"
        textAnchor="middle"
        x={CX}
        y="14"
      >
        {labels.dataIn}
      </text>
      <line
        className={cn(flow, step === 1 || all ? "stroke-volt" : "stroke-current")}
        markerEnd={`url(#${uid}-arrow)`}
        strokeDasharray="4 5"
        strokeWidth="1.4"
        x1={CX}
        x2={CX}
        y1="22"
        y2={TOP - HH - 10}
      />

      {/* layers, bottom first so each upper layer sits in front of the one below */}
      {Array.from({ length: LAYERS }, (_, k) => LAYERS - 1 - k).map((i) => {
        const y = yOf(i);
        const f = faces(y);
        const on = lit(i);
        const fill = all && step === 8 ? 0.35 : 0.9;
        return (
          <g
            key={i}
            className="transition-opacity duration-300 motion-reduce:transition-none"
            filter={on && !all ? `url(#${uid}-glow)` : undefined}
          >
            <path
              className={cn(on ? "fill-volt stroke-volt" : "fill-background stroke-current")}
              d={f.left}
              fillOpacity={on ? fill * 0.55 : 1}
              strokeOpacity={on ? 1 : 0.45}
              strokeWidth="1"
            />
            <path
              className={cn(on ? "fill-volt stroke-volt" : "fill-background stroke-current")}
              d={f.right}
              fillOpacity={on ? fill * 0.75 : 1}
              strokeOpacity={on ? 1 : 0.45}
              strokeWidth="1"
            />
            <path
              className={cn(on ? "fill-volt stroke-volt" : "fill-background stroke-current")}
              d={f.top}
              fillOpacity={on ? fill : 1}
              strokeOpacity={on ? 1 : 0.6}
              strokeWidth="1.2"
            />
            <g
              className={cn(on ? "fill-ink stroke-ink" : "fill-current stroke-current")}
              opacity={on ? 0.85 : 0.4}
              strokeLinecap="round"
              strokeWidth="1.2"
            >
              <Detail index={i} y={y} />
            </g>
            <text
              className={cn(
                "font-mono text-[11px] tracking-[0.12em]",
                on ? "fill-volt" : "fill-current",
              )}
              opacity={on ? 1 : 0.55}
              textAnchor={rtl ? "start" : "end"}
              x={mirror(CX - HW - 28)}
              y={y + 4}
            >
              {String(i + 1).padStart(2, "0")}
            </text>
          </g>
        );
      })}

      {/* data flowing down the leading side */}
      {Array.from({ length: LAYERS - 1 }, (_, i) => {
        const into = all || step === i + 2;
        return (
          <line
            key={i}
            className={cn(flow, into ? "stroke-volt" : "stroke-current")}
            markerEnd={`url(#${uid}-arrow)`}
            opacity={into ? 1 : 0.5}
            strokeDasharray="4 5"
            strokeWidth={into ? 1.8 : 1.2}
            x1={leadX}
            x2={leadX}
            y1={yOf(i) + T + 6}
            y2={yOf(i + 1) - 8}
          />
        );
      })}

      {/* 6 · learning loop: from the checks back up to the weighting layer, trailing side */}
      <path
        className={cn(
          loopOn ? cn(flow, "stroke-volt") : "stroke-current",
          "transition-[stroke,opacity] duration-300 motion-reduce:transition-none",
        )}
        d={`M${mirror(CX + HW + 4)} ${yOf(4) + T / 2} C${trailX + (rtl ? -26 : 26)} ${yOf(4)}, ${
          trailX + (rtl ? -26 : 26)
        } ${yOf(2)}, ${mirror(CX + HW + 6)} ${yOf(2) + 2}`}
        markerEnd={`url(#${uid}-arrow)`}
        opacity={loopOn ? 1 : 0.35}
        strokeDasharray="4 5"
        strokeWidth={loopOn ? 1.8 : 1.1}
      />

      {/* data out */}
      <line
        className={cn(flow, step === 5 || all ? "stroke-volt" : "stroke-current")}
        markerEnd={`url(#${uid}-arrow)`}
        strokeDasharray="4 5"
        strokeWidth="1.4"
        x1={CX}
        x2={CX}
        y1={last + HH + T + 6}
        y2={H - 34}
      />
      <text
        className="fill-current font-mono text-[11px] tracking-[0.12em] uppercase"
        opacity="0.75"
        textAnchor="middle"
        x={CX}
        y={H - 12}
      >
        {labels.dataOut}
      </text>
    </svg>
  );
}
