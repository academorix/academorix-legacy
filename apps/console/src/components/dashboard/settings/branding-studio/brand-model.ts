import type { CustomDomainView, WalletPass } from "@academorix/api";
import type { TenantThemeInput } from "@academorix/theming";

/*
 * The pure half of the brand kit, the white-label state, the domain states and the pass look
 * (R1-48). Everything is read from what the server already holds: the academy's theme input, the
 * custom domains it lists and the passes it lists. Nothing here invents a price, a plan or an
 * entitlement: the server returns none for white label, so the page says what is included and
 * what stays, and sends buying to Apps. No React, so a node test imports it.
 */

export type KitPartId =
  | "logoLight"
  | "logoDark"
  | "favicon"
  | "primary"
  | "accent"
  | "font"
  | "radius"
  | "mode";

export const KIT_PARTS: readonly KitPartId[] = [
  "logoLight",
  "logoDark",
  "favicon",
  "primary",
  "accent",
  "font",
  "radius",
  "mode",
];

export interface KitRow {
  id: KitPartId;
  /** What is stored (a colour, a font id, a step), or null when the academy set nothing. */
  value: string | null;
  /** True when the part is a picture (shown as "Added", never as a reference). */
  isImage: boolean;
}

/** The kit as the theme input holds it: one row per part, null when nothing is set. */
export function kitRows(theme: TenantThemeInput): KitRow[] {
  const image = (id: KitPartId, ref: string | null): KitRow => ({ id, value: ref, isImage: true });
  const text = (id: KitPartId, v: string | null): KitRow => ({ id, value: v, isImage: false });
  return [
    image("logoLight", theme.logo.light),
    image("logoDark", theme.logo.dark),
    image("favicon", theme.favicon),
    text("primary", theme.primary),
    text("accent", theme.accent),
    text("font", theme.fontId),
    // The step and the mode are always chosen; the default is a choice, not a gap.
    text("radius", theme.radius),
    text("mode", theme.defaultMode),
  ];
}

/** Parts the academy set itself, of the six it can leave empty (radius and mode always hold one). */
export function kitProgress(rows: readonly KitRow[]): { set: number; of: number } {
  const open = rows.filter((r) => r.id !== "radius" && r.id !== "mode");
  return { set: open.filter((r) => r.value !== null && r.value !== "").length, of: open.length };
}

export type KitUseId = "emails" | "drafts" | "certificates" | "passes" | "familyApp" | "console";

/** Where each surface reads the kit, by part. Read only: the surfaces take it from the theme. */
export const KIT_USES: readonly { id: KitUseId; reads: readonly KitPartId[] }[] = [
  {
    id: "console",
    reads: ["logoLight", "logoDark", "favicon", "primary", "accent", "font", "radius", "mode"],
  },
  {
    id: "familyApp",
    reads: ["logoLight", "logoDark", "primary", "accent", "font", "radius", "mode"],
  },
  { id: "emails", reads: ["logoLight", "primary", "font"] },
  { id: "drafts", reads: ["logoLight", "primary", "font"] },
  { id: "certificates", reads: ["logoLight", "primary", "font"] },
  { id: "passes", reads: ["logoLight", "logoDark", "primary"] },
];

/** How many of a surface's parts the academy has set (so a surface with a gap says so). */
export function coverageOf(use: KitUseId, rows: readonly KitRow[]): { set: number; of: number } {
  const reads = KIT_USES.find((u) => u.id === use)?.reads ?? [];
  const byId = new Map(rows.map((r) => [r.id, r] as const));
  return {
    of: reads.length,
    set: reads.filter((p) => {
      const r = byId.get(p);
      return r && r.value !== null && r.value !== "";
    }).length,
  };
}

// ---------------------------------------------------------------------------------------------
// Domain states, as the server returns them.

export type StageChip = "pending" | "processing" | "active" | "failed";

export interface DomainRow {
  id: string;
  hostname: string;
  purpose: CustomDomainView["purpose"];
  stage: CustomDomainView["stage"];
  chip: StageChip;
  /** What the last check found, when something is wrong; null otherwise. */
  problem: CustomDomainView["lastProblem"] | "certificate" | null;
}

export function domainRows(domains: readonly CustomDomainView[]): DomainRow[] {
  return domains.map((d) => {
    const stuck = d.certificateProblem !== null && d.stage !== "live";
    return {
      id: d.id,
      hostname: d.hostname,
      purpose: d.purpose,
      stage: d.stage,
      chip: stuck
        ? "failed"
        : d.stage === "live"
          ? "active"
          : d.stage === "added"
            ? "pending"
            : "processing",
      problem: stuck ? "certificate" : d.stage === "added" ? d.lastProblem : null,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// White label: what an academy gets, read from what exists.

export type WhiteLabelPartId = "brand" | "address" | "poweredBy";

export interface WhiteLabelRow {
  id: WhiteLabelPartId;
  /** `included` = on every plan; `addon` = an add-on in Apps; `stays` = never hidden. */
  kind: "included" | "addon" | "stays";
  /** True when the academy has it set up now (brand set, an address that is live). */
  inUse: boolean;
}

export function whiteLabelRows(
  theme: TenantThemeInput,
  domains: readonly CustomDomainView[] | null,
): WhiteLabelRow[] {
  const hasBrand = Boolean(theme.logo.light || theme.logo.dark || theme.primary);
  return [
    { id: "brand", kind: "included", inUse: hasBrand },
    {
      id: "address",
      kind: "addon",
      inUse: domains !== null && domains.some((d) => d.stage === "live"),
    },
    { id: "poweredBy", kind: "stays", inUse: true },
  ];
}

// ---------------------------------------------------------------------------------------------
// Passes.

export interface PassSummary {
  active: number;
  revoked: number;
  /** The newest active pass of a subject, when asked for one. */
  current: WalletPass | null;
}

/** Counts over the passes the server listed; `subjectId` narrows to one athlete. */
export function passSummary(passes: readonly WalletPass[], subjectId?: string): PassSummary {
  const mine = subjectId ? passes.filter((p) => p.subjectId === subjectId) : passes;
  const active = mine
    .filter((p) => p.status === "active")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    active: active.length,
    revoked: mine.length - active.length,
    current: active[0] ?? null,
  };
}

/** Initials for the pass holder line (two letters), never an invented name. */
export function holderInitials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase() ?? "")
    .join("");
}
