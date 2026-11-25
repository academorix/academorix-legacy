/**
 * The drawn parts of the residency maps (allow-listed in `ci/scripts/illustration-allowlist.json`:
 * a diagram of where data is stored and processed, drawn from data): the dotted land, the arcs
 * from "Your academy" to each place, and the small legend keys that repeat those marks. Tokens
 * only (`styles/land/trust.css`); geography, so it never mirrors. Decorative: the places are
 * buttons with names, and the list under the map says everything again.
 */
import { MAP_H, MAP_W, arcPath, hasArc, type ResolvedPlace } from "./geo";
import { DR_H, DR_LAND, DR_W } from "./dr-world";
import { HOME_MS, PLACE_MS, arcArrive, arcStart, delay } from "./map-motion";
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
    const d = p.geo && hasArc(p) ? arcPath(p.geo) : null;
    return d ? [{ key: p.key, d, ai: p.kind === "ai" }] : [];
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
      {/* the entrance draws each arc by a mask that reveals it along its length (map-motion.ts) */}
      <defs>
        {arcs.map((a, i) => (
          <mask
            key={a.key}
            height={MAP_H * 3}
            id={`${id}-reveal-${a.key}`}
            maskUnits="userSpaceOnUse"
            width={MAP_W * 3}
            x={-MAP_W}
            y={-MAP_H}
          >
            <path className="mp-reveal" d={a.d} pathLength={100} style={delay(arcStart(i))} />
          </mask>
        ))}
      </defs>
      {arcs.map((a, i) => (
        <g
          key={a.key}
          className="tm-arcg"
          data-on={active === a.key ? "" : undefined}
          style={delay(arcStart(i))}
        >
          <path
            className={a.ai ? "tm-arc ai" : "tm-arc st"}
            d={a.d}
            mask={`url(#${id}-reveal-${a.key})`}
          />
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
 */
export function ResidencyDots({
  id,
  home,
  ring,
  pins,
  active,
}: {
  /** A unique prefix for the ids the drawing defines (one map per page is the norm). */
  id: string;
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
      className="dr-svg mp-wipe"
      focusable="false"
      preserveAspectRatio="xMidYMid meet"
      viewBox={`0 0 ${DR_W} ${DR_H}`}
    >
      <path className="dr-land" d={DR_LAND} />
      <defs>
        {pins.map((p, i) => (
          <mask
            key={`${p.x}-${p.y}`}
            height={DR_H * 3}
            id={`${id}-reveal-${i}`}
            maskUnits="userSpaceOnUse"
            width={DR_W * 3}
            x={-DR_W}
            y={-DR_H}
          >
            <path
              className="mp-reveal"
              d={`M${home.x} ${home.y}Q${p.c[0]} ${p.c[1]} ${p.x} ${p.y}`}
              pathLength={100}
              style={delay(arcStart(i))}
            />
          </mask>
        ))}
      </defs>
      {pins.map((p, i) => {
        const d = `M${home.x} ${home.y}Q${p.c[0]} ${p.c[1]} ${p.x} ${p.y}`;
        return (
          <g
            key={`${p.x}-${p.y}`}
            className="dr-arcg"
            data-on={active && active === p.key ? "" : undefined}
            style={delay(arcStart(i))}
          >
            <path className="dr-arc" d={d} mask={`url(#${id}-reveal-${i})`} />
            <path className="dr-arc-hi" d={d} />
            <path className="dr-comet" d={d} pathLength={100} />
          </g>
        );
      })}
      {ring ? (
        <circle
          className="dr-ring mp-pop"
          cx={ring.x}
          cy={ring.y}
          r="2.6"
          style={delay(PLACE_MS)}
        />
      ) : null}
      <g className="mp-pop" style={delay(HOME_MS)}>
        <circle className="dr-halo" cx={home.x} cy={home.y} r="6" />
        <circle className="dr-halo2" cx={home.x} cy={home.y} r="3.6" />
        <circle className="dr-home" cx={home.x} cy={home.y} r="1.6" />
      </g>
      {pins.map((p, i) => (
        <circle
          key={`${p.x}-${p.y}`}
          className="dr-pin mp-pop"
          cx={p.x}
          cy={p.y}
          r="1.1"
          style={delay(arcArrive(i))}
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
