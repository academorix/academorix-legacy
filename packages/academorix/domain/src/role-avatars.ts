/**
 * Default role avatars (ACA-503): a person without a photo gets a branded character for their
 * role. This file is the role table (which character a role or persona wears, and the colours
 * of the initials tile when there is no id to pick a tint from); `default-avatars.ts` adds the
 * face, the athlete's kit, the per-person tint and the optional initials.
 *
 * The colours are brand marks and stay the same in light and dark; the apps add a hairline
 * `border` token so chalk still reads on a light surface. Pictogram names are keys of
 * `PICTOGRAMS` / `UI_PICTOGRAMS` in `@academorix/brand/pictograms`; the apps resolve them.
 */
import type { Persona, Role } from "./people";

/**
 * The characters: owner (crest pin), admin (front desk and office staff: lanyard), medical
 * (cross), coach (whistle), guardian (plain collar), athlete (the sport's kit).
 */
export type AvatarRole = "owner" | "admin" | "medical" | "coach" | "guardian" | "athlete";

export const AVATAR_ROLES: readonly AvatarRole[] = [
  "coach",
  "athlete",
  "guardian",
  "admin",
  "medical",
  "owner",
];

export interface RoleAvatarStyle {
  /** Squircle fill. */
  background: string;
  /** Pictogram stroke. */
  stroke: string;
  /** The leaning slash: volt, except where volt would vanish on the fill. */
  slash: string;
  pictogram: "ui-home" | "coach" | "guardian" | "athlete";
}

const VOLT = "#B5FF56";
const VOLT_700 = "#3A7411";
const VOLT_900 = "#1B3F0B";
const NIGHT = "#090B08";
const CHALK = "#F5F5F4";

export const ROLE_AVATARS: Record<AvatarRole, RoleAvatarStyle> = {
  owner: { background: VOLT, stroke: NIGHT, slash: NIGHT, pictogram: "ui-home" },
  admin: { background: VOLT, stroke: NIGHT, slash: NIGHT, pictogram: "ui-home" },
  medical: { background: CHALK, stroke: VOLT_900, slash: VOLT_700, pictogram: "coach" },
  coach: { background: CHALK, stroke: VOLT_900, slash: VOLT_700, pictogram: "coach" },
  guardian: { background: VOLT_900, stroke: VOLT, slash: VOLT, pictogram: "guardian" },
  athlete: { background: VOLT_700, stroke: CHALK, slash: VOLT, pictogram: "athlete" },
};

/**
 * Which character an access role (domain or iam key) or persona wears. Owner → owner; admin,
 * branch manager, front desk, finance, viewer and the staff persona → admin; medical → medical;
 * any other staff role → coach.
 */
export function avatarRoleFor(role: Role | Persona | (string & {})): AvatarRole {
  switch (role) {
    case "owner":
      return "owner";
    case "admin":
    case "branch_manager":
    case "front_desk":
    case "finance":
    case "viewer":
    case "staff":
      return "admin";
    case "medical":
      return "medical";
    case "parent_guardian":
    case "guardian":
    case "family":
      return "guardian";
    case "athlete":
      return "athlete";
    default:
      // Head coach, coach, DSL and anything unknown.
      return "coach";
  }
}

const RANK: readonly AvatarRole[] = ["owner", "admin", "medical", "coach", "guardian", "athlete"];

/** A person with several grants wears the avatar of the broadest one; none reads as staff. */
export function avatarRoleForAny(
  roles: readonly (Role | Persona | (string & {}) | null | undefined)[],
): AvatarRole {
  const mine = new Set(roles.flatMap((r) => (r ? [avatarRoleFor(r)] : [])));
  return RANK.find((r) => mine.has(r)) ?? "coach";
}

/** Geometry on a 132 canvas: squircle rx 36, the 24-grid pictogram ×3 centred. */
export const ROLE_AVATAR_BOX = 132;
export const ROLE_AVATAR_RADIUS = 36;
export const ROLE_AVATAR_GLYPH = { x: 30, y: 30, scale: 3 } as const;

/**
 * The slash polygon (brand 21 × 40 proportions, 8 across 40) at the bottom end corner.
 * `mirror` flips it across the box for RTL, per the brand's mirrored-slash rule.
 */
export function roleAvatarSlash(mirror: boolean): string {
  const pts: [number, number][] = [
    [100, 122],
    [110, 122],
    [116, 92],
    [106, 92],
  ];
  return pts.map(([x, y]) => `${mirror ? ROLE_AVATAR_BOX - x : x},${y}`).join(" ");
}
