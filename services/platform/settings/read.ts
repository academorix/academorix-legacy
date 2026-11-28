import { createHash } from "node:crypto";

import { isWithin } from "@academorix/domain";
import { resolvePermissions } from "@academorix/iam";
import {
  parentLayers,
  resolve,
  resolveKey,
  type SettingDefinition,
  type WritableScope,
} from "@academorix/settings";

import type { AuthData } from "../../lib/auth-data";
import { can } from "../../lib/authz";
import { coded } from "../../lib/errors";
import { toIamGrants } from "../../lib/grants";
import { recordAudit } from "./audit-publish";
import { buildChain, type Chain, type Selector } from "./chain";
import { isOperator } from "./operator";
import { REGISTRY, REGISTRY_FINGERPRINT } from "./registry";
import type { EffectiveEntryWire, EffectiveSetWire } from "./wire";

/*
 * Effective Sets (spec 049, Requirements 2, 4.4, 5.2, 5.3). Pure resolution over the chain,
 * then the per-caller projection: secrets become `{ set, setAt, setBy }`, pii values are
 * returned only with the key's view or edit permission (and logged when the key says so), and
 * every entry says whether the caller may edit it here.
 */

export function selectorString(sel: Selector): string {
  return sel.scope === "node" ? `node:${sel.nodeId}` : sel.scope;
}

/** Whether `a` may write `def` at the chain's target scope (before lock / plan checks). */
export function mayWrite(a: AuthData, def: SettingDefinition, chain: Chain): boolean {
  const scope = chain.target.scope as WritableScope;
  if (!def.scopes.includes(scope)) return false;
  if (def.operatorOnly || scope === "platform") return isOperator(a);
  if (scope === "user") return chain.target.ref === a.userID;
  const perm = def.permission[scope];
  return !!perm && can(a, perm as never, chain.scopePath);
}

function mayReadPii(a: AuthData, def: SettingDefinition, chain: Chain): boolean {
  if (mayWrite(a, def, chain)) return true;
  if (chain.target.scope === "user") return true; // the caller's own value
  return !!def.viewPermission && can(a, def.viewPermission as never, chain.scopePath);
}

/**
 * The Effective Set's ETag: everything the answer depends on besides the stored values (whose
 * change sequence is `version`), none of which moves `version`:
 *   - who reads: the member, the academy, and the permissions the read resolves at the chain's
 *     scope (as `can` does), plus the operator check. `grantsVersion` alone misses an operator's
 *     step-up, a due factor enrolment (grants emptied, version unchanged), an Impersonation
 *     Session or an API key's narrowing;
 *   - the chain: the selector, the active scope, the chain's nodes (an archived node drops out
 *     of the ancestors chain.ts loads) and the plan (`planBlocked` / `editable`).
 * Without them a member would be told notModified and keep a set that no longer applies.
 */
export function etagOf(
  a: AuthData,
  sel: Selector,
  version: number,
  chain: Pick<Chain, "plan" | "nodes" | "scopePath">,
): string {
  // What `can` checks: the permissions held unconditionally at the chain's scope.
  const permissions = [...resolvePermissions(toIamGrants(a), chain.scopePath).unconditional].sort();
  const who = createHash("sha256")
    .update(
      JSON.stringify([
        a.userID,
        a.tenantID,
        a.grantsVersion,
        permissions,
        isOperator(a),
        a.apiKeyAccess ?? null,
        selectorString(sel),
        a.activeScopePath,
        chain.nodes.map((n) => n.id),
        chain.plan.plan,
      ]),
    )
    .digest("base64url")
    .slice(0, 12);
  return `"${REGISTRY_FINGERPRINT}-${version}-${who}"`;
}

/**
 * A member's read names a node only on their own line of the tree (AGENTS.md rule 10: the active scope
 * is a view filter honoured only inside the caller's grants, and re-checked here): a node inside a
 * grant, or one above it, whose values its own chain already inherits. A sibling or a cousin answers
 * `not_found`, as another academy's node does, so nothing says it exists.
 */
export function assertNodeWithinGrants(
  a: Pick<AuthData, "grantedPaths">,
  sel: Selector,
  chain: Pick<Chain, "scopePath">,
): void {
  if (sel.scope !== "node") return;
  const path = chain.scopePath;
  const onLine = !!path && a.grantedPaths.some((g) => isWithin(path, g) || isWithin(g, path));
  if (!onLine) throw coded.notFound("settings_scope_not_found", "scope not found");
}

export async function effectiveSet(
  a: AuthData,
  sel: Selector,
  opts: { withinGrants?: boolean } = {},
): Promise<EffectiveSetWire> {
  const chain = await buildChain(a, sel);
  if (opts.withinGrants) assertNodeWithinGrants(a, sel, chain);
  const set = resolve(REGISTRY, chain.layers, { planHas: chain.planHas });
  const parents = parentLayers(chain.layers, chain.target);
  const here = chain.layers.find(
    (l) => l.scope === chain.target.scope && l.ref === chain.target.ref,
  );
  const logged: string[] = [];
  const entries: EffectiveEntryWire[] = [];
  for (const def of Object.values(REGISTRY)) {
    const e = set.entries[def.key]!;
    const stored = here?.values[def.key];
    const parent = resolveKey(def, parents, { planHas: chain.planHas });
    const editable = mayWrite(a, def, chain) && !e.planBlocked && !parent.locked;
    const out: EffectiveEntryWire = {
      key: def.key,
      value: e.value,
      source: e.source,
      sourceRef: e.sourceRef,
      locked: parent.locked,
      clamped: e.clamped,
      planBlocked: e.planBlocked,
      planGate: def.planGate ?? null,
      editable,
      overridden: !!stored,
      enforced: !!stored?.enforced,
      inherited: parent.value,
      rowVersion: stored?.version ?? 0,
      secret: null,
      redacted: false,
    };
    if (def.sensitivity === "secret") {
      const s = chain.secrets[def.key];
      out.value = null;
      out.inherited = null;
      out.secret = s ?? { set: false, setAt: null, setBy: null };
      out.overridden = !!s?.set;
      out.source = s?.set ? "tenant" : "default";
    } else if (def.sensitivity === "pii") {
      if (!mayReadPii(a, def, chain)) {
        out.value = null;
        out.inherited = null;
        out.redacted = true;
      } else if (def.logReads && e.value !== null && e.source !== "default") logged.push(def.key);
    }
    entries.push(out);
  }
  if (logged.length && a.tenantID)
    await recordAudit(a, a.tenantID, {
      action: "record.viewed",
      scopePath: chain.scopePath ?? a.grantedPaths[0]?.split(".")[0] ?? "root",
      target: { type: "setting", id: logged.join(","), label: logged.join(", ") },
    });
  return {
    scope: selectorString(sel),
    version: set.version,
    etag: etagOf(a, sel, set.version, chain),
    entries,
  };
}
