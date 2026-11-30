import { markingPath, pitchGeometry, type GoalGeometry } from "@academorix/domain";

import { scene, type SceneNode } from "../konva-scene";
import { FIXTURE_PAINT, FLOODLIGHT, FINISH_PAINT, grainSpecks } from "./realistic-paint";

/*
 * The realistic pitch (Coach Studio v2, plan §13): drawn to scale from the shared geometry
 * (`pitchGeometry`, the same the phone uses) — run-off, the surface with mowing stripes or
 * board seams, subtle grain, regulation lines at their real width, goals with nets, hoops and
 * backboards, nets across courts, padel glass and mesh, volleyball rotation positions, and
 * floodlight shading. Board metres in, a Konva scene out (konva-scene.ts; the board canvas keeps
 * it per surface, so an unchanged pitch is never re-applied); colours are content
 * (`realistic-paint.ts`), so the PNG / PDF / video export draws the same pixels.
 */
export function realisticSurface(surfaceId: string | null): SceneNode {
  const g = pitchGeometry(surfaceId);
  const paint = FINISH_PAINT[g.finish];
  const f = g.field;
  const vb = g.viewBox;
  const grain = grainSpecks(f, g.finish === "grass" ? 6 : 3);
  const seams = g.finish === "wood" ? Math.round(f.h / 0.9) : 0;
  const stripe = paint.stripe;
  const stripes = g.stripes;

  return scene.Group({ listening: false, name: "ground" }, [
    scene.Rect({ fill: paint.runoff, height: vb.h, width: vb.w, x: vb.x, y: vb.y }),
    scene.Rect({ fill: paint.base, height: f.h, width: f.w, x: f.x, y: f.y }),
    stripes && stripe
      ? Array.from({ length: stripes.count }, (_, i) =>
          i % 2
            ? scene.Rect({
                key: `s${i}`,
                fill: stripe,
                height: f.h,
                width: stripes.width,
                x: f.x + i * stripes.width,
                y: f.y,
              })
            : null,
        )
      : null,
    seams && stripe
      ? Array.from({ length: seams }, (_, i) =>
          scene.Line({
            key: `w${i}`,
            points: [f.x, f.y + (i * f.h) / seams, f.x + f.w, f.y + (i * f.h) / seams],
            stroke: stripe,
            strokeWidth: 0.03,
          }),
        )
      : null,
    grain.map((p, i) =>
      scene.Circle({ key: `g${i}`, fill: paint.grain, radius: p.r, x: p.x, y: p.y }),
    ),
    g.zones.map((z) =>
      scene.Group({ key: z.id }, [
        scene.Rect({
          dash: [0.3, 0.3],
          fill: FIXTURE_PAINT.zone,
          height: z.rect.h,
          stroke: FIXTURE_PAINT.zoneLabel,
          strokeWidth: 0.04,
          width: z.rect.w,
          x: z.rect.x,
          y: z.rect.y,
        }),
        scene.Text({
          align: "center",
          fill: FIXTURE_PAINT.zoneLabel,
          fontSize: Math.min(z.rect.w, z.rect.h) * 0.4,
          fontStyle: "bold",
          text: z.label,
          verticalAlign: "middle",
          height: z.rect.h,
          width: z.rect.w,
          x: z.rect.x,
          y: z.rect.y,
        }),
      ]),
    ),
    g.lines.map((m, i) =>
      scene.Path({
        key: `l${i}`,
        dash: m.dashed ? [0.6, 0.5] : undefined,
        data: markingPath(m),
        fill: "fill" in m && m.fill ? paint.line : undefined,
        lineCap: "round",
        stroke: paint.line,
        strokeWidth: g.lineWidth,
      }),
    ),
    g.goals.map((goal, i) => (goal.kind === "hoop" ? hoop(goal, i) : goalFrame(goal, i))),
    g.net
      ? scene.Line({
          points: [...g.net.points],
          shadowColor: FIXTURE_PAINT.netShadow,
          shadowOpacity: 0.35,
          shadowBlur: 0.4,
          stroke: FIXTURE_PAINT.courtNet,
          strokeWidth: 0.12,
        })
      : null,
    g.walls.map((w, i) =>
      scene.Line({
        key: `wall${i}`,
        dash: w.kind === "mesh" ? [0.15, 0.12] : undefined,
        points: [...w.points],
        stroke: w.kind === "glass" ? FIXTURE_PAINT.glass : FIXTURE_PAINT.mesh,
        strokeWidth: w.kind === "glass" ? 0.18 : 0.1,
      }),
    ),
    floodlights(f),
  ]);
}

/** A goal frame on its line with a net behind it (posts 12 cm, net in a light cross-hatch). */
function goalFrame(goal: GoalGeometry, key: number): SceneNode {
  const dir = goal.side === "home" ? -1 : 1;
  const top = goal.y - goal.width / 2;
  const back = goal.x + dir * goal.depth;
  const x0 = Math.min(goal.x, back);
  const cells = Math.max(3, Math.round(goal.width / 0.5));
  const deep = Math.max(2, Math.round(goal.depth / 0.5));
  return scene.Group({ key: `goal${key}` }, [
    scene.Rect({
      fill: FIXTURE_PAINT.netBack,
      height: goal.width,
      width: goal.depth,
      x: x0,
      y: top,
    }),
    Array.from({ length: cells + 1 }, (_, i) =>
      scene.Line({
        key: `h${i}`,
        points: [goal.x, top + (i * goal.width) / cells, back, top + (i * goal.width) / cells],
        stroke: FIXTURE_PAINT.net,
        strokeWidth: 0.025,
      }),
    ),
    Array.from({ length: deep + 1 }, (_, i) =>
      scene.Line({
        key: `v${i}`,
        points: [
          goal.x + (dir * i * goal.depth) / deep,
          top,
          goal.x + (dir * i * goal.depth) / deep,
          top + goal.width,
        ],
        stroke: FIXTURE_PAINT.net,
        strokeWidth: 0.025,
      }),
    ),
    scene.Line({
      points: [goal.x, top, back, top, back, top + goal.width, goal.x, top + goal.width],
      shadowColor: FIXTURE_PAINT.postShadow,
      shadowBlur: 0.3,
      stroke: FIXTURE_PAINT.post,
      strokeWidth: 0.12,
    }),
    scene.Circle({ fill: FIXTURE_PAINT.post, radius: 0.12, x: goal.x, y: top }),
    scene.Circle({ fill: FIXTURE_PAINT.post, radius: 0.12, x: goal.x, y: top + goal.width }),
  ]);
}

/** A basketball hoop: backboard 1.8 m wide at 1.2 m from the end line, ring 45 cm. */
function hoop(goal: GoalGeometry, key: number): SceneNode {
  const dir = goal.side === "home" ? -1 : 1;
  const board = goal.x + dir * goal.depth;
  return scene.Group({ key: `hoop${key}` }, [
    scene.Line({
      points: [board, goal.y - goal.width / 2, board, goal.y + goal.width / 2],
      stroke: FIXTURE_PAINT.backboard,
      strokeWidth: 0.1,
    }),
    scene.Circle({
      radius: 0.225,
      stroke: FIXTURE_PAINT.hoop,
      strokeWidth: 0.06,
      x: goal.x,
      y: goal.y,
    }),
  ]);
}

/** Four corner light pools and a vignette (radial gradients; content colours). */
function floodlights(f: { x: number; y: number; w: number; h: number }): SceneNode {
  const r = Math.max(f.w, f.h) * 0.55;
  const corners: readonly (readonly [number, number])[] = [
    [f.x, f.y],
    [f.x + f.w, f.y],
    [f.x, f.y + f.h],
    [f.x + f.w, f.y + f.h],
  ];
  return scene.Group({}, [
    corners.map(([x, y], i) =>
      scene.Rect({
        key: i,
        fillRadialGradientColorStops: [0, FLOODLIGHT.pool[0], 1, FLOODLIGHT.pool[1]],
        fillRadialGradientEndPoint: { x: x - f.x, y: y - f.y },
        fillRadialGradientEndRadius: r,
        fillRadialGradientStartPoint: { x: x - f.x, y: y - f.y },
        fillRadialGradientStartRadius: 0,
        height: f.h,
        width: f.w,
        x: f.x,
        y: f.y,
      }),
    ),
    scene.Rect({
      fillRadialGradientColorStops: [0.55, FLOODLIGHT.vignette[0], 1, FLOODLIGHT.vignette[1]],
      fillRadialGradientEndPoint: { x: f.w / 2, y: f.h / 2 },
      fillRadialGradientEndRadius: Math.hypot(f.w, f.h) / 2,
      fillRadialGradientStartPoint: { x: f.w / 2, y: f.h / 2 },
      fillRadialGradientStartRadius: 0,
      height: f.h,
      width: f.w,
      x: f.x,
      y: f.y,
    }),
  ]);
}
