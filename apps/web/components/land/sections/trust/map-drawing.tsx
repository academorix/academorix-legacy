/**
 * The drawn parts of the residency maps (allow-listed in `ci/scripts/illustration-allowlist.json`:
 * a diagram of where data is stored and processed, drawn from data): the dotted land, the arcs
 * from "Your academy" to each place, and the small legend keys that repeat those marks. Tokens
 * only (`styles/land/trust.css`); geography, so it never mirrors. Decorative: the places are
 * buttons with names, and the list under the map says everything again.
 */
import type { CSSProperties } from "react";

import { MAP_H, MAP_W, arcPath, type ResolvedPlace } from "./geo";
import { DR_H, DR_LAND, DR_W } from "./dr-world";
import { WORLD_LAND } from "./world";

export function MapDrawing({
  places,
  id,
  active,
}: {
  places: readonly ResolvedPlace[];
  id: string;
  /** The point whose popover is open: its arc brightens (an overlay that fades in). */
  active?: string | null;
}) {
  const arcs = places.flatMap((p) => {
    const d = p.geo ? arcPath(p.geo) : null;
    return d && (p.kind === "stored" || p.kind === "ai")
      ? [{ key: p.key, d, ai: p.kind === "ai" }]
      : [];
  });
  const pattern = `${id}-dots`;
  return (
    <svg
      aria-hidden="true"
      className="tm-svg"
      focusable="false"
      preserveAspectRatio="none"
      viewBox={`0 0 ${MAP_W} ${MAP_H}`}
    >
      <defs>
        <pattern height="8" id={pattern} patternUnits="userSpaceOnUse" width="8">
          <circle className="tm-dot" cx="4" cy="4" r="1.7" />
        </pattern>
      </defs>
      <path className="tm-landbg" d={WORLD_LAND} />
      <path d={WORLD_LAND} fill={`url(#${pattern})`} />
      {arcs.map((a) => (
        <g key={a.key} className="tm-arcg" data-on={active === a.key ? "" : undefined}>
          <path className={a.ai ? "tm-arc ai" : "tm-arc st"} d={a.d} />
          <path className="tm-arc-hi" d={a.d} />
          <path className={a.ai ? "tm-comet ai" : "tm-comet"} d={a.d} pathLength={100} />
        </g>
      ))}
    </svg>
  );
}

/** A legend key: the mark the map uses for one kind of place. */
export function LegendKey({ kind }: { kind: "stored" | "ai" | "sub" | "future" }) {
  return (
    <svg aria-hidden="true" className="tm-keyg" focusable="false" viewBox="0 0 44 16">
      {kind === "stored" ? (
        <>
          <path className="k-st" d="M2 8H30" />
          <circle className="k-core" cx="36" cy="8" r="5" />
        </>
      ) : kind === "ai" ? (
        <>
          <path className="k-ai" d="M2 8H30" />
          <circle className="k-ring" cx="36" cy="8" r="5" />
        </>
      ) : kind === "sub" ? (
        <rect className="k-sq" height="9" transform="rotate(45 35.5 7.5)" width="9" x="31" y="3" />
      ) : (
        <circle className="k-fut" cx="36" cy="8" r="6" />
      )}
    </svg>
  );
}

/**
 * The data residency hero's map (board LandDataResidency): the dotted land, the live region with
 * its halo, the coming region's ring and the dashed arcs to the two places where the Assistant
 * processes. Points are in the 235 × 80 space of `dr-world.ts`; the labels sit over it in HTML.
 * Draw-in (ACA-2278): when the map first scrolls into view the arcs draw from home (`.dr-arc-in`,
 * `pathLength` 100), the halos pulse once and the pins and ring fade in; `--dr-i` staggers each arc.
 * The motion lives in `styles/land/trust.css` and runs once; the drawn state is the final one.
 */
export function ResidencyDots({
  home,
  ring,
  pins,
  active,
}: {
  /** The live region (the UAE). */
  home: { x: number; y: number };
  /** A coming region (Saudi Arabia), drawn as a dashed ring. */
  ring?: { x: number; y: number };
  /** Processing-only places, joined to `home` by a dashed arc. */
  pins: { key?: string; x: number; y: number; c: readonly [number, number] }[];
  /** The point whose popover is open: its arc brightens. */
  active?: string | null;
}) {
  return (
    <svg
      aria-hidden="true"
      className="dr-svg"
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
      viewBox={`0 0 ${DR_W} ${DR_H}`}
    >
      <path className="dr-land" d={DR_LAND} />
      {pins.map((p, i) => (
        <g
          key={`${p.x}-${p.y}`}
          className="dr-arcg"
          style={{ "--dr-i": i } as CSSProperties}
          data-on={active && active === p.key ? "" : undefined}
        >
          <path className="dr-arc" d={`M${home.x} ${home.y}Q${p.c[0]} ${p.c[1]} ${p.x} ${p.y}`} />
          <path
            className="dr-arc-in"
            d={`M${home.x} ${home.y}Q${p.c[0]} ${p.c[1]} ${p.x} ${p.y}`}
            pathLength={100}
          />
          <path
            className="dr-arc-hi"
            d={`M${home.x} ${home.y}Q${p.c[0]} ${p.c[1]} ${p.x} ${p.y}`}
          />
        </g>
      ))}
      {ring ? <circle className="dr-ring" cx={ring.x} cy={ring.y} r="2.6" /> : null}
      <circle className="dr-halo" cx={home.x} cy={home.y} r="6" />
      <circle className="dr-halo2" cx={home.x} cy={home.y} r="3.6" />
      <circle className="dr-home" cx={home.x} cy={home.y} r="1.6" />
      {pins.map((p, i) => (
        <circle
          key={`${p.x}-${p.y}`}
          className="dr-pin"
          cx={p.x}
          cy={p.y}
          r="1.1"
          style={{ "--dr-i": i } as CSSProperties}
        />
      ))}
    </svg>
  );
}

/**
 * The lines of the trust centre's hero scene (board LandSecurity): from each reader's card to the
 * academy's data, and from the data to each helper's card (dashed where it runs only when the
 * Assistant is on). Coordinates are the scene's own px (`heroes.tsx`); decorative.
 */
export function SceneLines({
  w,
  h,
  hub,
  readers,
  helpers,
}: {
  w: number;
  h: number;
  /** The hub's start edge, end edge and middle. */
  hub: { x0: number; x1: number; y: number };
  /** Each reader card's end edge and middle. */
  readers: { x: number; y: number }[];
  /** Each helper card's start edge and middle; `dashed` when it runs only when switched on. */
  helpers: { x: number; y: number; dashed?: boolean }[];
}) {
  return (
    <svg
      aria-hidden="true"
      className="tr-lines"
      focusable="false"
      height={h}
      viewBox={`0 0 ${w} ${h}`}
      width={w}
    >
      {readers.map((r) => {
        const m = (hub.x0 + r.x) / 2;
        return (
          <path key={`r${r.y}`} d={`M${hub.x0} ${hub.y}C${m} ${hub.y} ${m} ${r.y} ${r.x} ${r.y}`} />
        );
      })}
      {helpers.map((r) => {
        const m = (hub.x1 + r.x) / 2;
        return (
          <path
            key={`h${r.y}`}
            className={r.dashed ? "dash" : undefined}
            d={`M${hub.x1} ${hub.y}C${m} ${hub.y} ${m} ${r.y} ${r.x} ${r.y}`}
          />
        );
      })}
      {[...readers, ...helpers].map((r) => (
        <circle key={`c${r.x}-${r.y}`} className="tr-lines-end" cx={r.x} cy={r.y} r="3.5" />
      ))}
    </svg>
  );
}
