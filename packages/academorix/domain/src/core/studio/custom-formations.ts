/**
 * Academy formations (row 2.67): a tenant's own shapes beside the built-in library.
 * `formation(id, custom)` / `formationsFor(format, custom)` merge the two; this file holds
 * the rules a saved shape must pass — which formats the sport plays and how many players
 * a side fields on that format.
 */
import { sport } from "../sports/sports";
import {
  formation,
  formationArea,
  formationsFor,
  type Formation,
  type FormationArea,
  type FormationSlot,
} from "./formations";
import type { BoardContent } from "./schema";
import { SURFACES, surface as surfaceOf, type FormatKey } from "./surfaces";

export interface FormationDraft {
  sportKey: string;
  format: FormatKey;
  name: string;
  area: FormationArea;
  phase: Formation["phase"];
  slots: readonly FormationSlot[];
}

const PHASES: readonly Formation["phase"][] = ["shape", "attack", "defence", "rotation"];

/** Formats a sport plays on, from its Studio surfaces (picker order, no repeats). */
export function formatsForSport(sportKey: string): FormatKey[] {
  return [...new Set(sport(sportKey).studio.surfaces.map((id) => SURFACES[id].format))];
}

/** Players per side on a format (null = free, e.g. a generic field). */
export function sidePlayers(format: FormatKey): number | null {
  return Object.values(SURFACES).find((s) => s.format === format)?.playersPerSide ?? null;
}

/** Most players a free-format formation may hold. */
const MAX_FREE_SLOTS = 30;

/** Why a draft can't be saved, or null when it's fine. Messages are user-facing. */
export function checkFormationDraft(d: FormationDraft): string | null {
  const name = d.name.trim();
  if (name.length < 1 || name.length > 40) return "give the formation a name (up to 40 characters)";
  if (!formatsForSport(d.sportKey).includes(d.format))
    return "this sport doesn't play on that format";
  if (d.area !== "full" && d.area !== "own_half") return "area is full | own_half";
  if (!PHASES.includes(d.phase)) return "phase is shape | attack | defence | rotation";
  const side = sidePlayers(d.format);
  if (side !== null && d.slots.length !== side)
    return `this format fields ${side} players — the formation has ${d.slots.length}`;
  if (side === null && (d.slots.length < 1 || d.slots.length > MAX_FREE_SLOTS))
    return `a formation holds 1–${MAX_FREE_SLOTS} players`;
  const ids = new Set<string>();
  for (const s of d.slots) {
    if (!/^[a-z0-9_-]{1,12}$/.test(s.id)) return "slot ids are 1–12 lowercase letters or digits";
    if (ids.has(s.id)) return "every slot needs its own id";
    ids.add(s.id);
    if (s.role.trim().length < 1 || s.role.trim().length > 4)
      return "a position code is 1–4 characters";
    if (!(s.depth >= 0 && s.depth <= 1 && s.lateral >= 0 && s.lateral <= 1))
      return "slot positions are between 0 and 1";
  }
  return null;
}

const SLOT_ID = /^[a-z0-9_-]{1,12}$/;
const unit = (v: number) => Math.min(1, Math.max(0, Math.round(v * 1000) / 1000));

/**
 * "Save as formation": the board's own players (home tokens) as a draft — the inverse of
 * `placeFormation`, so saving and re-placing lands every token where it was. The area
 * follows the formation already on the board, else the format's first built-in. Run
 * `checkFormationDraft` on the result before saving (the slot count may not fit).
 */
export function formationDraftFromBoard(
  b: BoardContent,
  input: { sportKey: string; name: string; custom?: readonly Formation[] },
): FormationDraft | null {
  if (!b.surfaceId) return null;
  const s = surfaceOf(b.surfaceId);
  const placed = formation(b.formationId, input.custom);
  const area: FormationArea =
    (placed?.format === s.format ? placed.area : formationsFor(s.format)[0]?.area) ?? "full";
  const a = formationArea(s, area);
  const insetX = a.w * 0.03;
  const insetY = a.h * 0.05;
  const used = new Set<string>();
  const slots = b.tokens
    .filter((t) => t.kind === "player")
    .map((t, i): FormationSlot => {
      let id = t.slotId && SLOT_ID.test(t.slotId) && !used.has(t.slotId) ? t.slotId : `s${i + 1}`;
      for (let n = i + 2; used.has(id); n++) id = `s${n}`;
      used.add(id);
      return {
        id,
        role: (t.role ?? t.label).trim().slice(0, 4) || "P",
        depth: unit((t.x - a.x - insetX) / (a.w - 2 * insetX)),
        lateral: unit((t.y - a.y - insetY) / (a.h - 2 * insetY)),
      };
    });
  return {
    sportKey: input.sportKey,
    format: s.format,
    name: input.name.trim(),
    area,
    phase: "shape",
    slots,
  };
}
