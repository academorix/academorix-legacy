import {
  activeAttributes,
  parseSwimTime,
  formatSwimTime,
  sport,
  type AttributeDef,
  type AttributeValues,
  type TenantSport,
} from "@academorix/domain";

/*
 * The fields an assessment shows, used by the single-player entry (player-card/assessment-entry);
 * `gridFields` / `cellText` / `readCell` / `changedValues` wait for the squad grid, which lands
 * once the assessment-round routes exist. Everything comes from the sport's `SportConfig.card` and
 * attribute set and the academy's active subset; nothing branches on a sport's name.
 */

/**
 * Field order: the card's own stats first (in card order), then the grade, then the chips,
 * then anything else in the attribute set — all read from `SportConfig.card` + the attribute
 * set, never from a branch on the sport. Only the academy's active subset (`overlay`) is offered.
 */
export function orderedFields(sportKey: string, overlay?: readonly TenantSport[]): AttributeDef[] {
  const cfg = sport(sportKey);
  const defs = activeAttributes(cfg.key, overlay);
  const keys = [
    ...cfg.card.stats.filter((s) => s.source === "attribute").map((s) => s.key),
    ...(cfg.card.grade ? [cfg.card.grade.attribute, cfg.card.grade.stripesAttribute] : []),
    ...(cfg.card.position ? [cfg.card.position] : []),
    ...cfg.card.meta,
  ];
  const seen = new Set<string>();
  const out: AttributeDef[] = [];
  for (const k of [...keys, ...defs.map((d) => d.key)]) {
    const d = defs.find((x) => x.key === k);
    if (d && !seen.has(k)) {
      seen.add(k);
      out.push(d);
    }
  }
  return out;
}

/** What a grid cell can hold: a rating, a number or a time. Belts, positions and yes/no stay on the card. */
export const isGridField = (d: AttributeDef) =>
  d.type === "rating" || d.type === "number" || d.type === "duration";

export const gridFields = (sportKey: string, overlay?: readonly TenantSport[]) =>
  orderedFields(sportKey, overlay).filter(isGridField);

/** The text a cell opens with: a time as m:ss.hh, a number as it is, blank when unset. */
export function cellText(def: AttributeDef, value: AttributeValues[string] | undefined): string {
  if (typeof value !== "number") return "";
  return def.type === "duration" ? formatSwimTime(value) : String(value);
}

/**
 * Reads what was typed: undefined when blank (no change), null when it cannot be read or is out of
 * range (ratings are whole numbers inside the field's min and max), else the number.
 */
export function readCell(def: AttributeDef, raw: string): number | undefined | null {
  const s = raw.trim();
  if (s === "") return undefined;
  if (def.type === "duration") return parseSwimTime(s.replace(",", "."));
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  if (def.type === "rating" && !Number.isInteger(n)) return null;
  if (def.min !== undefined && n < def.min) return null;
  if (def.max !== undefined && n > def.max) return null;
  return n;
}

export interface RowChanges {
  /** Only the values that differ from `base` (the server takes just these). */
  values: Record<string, number>;
  /** Keys of the cells that cannot be read. */
  invalid: string[];
}

/** What a player's typed cells change against what is saved. Blank cells are not a change. */
export function changedValues(
  defs: readonly AttributeDef[],
  base: AttributeValues,
  typed: Readonly<Record<string, string>>,
): RowChanges {
  const values: Record<string, number> = {};
  const invalid: string[] = [];
  for (const def of defs) {
    const raw = typed[def.key];
    if (raw === undefined) continue;
    const read = readCell(def, raw);
    if (read === null) invalid.push(def.key);
    else if (read !== undefined && base[def.key] !== read) values[def.key] = read;
  }
  return { values, invalid };
}
