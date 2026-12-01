import {
  planDrawing,
  type MarkOp,
  type VenueLive,
  type VenueModel,
  type VenuePin,
} from "@academorix/venue-geometry";
import { useMemo, type KeyboardEvent } from "react";
import "./venue-plan.css";

/*
 * The Plan: the venue flat and to scale, drawn from the same model and the same markings as the 3D scene
 * (so the two never disagree). No three.js. A drawing of a real place: it never mirrors in Arabic (W11),
 * hence `dir="ltr"` on the drawing only. Every space is a button: hover lights it, a click or Enter selects
 * it, and the list of spaces beside the surface is its keyboard twin.
 */

export interface VenuePlanProps {
  model: VenueModel;
  level: number;
  selected: string | null;
  hovered: string | null;
  onSelect(spaceId: string | null): void;
  onHover(spaceId: string | null): void;
  label(spaceId: string): string;
  ariaLabel: string;
  /** The live page: what is on each space (an outline per status; counts only, never a person). */
  live?: VenueLive | null;
  /** The live page: the words of a chip over a space (null = no chip). Needs `live`. */
  chip?: (spaceId: string) => string | null;
  /**
   * A failed or doubtful check pinned to its space (`checkPins`). Only the pins on this level and outdoors are drawn. A
   * pin is a button that selects its space; a fail is a filled disc, a warning an open ring, both carry a mark, so
   * colour is never the only signal.
   */
  pins?: readonly VenuePin[];
}

const f = (v: number) => Math.round(v * 100) / 100;

/** The chalk lines of a space as SVG, shared with the editor's plan. */
export function marks(ops: MarkOp[]) {
  return ops.map((o, i) => {
    switch (o.t) {
      case "line":
      case "net":
      case "wall":
        return (
          <path
            key={i}
            d={`M${o.pts.map((p) => `${f(p[0])} ${f(p[1])}`).join("L")}${o.t === "line" && o.closed ? "Z" : ""}`}
            className="venue-plan__line"
            strokeDasharray={o.t === "net" ? "0.5 0.35" : undefined}
          />
        );
      case "circle":
        return <circle key={i} cx={o.c[0]} cy={o.c[1]} r={o.r} className="venue-plan__line" />;
      case "arc": {
        const a = [o.c[0] + Math.cos(o.a0) * o.r, o.c[1] + Math.sin(o.a0) * o.r];
        const b = [o.c[0] + Math.cos(o.a1) * o.r, o.c[1] + Math.sin(o.a1) * o.r];
        const large = Math.abs(o.a1 - o.a0) > Math.PI ? 1 : 0;
        return (
          <path
            key={i}
            d={`M${f(a[0]!)} ${f(a[1]!)}A${o.r} ${o.r} 0 ${large} 1 ${f(b[0]!)} ${f(b[1]!)}`}
            className="venue-plan__line"
          />
        );
      }
      case "dot":
        return <circle key={i} cx={o.c[0]} cy={o.c[1]} r={o.r} className="venue-plan__dot" />;
      case "fill":
        return (
          <rect
            key={i}
            x={o.rect[0]}
            y={o.rect[1]}
            width={o.rect[2]}
            height={o.rect[3]}
            className={`venue-plan__fill venue-plan__fill--${o.c}`}
          />
        );
      case "goal":
        return (
          <rect
            key={i}
            x={o.rect[0]}
            y={o.rect[1]}
            width={o.rect[2]}
            height={o.rect[3]}
            className="venue-plan__line"
          />
        );
      case "arrow":
        return (
          <path
            key={i}
            d={`M${o.from[0]} ${o.from[1]}L${o.to[0]} ${o.to[1]}`}
            className="venue-plan__line"
            markerEnd="url(#venue-plan-arrow)"
          />
        );
    }
  });
}

export function VenuePlan(p: VenuePlanProps) {
  const d = useMemo(() => planDrawing(p.model, p.level), [p.model, p.level]);
  const [W, D] = d.size;
  const key = (id: string) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      p.onSelect(id);
    }
  };
  return (
    // The drawing of a real place never mirrors in Arabic (W11): the wrapper pins it left to right.
    <div className="h-full w-full" dir="ltr">
      <svg
        aria-label={p.ariaLabel}
        className="venue-plan h-full w-full"
        preserveAspectRatio="xMidYMid meet"
        role="group"
        viewBox={`-2 -2 ${W + 4} ${D + 4}`}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) p.onSelect(null);
        }}
      >
        <defs>
          <marker
            id="venue-plan-arrow"
            markerHeight="4"
            markerWidth="4"
            orient="auto"
            refX="2"
            refY="2"
            viewBox="0 0 4 4"
          >
            <path d="M0 0L4 2L0 4Z" className="venue-plan__dot" />
          </marker>
        </defs>
        <polygon
          className="venue-plan__plot"
          points={d.outline.map((q) => q.join(",")).join(" ")}
        />
        {d.paths.map((path) => (
          <polyline
            key={path.id}
            className="venue-plan__path"
            points={path.points.map((q) => q.join(",")).join(" ")}
            strokeWidth={path.width}
          />
        ))}
        {d.buildings.map((b) => (
          <rect
            key={b.id}
            className="venue-plan__building"
            height={b.rect[3]}
            width={b.rect[2]}
            x={b.rect[0]}
            y={b.rect[1]}
          />
        ))}
        {d.spaces.map((s) => {
          const sel = p.selected === s.id;
          const hov = p.hovered === s.id;
          const [, , w, dd] = s.rect;
          return (
            <g
              key={s.id}
              aria-current={sel ? "true" : undefined}
              aria-label={p.label(s.id)}
              className="venue-plan__space"
              data-group={s.group || undefined}
              data-hovered={hov || undefined}
              data-part={s.part || undefined}
              data-selected={sel || undefined}
              data-status={p.live ? (p.live.spaces[s.id]?.status ?? "free") : undefined}
              role={s.group ? undefined : "button"}
              tabIndex={s.group ? undefined : 0}
              transform={s.transform}
              onBlur={() => p.onHover(null)}
              onClick={s.group ? undefined : () => p.onSelect(s.id)}
              onFocus={() => p.onHover(s.id)}
              onKeyDown={s.group ? undefined : key(s.id)}
              onPointerEnter={s.group ? undefined : () => p.onHover(s.id)}
              onPointerLeave={s.group ? undefined : () => p.onHover(null)}
            >
              <rect
                className="venue-plan__ground"
                height={dd}
                rx={0.6}
                style={{ fill: s.part ? "transparent" : s.tint }}
                width={w}
              />
              {marks(s.marks)}
              <rect className="venue-plan__ring" height={dd} rx={0.6} width={w} />
            </g>
          );
        })}
        {p.live && p.chip
          ? d.spaces
              .filter((s) => !s.group)
              .map((s) => {
                const text = p.chip!(s.id);
                if (!text) return null;
                // chips sit at the space's centre (a rotation about the centre leaves it where it is)
                const fs = Math.max(1.5, W / 85);
                const w = text.length * fs * 0.56 + fs * 1.8;
                return (
                  <g
                    key={`chip-${s.id}`}
                    className="venue-plan__chip"
                    data-status={p.live!.spaces[s.id]?.status ?? "free"}
                    pointerEvents="none"
                    transform={`translate(${f(s.rect[0] + s.rect[2] / 2)} ${f(s.rect[1] + s.rect[3] / 2)})`}
                  >
                    <rect height={fs * 1.9} rx={fs * 0.95} width={w} x={-w / 2} y={-fs * 0.95} />
                    <text dominantBaseline="central" fontSize={fs} textAnchor="middle">
                      {text}
                    </text>
                  </g>
                );
              })
          : null}
        {p.pins
          ?.filter((pin) => pin.levelIndex === null || pin.levelIndex === p.level)
          .map((pin) => {
            const r = Math.max(1.3, W / 80);
            return (
              <g
                key={pin.id}
                aria-label={pin.message}
                className="venue-plan__pin"
                data-level={pin.level}
                role="button"
                tabIndex={0}
                transform={`translate(${f(pin.x)} ${f(pin.y)})`}
                onClick={() => pin.spaceId && p.onSelect(pin.spaceId)}
                onKeyDown={pin.spaceId ? key(pin.spaceId) : undefined}
              >
                <circle r={r} />
                <text dominantBaseline="central" fontSize={r * 1.5} textAnchor="middle">
                  !
                </text>
              </g>
            );
          })}
        {d.gates.map((g) => (
          <line
            key={g.id}
            className="venue-plan__gate"
            x1={g.a[0]}
            x2={g.b[0]}
            y1={g.a[1]}
            y2={g.b[1]}
          />
        ))}
      </svg>
    </div>
  );
}
