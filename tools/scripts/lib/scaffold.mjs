// Shared parts of the two scaffolds (new-service.mjs, new-endpoint.mjs; platform foundations F10, F11).
//
// Option B of 17 Nov: a scaffold writes DECLARATIONS (the split format of
// docs/plans/encore-declaration-format-2026-11.md) through the printer of tools/scripts/lib/gen-service/
// write-format.mjs and then calls the generator. It never writes api.ts, db.ts, orm.ts or any other
// generated file by hand. Nothing here reads the clock or a random value, so a scaffold is deterministic.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadTypeScript } from "./handler-facts.mjs";
import { walkFolder } from "./gen-service/read-service.mjs";
import { parseRiskTable } from "../action-catalogue.mjs";

/** The repository that holds these scripts: its oxfmt, its reference files and its TypeScript. */
export const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

export const PERMISSIONS_PATH = "packages/figentra/iam/src/academorix/permissions.ts";
export const RISK_PATH = "packages/figentra/iam/src/academorix/permission-risk.ts";
export const AUDIT_ACTIONS_PATH = "packages/figentra/audit/src/actions.ts";

/** The groups under services/ (services/README.md). A new group is an owner decision, not a flag. */
export const GROUPS = ["academy", "care", "coaching", "comms", "insights", "money", "platform"];

const byCodePoint = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

export const loadTs = () => loadTypeScript(toolsRoot);

// ---- names --------------------------------------------------------------------------------------

/** `person-registry` -> `person_registry` (a database, a table prefix, an Encore client name). */
export const snake = (s) =>
  s
    .replace(/-/g, "_")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase();
/** `person-registry` -> `PersonRegistry`. */
export const pascal = (s) =>
  s
    .split(/[-_]/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join("");
/** `createCustomAttribute` -> `Create custom attribute` (a default doc line). */
export const words = (name) => {
  const w = name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase();
  return w[0].toUpperCase() + w.slice(1);
};

/** A service name: lower kebab-case, the folder's leaf and the Encore service name. */
export const SERVICE_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** `services/academy/structure/` or `academy/structure` -> `academy/structure`. */
export const normaliseServiceId = (arg) =>
  String(arg ?? "")
    .replace(/\\/g, "/")
    .replace(/^\.?\/*(?:services\/)?/, "")
    .replace(/\/+$/, "");

// ---- files --------------------------------------------------------------------------------------

/**
 * The disk, with `overlay` (Map repoRelative path -> text) on top: the shape `generate({ io })` of
 * gen-service.mjs reads, so a scaffold is proved on the virtual folder before a byte is written.
 */
export function overlayIo(root, overlay = new Map()) {
  const read = (rel) => {
    if (overlay.has(rel)) return overlay.get(rel);
    const abs = join(root, rel);
    return existsSync(abs) ? readFileSync(abs, "utf8") : undefined;
  };
  const list = (dir) => {
    const abs = join(root, dir);
    const disk = existsSync(abs) ? walkFolder(abs) : [];
    const extra = [...overlay.keys()]
      .filter((k) => k.startsWith(`${dir}/`))
      .map((k) => k.slice(dir.length + 1));
    return [...new Set([...disk, ...extra])].sort(byCodePoint);
  };
  return { read, list };
}

/** Write `[{ path, text }]` (repository-relative) under `root`, creating folders. Returns the paths. */
export function writeAll(root, files) {
  for (const f of files) {
    const abs = join(root, f.path);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, f.text);
  }
  return files.map((f) => f.path);
}

/** A reference file of the repository: under `root` when it is there, else this repository's own. */
export function readReference(root, rel) {
  for (const base of [root, toolsRoot]) {
    const p = join(base, rel);
    if (existsSync(p)) return readFileSync(p, "utf8");
  }
  return null;
}

// ---- the reference tables --------------------------------------------------------------------------

/** Every permission key of permissions.ts (the catalogue is the only list; roles.ts is not read). */
export function permissionKeys(root = toolsRoot) {
  const text = readReference(root, PERMISSIONS_PATH);
  if (text === null) return null;
  return new Set([...text.matchAll(/^ {2}"([a-z][a-z0-9_.]*)": \{/gm)].map((m) => m[1]));
}

/** Every audit action of the audit catalogue, or null when the file is not there. */
export function auditActionKeys(root = toolsRoot) {
  const text = readReference(root, AUDIT_ACTIONS_PATH);
  if (text === null) return null;
  return new Set([...text.matchAll(/^ {2}"([a-z][a-z0-9_.]*)": a\(/gm)].map((m) => m[1]));
}

/** `{ permissionKey: "L0".."L4" }` from the F5 side table, `{}` when the file is not there. */
export function riskTable(root = toolsRoot) {
  const text = readReference(root, RISK_PATH);
  return text === null ? {} : parseRiskTable(text);
}

// ---- output -------------------------------------------------------------------------------------

/** One line per file: `  <path>` with a note when it is generated. */
export function listFiles(files, { generated = new Set() } = {}) {
  return files.map((f) => `  ${f.path}${generated.has(f.path) ? "  (generated)" : ""}`).join("\n");
}
