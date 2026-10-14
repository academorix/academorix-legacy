import {
  DefinitionError,
  validateDefinition,
  type DefinitionsFile,
  type SettingDefinition,
} from "./define";

/*
 * The Registry: the union of every module's Definitions File. Built at Settings Service start
 * and by the codegen; a duplicate key or an invalid definition throws, naming the key, so the
 * service refuses to start and the build fails (Requirement 1.2).
 */

export type Registry = Readonly<Record<string, SettingDefinition>>;

export function buildRegistry(files: readonly DefinitionsFile[]): Registry {
  const out: Record<string, SettingDefinition> = {};
  for (const file of files)
    for (const def of Object.values(file)) {
      if (out[def.key])
        throw new DefinitionError(
          def.key,
          `declared twice (modules ${out[def.key]!.module} and ${def.module})`,
        );
      validateDefinition(def);
      out[def.key] = def;
    }
  return Object.freeze(
    Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
  );
}

/** A stable fingerprint of the registry (defaults and rules) — part of the Effective Set ETag. */
export function registryFingerprint(reg: Registry): string {
  const text = JSON.stringify(
    Object.values(reg).map((d) => [
      d.key,
      d.type,
      d.default,
      d.scopes,
      d.lockable ?? false,
      d.stricterOnly?.kind ?? null,
      d.planGate ?? null,
      d.sensitivity,
    ]),
  );
  // FNV-1a 32-bit: fast, dependency-free, enough to tell two registries apart.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
