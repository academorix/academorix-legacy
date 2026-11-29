import { applyFormation, emptyBoardContent, type BoardContent } from "@academorix/domain";

/*
 * The academy rondo's diagram in the demo world (demo-world-development.ts, block "studio
 * diagram"): a 7-a-side 2-3-1 with two steps in which the front three press a few metres up the
 * pitch, so the drill library's preview has something to play. Pure: no I/O.
 */
export function rondoDiagram(): BoardContent {
  const placed = applyFormation(emptyBoardContent("field", "football-7"), "7-231");
  const press = placed.tokens.slice(-3);
  const step = (id: string, dx: number) => ({
    id,
    durationMs: 1500,
    label: null,
    positions: Object.fromEntries(press.map((t) => [t.id, { x: t.x + dx, y: t.y }])),
  });
  return { ...placed, formationId: "7-231", frames: [step("f1", 3), step("f2", 6)] };
}
