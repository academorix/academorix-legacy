import type { AiPermissionId } from "../ai/ai-permissions";

/*
 * Outside assistants: connector grants v2 (ACA-2716, AI surface plan §5). The shared, pure part.
 * No Encore, no I/O: services/academorix/assistant/src/modules/ai_consent/functions/connectors* reads the layers, this file decides.
 *
 * A grant lets an outside assistant (Claude, ChatGPT, Cursor, Codex) act as one person in ONE
 * academy, for the area scopes the person allowed on the consent screen. Paying, refunds,
 * permissions, exports, mass messages and deletes are never scopes (`AI_CONNECTOR_NEVER_WORDS`).
 *
 * Effective access is the overlap of four layers, decided on the server on every use and never
 * recomputed by a client:
 *
 *   1. the academy's ceiling   the academy's AI switch, the side's switch (`ai.connectors.consent`
 *                              for families and adult athletes; `ai.connectors.staff`, the flag AND
 *                              the owner's academy switch, for staff) and the AI feature ceiling
 *   2. the role and grants     the person's server profile (guardian, coach, owner, finance …) and,
 *                              for some staff scopes, an iam permission they hold as staff
 *   3. their AI permissions    `ai.permissions` (Read only removes every write scope)
 *   4. the grant's scopes      what the person allowed on the consent screen
 *
 * Each tool still calls the owning endpoint AS the person, so its own permission and rule files
 * decide the rows; this only decides which scopes are in force at all.
 *
 * The two v1 scopes (`billing.read`, `bookings.with_confirmation`) stay valid for the grants
 * guardians already gave: they migrate unchanged and count as `family.read` / `family.book`.
 */

/** A grant lasts this long, then the person connects again. */
export const AI_CONNECTOR_GRANT_DAYS = 90;

// Spelled out (not `(typeof …)[number]`): the Encore parser reads these wire types.
/** The area scopes (v2): what a new grant may hold. */
export type AiConnectorAreaScope =
  | "family.read"
  | "family.book"
  | "schedule.read"
  | "attendance.write"
  | "people.read"
  | "finance.read"
  | "finance.remind"
  | "reports.read"
  | "drafts.write"
  | "help.read";

export const AI_CONNECTOR_AREA_SCOPES: readonly AiConnectorAreaScope[] = [
  "family.read",
  "family.book",
  "schedule.read",
  "attendance.write",
  "people.read",
  "finance.read",
  "finance.remind",
  "reports.read",
  "drafts.write",
  "help.read",
];

/** The v1 billing scopes: still valid on the guardian grants that hold them, never offered by v2. */
export type AiConnectorLegacyScope = "billing.read" | "bookings.with_confirmation";

export const AI_CONNECTOR_LEGACY_SCOPES: readonly AiConnectorLegacyScope[] = [
  "billing.read",
  "bookings.with_confirmation",
];

/** Any scope a stored grant may hold. */
export type AiConnectorScope = AiConnectorAreaScope | AiConnectorLegacyScope;

/** Every scope a grant may hold: the area scopes, then the v1 scopes. */
export const AI_CONNECTOR_SCOPES: readonly AiConnectorScope[] = [
  ...AI_CONNECTOR_AREA_SCOPES,
  ...AI_CONNECTOR_LEGACY_SCOPES,
];

/** What each v1 scope counts as. */
export const AI_CONNECTOR_LEGACY_AREA: Readonly<
  Record<AiConnectorLegacyScope, AiConnectorAreaScope>
> = {
  "billing.read": "family.read",
  "bookings.with_confirmation": "family.book",
};

/** Which catalogue a consent screen offers: v1 (guardians, pasted token) or the area scopes. */
export type AiConnectorCatalogue = "legacy" | "area";
export const AI_CONNECTOR_CATALOGUES: readonly AiConnectorCatalogue[] = ["legacy", "area"];

/** The switch a scope comes through: families and adult athletes, or staff. */
export type AiConnectorSide = "family" | "staff";
export const AI_CONNECTOR_SIDES: readonly AiConnectorSide[] = ["family", "staff"];

/** Who may hold a scope, by the person's server profile. */
export type AiConnectorAudience = "family" | "athlete" | "staff";

/** A narrower staff persona (the assistant's server profile: coach, owner / admin, finance / desk). */
export type AiConnectorStaffRole = "coach" | "owner" | "finance";

/** An iam permission a staff holder must hold as staff for the scope (the server asks iam). */
export type AiConnectorStaffPermission = "attendance.take" | "athletes.view" | "reports.view";

export const AI_CONNECTOR_STAFF_PERMISSIONS: readonly AiConnectorStaffPermission[] = [
  "attendance.take",
  "athletes.view",
  "reports.view",
];

export interface AiConnectorScopeDef {
  scope: AiConnectorAreaScope;
  /** read = answers from records; write = a draft or an act, always behind the person's own press. */
  kind: "read" | "write";
  /** Who may hold it (layer 2). */
  audiences: readonly AiConnectorAudience[];
  /** For a staff holder, the personas that may hold it; null = any staff role. */
  staffRoles: readonly AiConnectorStaffRole[] | null;
  /** For a staff holder, the iam permission they must hold as staff; null = none beyond the role. */
  staffPermission: AiConnectorStaffPermission | null;
  /** The AI permissions behind it (layer 3): at least one must be allowed. */
  aiPermissions: readonly AiPermissionId[];
}

/** Every area scope, in the consent screen's order. */
export const AI_CONNECTOR_SCOPE_DEFS: readonly AiConnectorScopeDef[] = [
  {
    scope: "family.read",
    kind: "read",
    audiences: ["family"],
    staffRoles: null,
    staffPermission: null,
    aiPermissions: ["billing.read", "athletes.read"],
  },
  {
    scope: "family.book",
    kind: "write",
    audiences: ["family"],
    staffRoles: null,
    staffPermission: null,
    aiPermissions: ["billing.book"],
  },
  {
    scope: "schedule.read",
    kind: "read",
    audiences: ["staff", "family", "athlete"],
    staffRoles: null,
    staffPermission: null,
    aiPermissions: ["schedule.read"],
  },
  {
    scope: "attendance.write",
    kind: "write",
    audiences: ["staff"],
    staffRoles: ["coach", "owner"],
    staffPermission: "attendance.take",
    aiPermissions: ["attendance.mark"],
  },
  {
    scope: "people.read",
    kind: "read",
    audiences: ["staff"],
    staffRoles: null,
    staffPermission: "athletes.view",
    aiPermissions: ["athletes.read"],
  },
  {
    scope: "finance.read",
    kind: "read",
    audiences: ["staff"],
    staffRoles: ["finance", "owner"],
    staffPermission: null,
    aiPermissions: ["finance.read"],
  },
  {
    scope: "finance.remind",
    kind: "write",
    audiences: ["staff"],
    staffRoles: ["finance", "owner"],
    staffPermission: null,
    aiPermissions: ["finance.remind"],
  },
  {
    scope: "reports.read",
    kind: "read",
    audiences: ["staff"],
    staffRoles: ["owner"],
    staffPermission: "reports.view",
    aiPermissions: ["reports.drafts"],
  },
  {
    scope: "drafts.write",
    kind: "write",
    audiences: ["staff"],
    staffRoles: null,
    staffPermission: null,
    aiPermissions: [
      "schedule.drafts",
      "athletes.drafts",
      "messages.drafts",
      "reports.drafts",
      "setup.drafts",
    ],
  },
  {
    scope: "help.read",
    kind: "read",
    audiences: ["staff", "family", "athlete"],
    staffRoles: null,
    staffPermission: null,
    aiPermissions: ["answers.ask", "app.guides"],
  },
];

/** The definition of one area scope. */
export function connectorScopeDef(scope: AiConnectorAreaScope): AiConnectorScopeDef | null {
  return AI_CONNECTOR_SCOPE_DEFS.find((d) => d.scope === scope) ?? null;
}

/**
 * The billing MCP tools (services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts) → the area scope each
 * needs.
 */
export const AI_CONNECTOR_TOOL_SCOPE: Readonly<Record<string, AiConnectorAreaScope>> = {
  child_balances: "family.read",
  explain_charges: "family.read",
  booking_quote: "family.read",
  book_session: "family.book",
  cancel_booking: "family.book",
};

/**
 * Words no connector scope may ever carry: paying, refunds, permissions, exports, mass messages,
 * deletes, and the special-category and never-tool areas (the safety lines). The OAuth server's
 * `NEVER_SCOPE_WORDS` (services/id/identity/src/modules/identity/actions/oauth/rules.ts) refuses them at its own door too.
 */
export const AI_CONNECTOR_NEVER_WORDS: readonly string[] = [
  "pay",
  "refund",
  "permission",
  "export",
  "delete",
  "mass",
  "broadcast",
  "bulk",
  // message, messages, messaging
  "messag",
  "medical",
  "safeguard",
  "pickup",
  "document",
  "signature",
  "payroll",
  "bank",
  "consent",
  "secret",
  "admin",
  "role",
  "grant",
  "safety",
  "marketing",
  "audit",
  "identity",
  "support",
];

/** Whether a scope name carries a word no scope may ever carry. */
export function connectorScopeNever(s: string): boolean {
  const low = s.toLowerCase();
  return AI_CONNECTOR_NEVER_WORDS.some((w) => low.includes(w));
}

export const isAiConnectorScope = (v: unknown): v is AiConnectorScope =>
  AI_CONNECTOR_SCOPES.some((s) => s === v);

export const isAiConnectorAreaScope = (v: unknown): v is AiConnectorAreaScope =>
  AI_CONNECTOR_AREA_SCOPES.some((s) => s === v);

const isLegacyScope = (v: unknown): v is AiConnectorLegacyScope =>
  AI_CONNECTOR_LEGACY_SCOPES.some((s) => s === v);

export const isAiConnectorCatalogue = (v: unknown): v is AiConnectorCatalogue =>
  AI_CONNECTOR_CATALOGUES.some((s) => s === v);

/** The area scope a stored scope counts as (a v1 scope maps to its area); null when unknown. */
export function areaScopeOf(s: unknown): AiConnectorAreaScope | null {
  if (isAiConnectorAreaScope(s)) return s;
  if (isLegacyScope(s)) return AI_CONNECTOR_LEGACY_AREA[s];
  return null;
}

/** The refusal for a scope that may never exist. */
export const NEVER_A_SCOPE =
  "Paying, refunds, permissions, exports, mass messages and deletes are never scopes";

/**
 * Requested scopes for one catalogue: at least one, each known in that catalogue, no repeats.
 * Anything about paying (and every other never-word) is refused before the catalogue is read.
 */
export function validateConnectorScopes(
  v: unknown,
  catalogue: AiConnectorCatalogue = "legacy",
): string | null {
  if (!Array.isArray(v) || !v.length) return "Choose what the assistant may do";
  if (v.some((s) => typeof s === "string" && /pay/i.test(s))) return "Paying is never a scope";
  if (v.some((s) => typeof s === "string" && connectorScopeNever(s))) return NEVER_A_SCOPE;
  const known: readonly string[] =
    catalogue === "area" ? AI_CONNECTOR_AREA_SCOPES : AI_CONNECTOR_LEGACY_SCOPES;
  if (!v.every((s) => typeof s === "string" && known.includes(s))) return "Unknown scope";
  if (new Set(v).size !== v.length) return "A scope is listed twice";
  return null;
}

// --- the four layers ------------------------------------------------------------------------------

/** What the server read for one person in one academy, every value from the server. */
export interface AiConnectorLayers {
  /** Layer 1: the academy's AI switch and each side's switch (staff = the flag AND the owner's switch). */
  switches: { ai: boolean; family: boolean; staff: boolean };
  /** Layer 2: the person's server profile (never a client field). */
  profile: {
    staff: boolean;
    family: boolean;
    athlete: boolean;
    coach: boolean;
    owner: boolean;
    finance: boolean;
  };
  /** A minor athlete or a role with no AI at all (medical / safeguarding only): nothing. */
  excluded: boolean;
  /** Layer 2: whether the person holds this iam permission as staff in this academy. */
  staffPermission: (p: AiConnectorStaffPermission) => boolean;
  /** Layer 3: the AI permissions the person's setting allows (already under the feature ceiling). */
  aiAllowed: ReadonlySet<AiPermissionId>;
}

/** Each area scope in force for the person, with the sides it comes through. */
export type AiConnectorScopesInEffect = ReadonlyMap<
  AiConnectorAreaScope,
  readonly AiConnectorSide[]
>;

const sideOf = (a: AiConnectorAudience): AiConnectorSide => (a === "staff" ? "staff" : "family");

/**
 * The audiences a person may reach one scope through. A tool acts as the whole person, so for a
 * staff holder a scope staff may hold (schedule.read, help.read …) answers with what they see as
 * staff: it comes only through the staff side, and the staff switch going off stops it even when
 * they are a guardian too. A scope only families hold (family.read, family.book) stays theirs.
 */
function audiencesFor(
  d: AiConnectorScopeDef,
  l: AiConnectorLayers,
): readonly AiConnectorAudience[] {
  return l.profile.staff && d.audiences.includes("staff") ? ["staff"] : d.audiences;
}

/** Layers 1 to 3: the area scopes this person may hold now, and through which side. Pure. */
export function connectorScopesInEffect(l: AiConnectorLayers): AiConnectorScopesInEffect {
  const out = new Map<AiConnectorAreaScope, AiConnectorSide[]>();
  if (!l.switches.ai || l.excluded) return out;
  for (const d of AI_CONNECTOR_SCOPE_DEFS) {
    if (!d.aiPermissions.some((p) => l.aiAllowed.has(p))) continue;
    const sides: AiConnectorSide[] = [];
    for (const aud of audiencesFor(d, l)) {
      if (!l.profile[aud]) continue;
      const side = sideOf(aud);
      if (!l.switches[side] || sides.includes(side)) continue;
      if (aud === "staff") {
        if (d.staffRoles && !d.staffRoles.some((r) => l.profile[r])) continue;
        if (d.staffPermission && !l.staffPermission(d.staffPermission)) continue;
      }
      sides.push(side);
    }
    if (sides.length) out.set(d.scope, sides);
  }
  return out;
}

/** Layer 4: a grant's stored scopes that are in force now, as area scopes, in catalogue order. */
export function grantScopesInEffect(
  stored: readonly string[],
  inEffect: AiConnectorScopesInEffect,
): AiConnectorAreaScope[] {
  const held = new Set(stored.map(areaScopeOf).filter((s) => s !== null));
  return AI_CONNECTOR_AREA_SCOPES.filter((s) => held.has(s) && inEffect.has(s));
}

/** The area scopes offered on a consent screen now, in catalogue order. */
export const offeredAreaScopes = (inEffect: AiConnectorScopesInEffect): AiConnectorAreaScope[] =>
  AI_CONNECTOR_AREA_SCOPES.filter((s) => inEffect.has(s));

/** What the server read now for one person: layers 1 to 3, and whether the staff side is open. */
export interface AiConnectorNow {
  inEffect: AiConnectorScopesInEffect;
  /** The staff side's switch: the flag `ai.connectors.staff` AND the academy owner's switch. */
  staffOn: boolean;
}

/** Layers 1 to 3 as one answer. Pure. */
export function connectorNow(l: AiConnectorLayers): AiConnectorNow {
  return { inEffect: connectorScopesInEffect(l), staffOn: l.switches.staff };
}

/**
 * Layer 4 for one stored connector grant: its scopes in force now. A staff grant works only while
 * the staff switch is on (the whole grant stops when the owner turns it off), then takes its scopes
 * through either side. A family grant takes only what comes through the family side, so it never
 * turns into staff access when the person later becomes staff.
 */
export function storedGrantInEffect(
  grant: { scopes: readonly string[]; kind: AiConnectorSide },
  now: AiConnectorNow,
): AiConnectorAreaScope[] {
  if (grant.kind === "staff" && !now.staffOn) return [];
  const onSide: AiConnectorScopesInEffect =
    grant.kind === "staff"
      ? now.inEffect
      : new Map([...now.inEffect].filter(([, sides]) => sides.includes("family")));
  return grantScopesInEffect(grant.scopes, onSide);
}

/**
 * What kind of grant the chosen scopes make: `staff` when any of them comes only through the staff
 * side (the academy's instruction: the staff switch), else `family`. Null when a chosen scope is
 * not in force for the person (it was never offered).
 */
export function connectorGrantKind(
  chosen: readonly AiConnectorAreaScope[],
  inEffect: AiConnectorScopesInEffect,
): AiConnectorSide | null {
  let staff = false;
  for (const s of chosen) {
    const sides = inEffect.get(s);
    if (!sides) return null;
    if (!sides.includes("family")) staff = true;
  }
  return staff ? "staff" : "family";
}

// --- the consent screen's text --------------------------------------------------------------------

/** An outside assistant's client id: lower-case letters, digits, dot, dash, underscore. */
export const CONNECTOR_CLIENT_ID = /^[a-z0-9][a-z0-9._-]{1,63}$/;

/** A client name for the consent screen and Connected apps: one line, at most 60 characters. */
export function cleanConnectorClientName(v: unknown, fallback: string): string {
  const s =
    typeof v === "string"
      ? v
          .replace(/[\p{C}<>]/gu, " ")
          .replace(/\s+/g, " ")
          .trim()
      : "";
  return (s || fallback).slice(0, 60);
}
