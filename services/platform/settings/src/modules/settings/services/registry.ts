import {
  buildRegistry,
  registryFingerprint,
  type DefinitionsFile,
  type Registry,
  type SettingDefinition,
} from "@academorix/settings";
import { appMeta } from "encore.dev";

import { DEFINITION_FILES } from "../functions/definitions";
import { coded } from "../../../../../../lib/errors";

/*
 * The Registry, built once when the service starts. A duplicate key or an invalid definition
 * throws here, naming the key — the service refuses to start (spec 049, Requirement 1.2).
 */
export const REGISTRY: Registry = { ...buildRegistry(DEFINITION_FILES) };

/** Changes when a deploy changes any default or rule — part of every Effective Set ETag. */
export const REGISTRY_FINGERPRINT = registryFingerprint(REGISTRY);

/** Whether any key is plan-gated (the plan layer is only fetched when one is). */
export const hasPlanGates = () => Object.values(REGISTRY).some((d) => !!d.planGate);

/**
 * Tests only: add definitions that exercise secret, pii, plan-gated and node keys the product
 * does not declare yet. Validated like any other; refused outside `encore test`.
 */
export function addTestDefinitions(files: readonly DefinitionsFile[]): void {
  if (appMeta().environment.type !== "test") throw new Error("test definitions in tests only");
  const extra = buildRegistry([...files]);
  for (const def of Object.values(extra)) {
    if (REGISTRY[def.key]) continue;
    (REGISTRY as Record<string, SettingDefinition>)[def.key] = def;
  }
}

/** The definition for `key`, or `invalid_argument` naming it. */
export function definitionOf(key: string): SettingDefinition {
  const def = REGISTRY[key];
  if (!def) throw coded.invalidArgument("settings_unknown_setting", `unknown setting ${key}`);
  return def;
}
