/*
 * An academy's module flags on its operator page (gap C-15). The platform catalogue says which
 * modules exist and what they default to; the academy's own overrides come with the academy.
 * This only turns those two answers into rows and turns a pick into the value the server takes
 * (`null` removes the override). Whether the operator may write, and whether a module may be
 * switched on (e.g. `community` platform-wide), is the server's answer; nothing is decided here.
 */

export type ModulePick = "on" | "off" | "inherit";

export interface CatalogueFlagLike {
  key: string;
  kind: string;
  type: string;
  label: string;
  default: boolean | number | string;
  override: boolean | number | string | null;
  tenantOverridable: boolean;
}

export interface AcademyFlagLike {
  key: string;
  value: boolean | number | string | null;
}

export interface ModuleRow {
  key: string;
  label: string;
  /** The academy's own override, or null when it follows the platform. */
  override: boolean | null;
  /** What the platform gives an academy without an override. */
  platform: boolean;
  /** What the academy gets now. */
  effective: boolean;
}

/** One row per module an operator may set for one academy, in catalogue order. */
export function moduleRows(
  catalogue: readonly CatalogueFlagLike[],
  academyFlags: readonly AcademyFlagLike[],
): ModuleRow[] {
  const own = new Map(academyFlags.map((f) => [f.key, f.value]));
  return catalogue
    .filter((f) => f.kind === "module" && f.type === "boolean" && f.tenantOverridable)
    .map((f) => {
      const mine = own.get(f.key);
      const override = typeof mine === "boolean" ? mine : null;
      const platform = typeof f.override === "boolean" ? f.override : f.default === true;
      return {
        key: f.key,
        label: f.label,
        override,
        platform,
        effective: override ?? platform,
      };
    });
}

/** The pick a row starts from. */
export function pickOf(row: Pick<ModuleRow, "override">): ModulePick {
  return row.override === null ? "inherit" : row.override ? "on" : "off";
}

/** The value sent: true, false, or null to inherit the platform setting. */
export function valueOfPick(pick: ModulePick): boolean | null {
  return pick === "inherit" ? null : pick === "on";
}

/** Choosing what is already set changes nothing, so it is not a change. */
export function isChange(row: Pick<ModuleRow, "override">, pick: ModulePick | null): boolean {
  return pick !== null && pick !== pickOf(row);
}

/** The dialog is danger-toned when the academy ends up without the module. */
export function isDanger(row: Pick<ModuleRow, "platform">, pick: ModulePick | null): boolean {
  if (pick === null) return false;
  return pick === "off" || (pick === "inherit" && !row.platform);
}
