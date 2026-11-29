/**
 * Coach Studio v2 (plan §13, ADR 0039) as plain data: the mode tabs and panel tabs, where the AI
 * cursor sits while it drafts, the AI tab's step list ("Worked for 6s"). Type-only imports, so `scripts/__tests__/studio-v2.test.mjs` runs it directly.
 */
import type { AcademorixMessageKey } from "@academorix/i18n/definitions";

/** Header mode tabs, in order. */
export const V2_MODES = ["board", "plan", "lineup", "replay"] as const;
export type V2Mode = (typeof V2_MODES)[number];

/** Side panel tabs, in order. */
export const V2_PANEL_TABS = ["inspector", "roster", "ai", "comments"] as const;
export type V2PanelTab = (typeof V2_PANEL_TABS)[number];

/** Where each mode tab links from a board (plans and lineups are listed on Studio home). */
export const V2_MODE_LINKS: Readonly<Record<Exclude<V2Mode, "board">, string>> = {
  plan: "/studio#plans",
  lineup: "/studio#lineups",
  replay: "/studio/event-map",
};

interface Pt {
  x: number;
  y: number;
}

/**
 * The AI cursor while it drafts (board metres): the middle of the elements it is drafting on,
 * else the middle of the field. Null when nothing is drafting (the cursor is hidden).
 */
export function aiCursorAt(
  drafting: readonly string[],
  positions: ReadonlyMap<string, Pt>,
  field: { x: number; y: number; w: number; h: number },
): Pt | null {
  if (!drafting.length) return null;
  const pts = drafting.map((id) => positions.get(id)).filter((p): p is Pt => !!p);
  if (!pts.length) return { x: field.x + field.w / 2, y: field.y + field.h / 2 };
  const x = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const y = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
}

/** One line of the AI tab's step list. */
export interface AiStep {
  key: string;
  /** i18n key + values. */
  label: AcademorixMessageKey;
  values?: Record<string, string | number>;
  state: "done" | "working";
}

/**
 * The AI tab's step list for a session draft: reading the team, the goals and the recent
 * sessions, then one line per drafted drill. `consented` / `withheld` say whose data was used,
 * by count (never names).
 */
export function sessionDraftSteps(
  phase: "working" | "done",
  r: { consented: number; withheld: number; blocks: number } | null,
): AiStep[] {
  if (phase === "working" || !r)
    return [
      { key: "team", label: "console.studio.ai.step.team", state: "done" },
      { key: "draft", label: "console.studio.ai.step.drafting", state: "working" },
    ];
  return [
    {
      key: "team",
      label: "console.studio.ai.step.consent",
      values: { consented: r.consented, withheld: r.withheld },
      state: "done",
    },
    { key: "recent", label: "console.studio.ai.step.recent", state: "done" },
    {
      key: "draft",
      label: "console.studio.ai.step.drafted",
      values: { count: r.blocks },
      state: "done",
    },
  ];
}

/** Whole seconds between two instants ("Worked for 6s"); never negative. */
export const workedSeconds = (startedAt: number, endedAt: number): number =>
  Math.max(0, Math.round((endedAt - startedAt) / 1000));
