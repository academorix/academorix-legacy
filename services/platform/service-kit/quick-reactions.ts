import {
  normaliseQuickReactions,
  quickReactionsError,
  quickReactionsView,
  type QuickReactionSurface,
} from "@academorix/domain";

import { coded } from "./errors";

/*
 * Academy quick reactions (L3, ACA-1839), the part community and messaging share: the flag rule,
 * the wire view, the checked change and the Settings row. Each service keeps its own endpoints
 * (`GET|PUT /community/quick-reactions`, `GET|PUT /messages/quick-reactions`), which check its module
 * gate, `settings.tenant.edit` at the academy, idempotency and the audit. The caller passes its own
 * config read and makes the Settings write itself: Encore attributes a `~encore/clients` call to
 * the service whose code makes it, so a lib module can't hold one.
 *
 * Off by default: `comms.quickReactions` (off everywhere, tenant-overridable, in no all-on list).
 * Only a flag-store answer opens it; a store that can't be read keeps it closed. While it is off
 * the endpoints refuse (`comms_quick_reactions_off`) and every reaction bar keeps what it showed
 * before.
 */

export const QUICK_REACTIONS_FLAG = "comms.quickReactions";

export const QUICK_REACTIONS_OFF = "Quick reactions aren't switched on for this academy";

/** The caller's read of `comms.quickReactions` (`config.capabilityFlag`). */
export type QuickReactionsFlagRead = () => Promise<{ on: boolean; source: "store" | "defaults" }>;

/** Whether the academy's own quick reactions are on for the caller (fail closed). */
export async function quickReactionsOn(read: QuickReactionsFlagRead): Promise<boolean> {
  try {
    const f = await read();
    return f.on && f.source === "store";
  } catch {
    return false;
  }
}

export async function requireQuickReactionsOn(read: QuickReactionsFlagRead): Promise<void> {
  if (!(await quickReactionsOn(read)))
    throw coded.failedPrecondition("comms_quick_reactions_off", QUICK_REACTIONS_OFF);
}

/** The academy root of the caller's grants: an academy-wide setting is changed only there. */
export const academyRootOf = (a: { grantedPaths: readonly string[] }): string =>
  a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** The wire shape of both GET and PUT (explicit unions: the Encore parser reads wire types). */
export interface QuickReactionsWire {
  surface: "community" | "messaging";
  /** The three in effect, in the order they show. */
  reactions: string[];
  /** Every reaction the academy may pick, in picker order. */
  choices: string[];
  /** How many to pick (3). */
  count: number;
  /** The academy shows the surface's default three. */
  isDefault: boolean;
  /** The caller may change the set (`settings.tenant.edit` at the academy). */
  canManage: boolean;
}

/** The wire view for a caller (pure). */
export function quickReactionsWire(
  surface: QuickReactionSurface,
  stored: unknown,
  canManage: boolean,
): QuickReactionsWire {
  const v = quickReactionsView(surface, stored, canManage);
  return {
    surface: v.surface,
    reactions: [...v.reactions],
    choices: [...v.choices],
    count: v.count,
    isDefault: v.isDefault,
    canManage: v.canManage,
  };
}

/** The checked set from a request: exactly three different known reactions, or a refusal (pure). */
export function checkedQuickReactions(raw: unknown): string[] {
  const v = normaliseQuickReactions(raw);
  const why = quickReactionsError(v);
  if (why !== null || !Array.isArray(v))
    throw coded.invalidArgument("comms_quick_reactions_invalid", why ?? "Choose three reactions");
  return v.filter((x): x is string => typeof x === "string");
}

/**
 * The Settings row that stores the academy's set as the saving member (`importLegacyOverrides`:
 * the Settings Service checks the key's own validation again and publishes `settings-changed`,
 * which drops every cached copy) (pure).
 */
export function quickReactionsRow(
  key: "community.quickReactions" | "messaging.quickReactions",
  tenantId: string,
  reactions: readonly string[],
): { layer: "tenant"; tenantId: string; key: string; value: string[] } {
  return { layer: "tenant", tenantId, key, value: [...reactions] };
}
