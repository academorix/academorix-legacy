import { markingPath, pitchGeometry, type GoalGeometry } from "@academorix/domain";
import {
  Circle,
  DashPathEffect,
  Group,
  Line,
  Path,
  Rect,
  Skia,
  vec,
} from "@shopify/react-native-skia";
import { useMemo } from "react";

import { REALISTIC_FINISH, REALISTIC_FIXTURE } from "./palette";

/*
 * The realistic pitch on the phone (Coach Studio v2, `studio.layout.v2`): the same shared
 * geometry the console draws (`pitchGeometry`) — run-off, the surface with mowing stripes,
 * regulation lines at their real width, goals with nets, hoops, court nets and padel walls —
 * in board metres inside FieldSkia's scale transform. Colours are content (palette.ts).
 */
export function RealisticPitchSkia({ surfaceId }: { surfaceId: string | null }) {
  const g = useMemo(() => pitchGeometry(surfaceId), [surfaceId]);
  const paint = REALISTIC_FINISH[g.finish];
  const f = g.field;
  const vb = g.viewBox;
  const lines = useMemo(
    () =>
      g.lines.map((m) => ({
        path: Skia.Path.MakeFromSVGString(markingPath(m)) ?? Skia.Path.Make(),
        fill: "fill" in m && !!m.fill,
        dashed: !!m.dashed,
      })),
    [g],
  );
  return (
    <Group>
      <Rect x={vb.x} y={vb.y} width={vb.w} height={vb.h} color={paint.runoff} />
      <Rect x={f.x} y={f.y} width={f.w} height={f.h} color={paint.base} />
      {g.stripes && paint.stripe
        ? Array.from({ length: g.stripes.count }, (_, i) =>
            i % 2 ? (
              <Rect
                key={`s${i}`}
                x={f.x + i * g.stripes!.width}
                y={f.y}
                width={g.stripes!.width}
                height={f.h}
                color={paint.stripe!}
              />
            ) : null,
          )
        : null}
      {lines.map((m, i) =>
        m.fill ? (
          <Path key={`l${i}`} path={m.path} color={paint.line} />
        ) : (
          <Path
            key={`l${i}`}
            path={m.path}
            color={paint.line}
            style={STROKE}
            strokeWidth={g.lineWidth}
            strokeCap="round"
          >
            {m.dashed ? <DashPathEffect intervals={[0.6, 0.5]} /> : null}
          </Path>
        ),
      )}
      {g.goals.map((goal, i) =>
        goal.kind === "hoop" ? <Hoop key={i} goal={goal} /> : <Goal key={i} goal={goal} />,
      )}
      {g.net ? (
        <Line
          p1={vec(g.net.points[0], g.net.points[1])}
          p2={vec(g.net.points[2], g.net.points[3])}
          color={REALISTIC_FIXTURE.courtNet}
          strokeWidth={0.12}
        />
      ) : null}
      {g.walls.map((w, i) => (
        <Line
          key={`w${i}`}
          p1={vec(w.points[0], w.points[1])}
          p2={vec(w.points[2], w.points[3])}
          color={w.kind === "glass" ? REALISTIC_FIXTURE.glass : REALISTIC_FIXTURE.mesh}
          strokeWidth={w.kind === "glass" ? 0.18 : 0.1}
        >
          {w.kind === "mesh" ? <DashPathEffect intervals={[0.15, 0.12]} /> : null}
        </Line>
      ))}
    </Group>
  );
}

/** Skia paint style: strokes the outline instead of filling it. */
const STROKE = "stroke" as const;

function Goal({ goal }: { goal: GoalGeometry }) {
  const dir = goal.side === "home" ? -1 : 1;
  const top = goal.y - goal.width / 2;
  const back = goal.x + dir * goal.depth;
  const cells = Math.max(3, Math.round(goal.width / 0.5));
  return (
    <Group>
      <Rect
        x={Math.min(goal.x, back)}
        y={top}
        width={goal.depth}
        height={goal.width}
        color={REALISTIC_FIXTURE.netBack}
      />
      {Array.from({ length: cells + 1 }, (_, i) => (
        <Line
          key={i}
          p1={vec(goal.x, top + (i * goal.width) / cells)}
          p2={vec(back, top + (i * goal.width) / cells)}
          color={REALISTIC_FIXTURE.net}
          strokeWidth={0.025}
        />
      ))}
      <Line
        p1={vec(goal.x, top)}
        p2={vec(back, top)}
        color={REALISTIC_FIXTURE.post}
        strokeWidth={0.12}
      />
      <Line
        p1={vec(back, top)}
        p2={vec(back, top + goal.width)}
        color={REALISTIC_FIXTURE.post}
        strokeWidth={0.12}
      />
      <Line
        p1={vec(back, top + goal.width)}
        p2={vec(goal.x, top + goal.width)}
        color={REALISTIC_FIXTURE.post}
        strokeWidth={0.12}
      />
      <Circle cx={goal.x} cy={top} r={0.12} color={REALISTIC_FIXTURE.post} />
      <Circle cx={goal.x} cy={top + goal.width} r={0.12} color={REALISTIC_FIXTURE.post} />
    </Group>
  );
}

function Hoop({ goal }: { goal: GoalGeometry }) {
  const dir = goal.side === "home" ? -1 : 1;
  const board = goal.x + dir * goal.depth;
  return (
    <Group>
      <Line
        p1={vec(board, goal.y - goal.width / 2)}
        p2={vec(board, goal.y + goal.width / 2)}
        color={REALISTIC_FIXTURE.backboard}
        strokeWidth={0.1}
      />
      <Circle
        cx={goal.x}
        cy={goal.y}
        r={0.225}
        color={REALISTIC_FIXTURE.hoop}
        style={STROKE}
        strokeWidth={0.06}
      />
    </Group>
  );
}
