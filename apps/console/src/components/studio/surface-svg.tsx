import {
  markingPath,
  surface as surfaceOf,
  visibleArrows,
  type BoardContent,
  type ElementPatch,
  type Point,
} from "@academorix/domain";
import { clsx } from "clsx";

import {
  ARROW_PAINT,
  EQUIPMENT_PAINT,
  GROUND_PAINT,
  RUNOFF,
  TOKEN_PAINT,
  ZONE_PAINT,
  tokenRadius,
  wavyPoints,
} from "./palette";

/** Two points of an arrowhead's base plus its tip, for a path ending at (x1, y1). */
export function arrowHead(points: readonly number[], size: number): number[] {
  const n = points.length;
  const x1 = points[n - 2]!;
  const y1 = points[n - 1]!;
  const x0 = points[n - 4]!;
  const y0 = points[n - 3]!;
  const a = Math.atan2(y1 - y0, x1 - x0);
  const spread = 0.45;
  return [
    x1 - size * Math.cos(a - spread),
    y1 - size * Math.sin(a - spread),
    x1,
    y1,
    x1 - size * Math.cos(a + spread),
    y1 - size * Math.sin(a + spread),
  ];
}

const initials = (label: string) =>
  label
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 3)
    .toUpperCase();

/**
 * A static SVG drawing of a field board — previews, the lineup pitch, print. No canvas:
 * it keeps Konva out of every route but the editor.
 */
export function SurfaceSvg({
  content,
  positions,
  highlightAthleteId,
  label,
  className,
  keyframe,
  showNames = false,
  patches,
}: {
  content: BoardContent;
  /** Override positions (playback). */
  positions?: ReadonlyMap<string, Point>;
  highlightAthleteId?: string | null;
  label: string;
  className?: string;
  /** Show arrows up to this keyframe (default: all). */
  keyframe?: number;
  showNames?: boolean;
  /** Per-element patches at the current step (visibility, zone size, note text). */
  patches?: ReadonlyMap<string, ElementPatch>;
}) {
  const s = surfaceOf(content.surfaceId);
  const paint = GROUND_PAINT[s.ground];
  const vb = s.viewBox;
  const r = tokenRadius(s.field.w);
  const hidden = new Set(content.layers.filter((l) => !l.visible).map((l) => l.id));
  const pos = (id: string, p: Point) => positions?.get(id) ?? p;
  const arrows = visibleArrows(content, keyframe ?? Number.MAX_SAFE_INTEGER).filter(
    (a) => !hidden.has(a.layerId),
  );
  const stripes = 10;

  return (
    <svg
      aria-label={label}
      className={clsx("block h-auto w-full", className)}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
    >
      <rect fill={RUNOFF[s.ground]} height={vb.h} width={vb.w} x={vb.x} y={vb.y} />
      <rect fill={paint.fill} height={s.field.h} width={s.field.w} x={s.field.x} y={s.field.y} />
      {s.ground === "grass"
        ? Array.from({ length: stripes }, (_, i) =>
            i % 2 ? (
              <rect
                key={i}
                fill={paint.stripe}
                height={s.field.h}
                width={s.field.w / stripes}
                x={s.field.x + (i * s.field.w) / stripes}
                y={s.field.y}
              />
            ) : null,
          )
        : null}
      {s.markings.map((m, i) => (
        <path
          key={i}
          d={markingPath(m)}
          fill={"fill" in m && m.fill ? paint.line : "none"}
          stroke={paint.line}
          strokeDasharray={m.dashed ? "0.6 0.5" : undefined}
          strokeWidth={0.12}
        />
      ))}
      {content.zones
        .filter((z) => {
          if (hidden.has(z.layerId)) return false;
          const patch = patches?.get(z.id);
          return patch?.visible !== false;
        })
        .map((z) => {
          const patch = patches?.get(z.id);
          const zx = patch?.x ?? z.x;
          const zy = patch?.y ?? z.y;
          const zw = patch?.w ?? z.w;
          const zh = patch?.h ?? z.h;
          return z.shape === "rect" ? (
            <rect
              key={z.id}
              fill={ZONE_PAINT[z.tone]}
              fillOpacity={0.22}
              height={zh}
              stroke={ZONE_PAINT[z.tone]}
              strokeWidth={0.12}
              width={zw}
              x={zx}
              y={zy}
            />
          ) : (
            <ellipse
              key={z.id}
              cx={zx + zw / 2}
              cy={zy + zh / 2}
              fill={ZONE_PAINT[z.tone]}
              fillOpacity={0.22}
              rx={zw / 2}
              ry={zh / 2}
              stroke={ZONE_PAINT[z.tone]}
              strokeWidth={0.12}
            />
          );
        })}
      {content.equipment
        .filter((e) => {
          if (hidden.has(e.layerId)) return false;
          const patch = patches?.get(e.id);
          return patch?.visible !== false;
        })
        .map((e) => {
          const p = pos(e.id, e);
          const c = EQUIPMENT_PAINT[e.kind];
          return e.kind === "goal" || e.kind === "mini_goal" ? (
            <rect
              key={e.id}
              fill="none"
              height={e.kind === "goal" ? 3 : 1.6}
              stroke={c}
              strokeWidth={0.2}
              transform={`rotate(${e.rotation} ${p.x} ${p.y})`}
              width={0.8}
              x={p.x - 0.4}
              y={p.y - (e.kind === "goal" ? 1.5 : 0.8)}
            />
          ) : (
            <polygon
              key={e.id}
              fill={c}
              points={`${p.x},${p.y - r * 0.7} ${p.x + r * 0.55},${p.y + r * 0.45} ${p.x - r * 0.55},${p.y + r * 0.45}`}
              stroke="#1a1a1a"
              strokeWidth={0.06}
            />
          );
        })}
      {arrows.map((a) => {
        const paintA = ARROW_PAINT[a.type];
        const pts = a.type === "dribble" ? wavyPoints(a.points, 0.35, 1.2) : [...a.points];
        const style = a.style ?? "arrow";
        const isFreehand = style === "freehand";
        const isLine = style === "line";

        // For freehand, create a smooth path through all points
        const freehandPath =
          isFreehand && pts.length > 2
            ? pts.length === 4
              ? // For exactly 2 points (4 coords), just draw a line
                `M ${pts[0]} ${pts[1]} L ${pts[2]} ${pts[3]}`
              : pts.length === 6
                ? // For 3 points, use a single quadratic curve
                  `M ${pts[0]} ${pts[1]} Q ${pts[2]} ${pts[3]} ${pts[4]} ${pts[5]}`
                : // For 4+ points, build smooth curve through midpoints
                  (() => {
                    const parts: string[] = [`M ${pts[0]} ${pts[1]}`];
                    // Process pairs of points, creating quadratic curves through midpoints
                    for (let i = 2; i < pts.length - 2; i += 2) {
                      const x0 = pts[i - 2];
                      const y0 = pts[i - 1];
                      const x1 = pts[i];
                      const y1 = pts[i + 1];
                      // Next point exists
                      if (i + 3 < pts.length) {
                        const x2 = pts[i + 2];
                        const y2 = pts[i + 3];
                        // Midpoint between current and next
                        const mx = (x1 + x2) / 2;
                        const my = (y1 + y2) / 2;
                        // Quadratic curve with current point as control
                        parts.push(`Q ${x1} ${y1} ${mx} ${my}`);
                      } else {
                        // Last segment - draw line to endpoint
                        parts.push(`L ${x1} ${y1}`);
                      }
                    }
                    // Final line to last point
                    parts.push(`L ${pts[pts.length - 2]} ${pts[pts.length - 1]}`);
                    return parts.join(" ");
                  })()
            : null;

        return (
          <g key={a.id}>
            {isFreehand && freehandPath ? (
              <path
                d={freehandPath}
                fill="none"
                stroke={paintA.color}
                strokeDasharray={paintA.dash?.join(" ")}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={paintA.width}
              />
            ) : (
              <>
                <polyline
                  fill="none"
                  points={pts.join(" ")}
                  stroke={paintA.color}
                  strokeDasharray={paintA.dash?.join(" ")}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={paintA.width}
                />
                {!isLine && (
                  <polygon fill={paintA.color} points={arrowHead(a.points, 0.9).join(" ")} />
                )}
              </>
            )}
          </g>
        );
      })}
      {content.tokens
        .filter((t) => {
          if (hidden.has(t.layerId)) return false;
          const patch = patches?.get(t.id);
          return patch?.visible !== false;
        })
        .map((t) => {
          const p = pos(t.id, t);
          const tp = TOKEN_PAINT[t.kind];
          const mine = highlightAthleteId && t.athleteId === highlightAthleteId;
          const dim = highlightAthleteId && !mine;
          const rr = t.kind === "ball" ? r * 0.45 : r;
          const text = t.number !== null ? String(t.number) : initials(t.label || t.role || "");
          return (
            <g key={t.id} opacity={dim ? 0.55 : 1}>
              {mine ? (
                <circle
                  cx={p.x}
                  cy={p.y}
                  fill="none"
                  r={rr * 1.7}
                  stroke="#ffffff"
                  strokeWidth={0.18}
                />
              ) : null}
              <circle
                cx={p.x}
                cy={p.y}
                fill={tp.fill}
                r={rr}
                stroke={tp.stroke}
                strokeWidth={0.08}
              />
              {t.kind !== "ball" && text ? (
                <text
                  dominantBaseline="central"
                  fill={tp.text}
                  fontFamily="Barlow Condensed, Barlow, sans-serif"
                  fontSize={rr * 0.95}
                  fontWeight={800}
                  textAnchor="middle"
                  x={p.x}
                  y={p.y}
                >
                  {text}
                </text>
              ) : null}
              {showNames && t.kind !== "ball" && t.label ? (
                <text
                  fill="#ffffff"
                  fontFamily="Barlow, sans-serif"
                  fontSize={rr * 0.7}
                  fontWeight={600}
                  paintOrder="stroke"
                  stroke="rgba(0,0,0,0.55)"
                  strokeWidth={0.12}
                  textAnchor="middle"
                  x={p.x}
                  y={p.y + rr * 1.9}
                >
                  {t.label}
                </text>
              ) : null}
            </g>
          );
        })}
      {content.notes
        .filter((n) => {
          if (hidden.has(n.layerId)) return false;
          const patch = patches?.get(n.id);
          return patch?.visible !== false;
        })
        .map((n) => {
          const patch = patches?.get(n.id);
          const nx = patch?.x ?? n.x;
          const ny = patch?.y ?? n.y;
          const ntext = patch?.text ?? n.text;

          if (n.style === "marker") {
            // Marker: filled circle with label
            const markerRadius = r * 0.7;
            return (
              <g key={n.id}>
                <circle
                  cx={nx}
                  cy={ny}
                  fill="#c6f432"
                  r={markerRadius}
                  stroke="#141612"
                  strokeWidth={0.08}
                />
                <text
                  dominantBaseline="central"
                  fill="#141612"
                  fontFamily="Barlow Condensed, Barlow, sans-serif"
                  fontSize={markerRadius * 0.9}
                  fontWeight={800}
                  textAnchor="middle"
                  x={nx}
                  y={ny}
                >
                  {ntext}
                </text>
              </g>
            );
          }

          return (
            <text
              key={n.id}
              fill="#ffffff"
              fontFamily="Barlow, sans-serif"
              fontSize={r * 0.8}
              fontWeight={600}
              paintOrder="stroke"
              stroke="rgba(0,0,0,0.6)"
              strokeWidth={0.12}
              x={nx}
              y={ny}
            >
              {ntext}
            </text>
          );
        })}
    </svg>
  );
}
