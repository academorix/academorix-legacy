import type { Scope, SettingDefinition } from "./define";
import { lessStrict } from "./stricter";

/*
 * The resolution engine (spec 049, Requirements 2 and 3). Pure: the same registry and layers
 * always give the same Effective Set and version.
 *
 * Layers arrive general → specific: platform, plan, tenant, node ancestors (root → leaf),
 * user. For each key:
 *   1. start at the definition's default;
 *   2. walk the layers; once an enforced value of a lockable key has been taken, every more
 *      specific layer is ignored (the nearest enforced ancestor wins);
 *   3. for a stricter-only key, a value less strict than the value chosen so far is skipped
 *      (clamped to the parent's) instead of taken;
 *   4. a plan-gated key whose gate the academy lacks resolves to its default;
 *   5. a numeric value outside the definition's current `ui.min` / `ui.max` (stored before the
 *      range was tightened) reads as the nearest bound: a write could no longer store it, so a
 *      read never answers it either. `clamped` stays about step 3 (the console's "held at the
 *      parent's value"), this is not that.
 */

export interface LayerValue {
  value: unknown;
  enforced: boolean;
  /** Monotonic change sequence of the row (the set version is the max over the chain). */
  seq?: number;
  /** Per-row version (+1 per write) — the optimistic-concurrency token of a write. */
  version?: number;
}

export interface Layer {
  scope: Scope;
  /** `null` for platform / plan / tenant, the node id, or the user id. */
  ref: string | null;
  values: Readonly<Record<string, LayerValue>>;
  /** Highest change sequence in this layer, tombstones included (resets bump it too). */
  seq?: number;
}

export interface ScopeRef {
  scope: Scope;
  ref: string | null;
}

export interface EffectiveEntry {
  key: string;
  value: unknown;
  /** Where the value came from; `default` when no layer holds one. */
  source: Scope | "default";
  sourceRef: string | null;
  /** The enforced layer that locks every lower scope, when there is one. */
  locked: ScopeRef | null;
  /** A lower value was less strict than its parent and was replaced by the parent's. */
  clamped: boolean;
  /** The academy's plan lacks the key's gate: the default applies, writes are refused. */
  planBlocked: boolean;
}

export interface EffectiveSet {
  entries: Record<string, EffectiveEntry>;
  version: number;
}

export interface ResolveOptions {
  /** Whether the academy's plan satisfies `planGate` (absent = every gate passes). */
  planHas?: (gate: string) => boolean;
}

export function resolveKey(
  def: SettingDefinition,
  layers: readonly Layer[],
  opts: ResolveOptions = {},
): EffectiveEntry {
  const entry: EffectiveEntry = {
    key: def.key,
    value: def.default,
    source: "default",
    sourceRef: null,
    locked: null,
    clamped: false,
    planBlocked: false,
  };
  if (def.planGate && opts.planHas && !opts.planHas(def.planGate)) {
    entry.planBlocked = true;
    return entry;
  }
  for (const layer of layers) {
    const v = layer.values[def.key];
    if (!v) continue;
    if (entry.locked) break;
    if (
      def.stricterOnly &&
      lessStrict(
        def.stricterOnly.kind,
        v.value,
        entry.value,
        def.ui?.options?.map((o) => o.id),
      )
    ) {
      entry.clamped = true;
      continue;
    }
    entry.value = v.value;
    entry.source = layer.scope;
    entry.sourceRef = layer.ref;
    entry.clamped = false;
    if (v.enforced && def.lockable) entry.locked = { scope: layer.scope, ref: layer.ref };
  }
  entry.value = inRange(def, entry.value);
  return entry;
}

const NUMERIC_TYPES: ReadonlySet<string> = new Set(["integer", "number", "duration"]);

/** Step 5: a stored number outside the definition's range, moved to the nearest bound. */
function inRange(def: SettingDefinition, value: unknown): unknown {
  if (!NUMERIC_TYPES.has(def.type) || typeof value !== "number" || !Number.isFinite(value))
    return value;
  if (def.ui?.min !== undefined && value < def.ui.min) return def.ui.min;
  if (def.ui?.max !== undefined && value > def.ui.max) return def.ui.max;
  return value;
}

/** The Effective Set for a chain of layers. */
export function resolve(
  defs: Readonly<Record<string, SettingDefinition>>,
  layers: readonly Layer[],
  opts: ResolveOptions = {},
): EffectiveSet {
  const entries: Record<string, EffectiveEntry> = {};
  for (const def of Object.values(defs)) entries[def.key] = resolveKey(def, layers, opts);
  let version = 0;
  for (const l of layers) {
    version = Math.max(version, l.seq ?? 0);
    for (const v of Object.values(l.values)) version = Math.max(version, v.seq ?? 0);
  }
  return { entries, version };
}

/** Layers strictly above `target` in a chain (the parent chain a write is checked against). */
export function parentLayers(layers: readonly Layer[], target: ScopeRef): Layer[] {
  const i = layers.findIndex((l) => l.scope === target.scope && l.ref === target.ref);
  return i < 0 ? [...layers] : layers.slice(0, i);
}
