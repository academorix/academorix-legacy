import { createHash } from "node:crypto";

import {
  parentLayers,
  resolve,
  resolveKey,
  type SettingDefinition,
  type WritableScope,
} from "@academorix/settings";

import type { AuthData } from "../../lib/auth-data";
import { can } from "../../lib/authz";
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
 * change sequence is `version`). The active scope builds the `user` chain (chain.ts) and the plan
 * decides `planBlocked` / `editable`, and neither moves `version`: without them a member who
 * switched branch (or whose plan changed) would be told notModified and keep the old set.
 */
export function etagOf(a: AuthData, sel: Selector, version: number, plan: string | null): string {
  const who = createHash("sha256")
    .update(
      [
        a.userID,
        a.tenantID ?? "-",
        a.grantsVersion,
        selectorString(sel),
        a.activeScopePath ?? "-",
        plan ?? "-",
      ].join(":"),
    )
    .digest("base64url")
    .slice(0, 12);
  return `"${REGISTRY_FINGERPRINT}-${version}-${who}"`;
}

export async function effectiveSet(a: AuthData, sel: Selector): Promise<EffectiveSetWire> {
  const chain = await buildChain(a, sel);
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
    etag: etagOf(a, sel, set.version, chain.plan.plan),
    entries,
  };
}
