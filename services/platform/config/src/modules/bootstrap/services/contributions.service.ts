import {
  noVisibleContributions,
  type ContributionRegistryEntry,
  type ContributionsUnavailableReason,
  type MemberContributions,
} from "@academorix/api";

/*
 * The visible contribution ids of `GET /me/config` (ADR 0084 section 5, ACA-2961 wave 0).
 *
 * Computed on the server, for every request (the answer is `private, no-store`), from the generated
 * registry (`../generated/contributions.registry.ts`, written by `academorix gen contributions`)
 * and the caller: their permissions at the active scope (only a node inside their grants: the
 * server's `scopeWithinGrants`, the same rule as the clients' `resolveActiveScope`), the academy's
 * enabled modules (plan, business type, module flags), the feature flags, and each HIGH wave's
 * switch `contributions.<product>` (off = the module's declaration is not served, its hand entry
 * still is). A shell renders what is both in its own generated registry and in this answer, and
 * fails closed on anything else.
 *
 * Hiding is presentation: the contributed action or query still checks its own permission, tenant
 * and scope on every call. Locale namespaces are never in this answer (words are public text).
 */

/** The flag that turns the answer on (catalogue: `config.visibleContributions`). */
export const VISIBLE_CONTRIBUTIONS_FLAG = "config.visibleContributions";

/** The per-wave switch of a product's moved items (catalogue: `contributions.<product>`). */
export const waveFlagOf = (product: string): string => `contributions.${product}`;

export interface VisibleContributionsInput {
  registry: readonly ContributionRegistryEntry[];
  /** The registry's content hash, echoed so a shell can see it was built from another registry. */
  registryHash: string;
  /** The caller's effective flags (catalogue defaults, global, academy and member layers). */
  flags: Readonly<Record<string, unknown>>;
  /** The modules the academy has (plan ∩ business type ∩ module flags), from the Member Config. */
  enabledModules: readonly string[];
  /** False when the session has not entered an academy. */
  hasAcademy: boolean;
  /** The active scope path, already cut to the caller's grants (null = the whole academy). */
  scope: string | null;
  /** Whether the caller holds `permission` at `scope`: the server's own check (`can`). */
  holds(permission: string, scope: string | null): boolean;
}

const unavailable = (reason: ContributionsUnavailableReason, scope: string | null) =>
  ({
    status: "unavailable",
    reason,
    registry: null,
    scope,
    visible: noVisibleContributions(),
  }) satisfies MemberContributions;

/**
 * The answer for one caller. Pure: every input is passed in, so the tests drive each gate alone.
 * An entry is visible only when every gate it names passes; an unknown permission never passes.
 */
export function visibleContributions(input: VisibleContributionsInput): MemberContributions {
  if (input.flags[VISIBLE_CONTRIBUTIONS_FLAG] !== true) return unavailable("flag_off", null);
  if (!input.hasAcademy) return unavailable("no_academy", null);
  const modules = new Set(input.enabledModules);
  const visible = noVisibleContributions();
  for (const entry of input.registry) {
    const wave = waveFlagOf(entry.product);
    // A HIGH wave's moved items are served from the module only while its switch is on.
    if (Object.hasOwn(input.flags, wave) && input.flags[wave] !== true) continue;
    if (entry.module !== null && !modules.has(entry.module)) continue;
    if (entry.flag !== null && input.flags[entry.flag] !== true) continue;
    if (entry.permission !== null && !input.holds(entry.permission, input.scope)) continue;
    visible[entry.kind].push(entry.key);
  }
  for (const ids of Object.values(visible)) ids.sort();
  return { status: "ok", registry: input.registryHash, scope: input.scope, visible };
}

/** The answer when the registry could not be read: fail closed, never "everything". */
export function contributionsRegistryError(): MemberContributions {
  return unavailable("registry_error", null);
}
