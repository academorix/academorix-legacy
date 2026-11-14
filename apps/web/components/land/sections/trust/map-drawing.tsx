/**
 * The drawn parts of the residency map (allow-listed in `ci/scripts/illustration-allowlist.json`:
 * a diagram of where data is stored and processed, drawn from data): the dotted land, the arcs
 * from "Your academy" to each place, and the small legend keys that repeat those marks. Tokens
 * only (`styles/land/trust.css`); geography, so it never mirrors. Decorative: the places are
 * buttons with names, and the list under the map says everything again.
 */
import { MAP_H, MAP_W, arcPath, type ResolvedPlace } from "./geo";
import { WORLD_LAND } from "./world";

export function MapDrawing({ places, id }: { places: readonly ResolvedPlace[]; id: string }) {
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
        <g key={a.key}>
          <path className={a.ai ? "tm-arc ai" : "tm-arc st"} d={a.d} />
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
