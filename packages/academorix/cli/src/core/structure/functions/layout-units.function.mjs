// Academorix file contract:
// Purpose: the units of a repository (apps, workers, packages, services, the shared services unit), where each sits (product placement) and what each may hold at its root and in its src/ (layout), judged from a list of tracked paths.
// Boundary: pure functions over repository paths and a text reader; reads and writes nothing itself. The strict layout check calls them; `findUnits` is the one place that decides what a unit is.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/repo-layout.md (sections 2 to 6), ACA-2841 (Window B: products pass, owner rule b)
import {
  DOC_FILES,
  FOREIGN_UNIT_MARKERS,
  FRAMEWORK_ROOT_DIRS,
  FRAMEWORK_ROOT_DIRS_BY_UNIT,
  PINNED_TOOL_INSTALL,
  SHARED_PACKAGE_SCOPES,
  SRC_DIRS_BY_UNIT,
  TOOL_CONFIG_FILES,
  TOOL_CONFIG_PATTERNS,
  TOP_LEVEL_UNITS,
  UNIT_LAYOUT,
} from "#config/structure/layout-rules.config.mjs";
import { PRODUCTS } from "./product-map.function.mjs";

const PRODUCT_MAP_PATH = ".generated/product-map.json";
/** The folders of the services/ shared unit that are no service (its scripts and tests). */
const SHARED_SERVICES_DIRS = new Set(["scripts", "__tests__"]);

/**
 * The units in a list of tracked paths: `[{ path, kind: app|worker|package|service|services, python? }]`.
 * An app or worker sits at `apps/<name>` (not placed yet) or `apps/<product>/<name>` (placed); a package at `packages/<scope>/<name>`
 * (nested packages deeper); a service at `services/<product>/<name>` with an `encore.service.ts`. A package.json deeper inside an app
 * (apps/academorix/console/src-tauri/e2e, packages/shared/integrations/shopify/academorix-app) is part of that app, not a unit of its own, and so is a package.json
 * below a package's src/ (a pinned tool install, PINNED_TOOL_INSTALL: the CLI's box eas-cli). A worker with no package.json
 * (the Python video worker) is a unit when it has a `runway.yaml` or `pyproject.toml`; it is marked `python: true` and no TypeScript rule reads it.
 */
export function findUnits(files) {
  const set = new Set(files);
  const byPath = new Map();
  const add = (path, kind, extra = {}) => {
    if (!byPath.has(path)) byPath.set(path, { path, kind, ...extra });
  };
  for (const f of files) {
    const parts = f.split("/");
    const name = parts.at(-1);
    const dir = parts.slice(0, -1).join("/");
    const layer = parts[0];
    if (name === "package.json") {
      if (layer === "apps" || layer === "workers") {
        const kind = layer === "apps" ? "app" : "worker";
        if (parts.length === 3) add(dir, kind);
        else if (parts.length === 4 && !set.has(`${layer}/${parts[1]}/package.json`))
          add(dir, kind);
      } else if (
        layer === "packages" &&
        parts.length >= 3 &&
        !PINNED_TOOL_INSTALL.test(parts.slice(3).join("/"))
      )
        add(dir, "package");
      else if (f === "services/package.json") add("services", "services");
    } else if (name === "encore.service.ts" && layer === "services") {
      // services/<product>/<name>, or services/<name> (not placed yet); lib and scripts are the shared unit's folders, not services
      if (parts.length === 4 || (parts.length === 3 && !SHARED_SERVICES_DIRS.has(parts[1])))
        add(dir, "service");
    } else if (layer === "workers" && (name === "runway.yaml" || name === "pyproject.toml")) {
      if (parts.length === 3 && !set.has(`workers/${parts[1]}/package.json`))
        add(dir, "worker", { python: set.has(`${dir}/pyproject.toml`) });
      else if (parts.length === 4 && !set.has(`workers/${parts[1]}/package.json`))
        add(dir, "worker", { python: set.has(`${dir}/pyproject.toml`) });
    }
  }
  // a worker found by its package.json may still be a foreign (Python) unit
  for (const u of byPath.values())
    if (
      u.kind === "worker" &&
      !u.python &&
      FOREIGN_UNIT_MARKERS.some((m) => set.has(`${u.path}/${m}`))
    )
      u.python = true;
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** The product keys the placement rule accepts, from `.generated/product-map.json` (`products`), else the built-in list. */
export function productKeys(read) {
  try {
    const text = read ? read(PRODUCT_MAP_PATH) : undefined;
    if (text) {
      const keys = JSON.parse(text).products;
      if (Array.isArray(keys) && keys.length > 0) return keys.map(String);
    }
  } catch {
    // an unreadable map falls back to the built-in list
  }
  return [...PRODUCTS];
}

/** `{ unit id -> product }` of the product map (units with a decided product only). */
export function productOfUnits(read) {
  const out = new Map();
  try {
    const text = read ? read(PRODUCT_MAP_PATH) : undefined;
    if (text)
      for (const u of JSON.parse(text).units ?? []) if (u.id && u.product) out.set(u.id, u.product);
  } catch {
    // no suggestion without a readable map
  }
  return out;
}

/** Whether a path is under a directory (or is it). */
const under = (p, d) => p === d || p.startsWith(`${d}/`);

/**
 * product-placement: every unit sits at `<layer>/<product>/<unit>` with a known product key. Packages may also sit in a shared scope
 * (`packages/figentra/*`, `packages/integrations/*`); `apps/academorix/journeys` stays top-level. One finding per unit.
 */
export function placementFindings({ units, keys, productOf = new Map() }) {
  const out = [];
  const known = new Set(keys);
  const shared = new Set(SHARED_PACKAGE_SCOPES);
  const all = units.map((u) => u.path);
  const add = (u, message) => out.push({ rule: "product-placement", path: u.path, message });
  for (const u of units) {
    if (u.kind === "services" || TOP_LEVEL_UNITS.has(u.path)) continue;
    const parts = u.path.split("/");
    if (
      u.kind === "package" &&
      parts.length > 3 &&
      all.some((p) => p !== u.path && under(u.path, p))
    )
      continue; // a package nested in another package is part of its home
    const want = suggestion(u, productOf);
    if (parts.length !== 3) {
      add(u, `${u.kind} is not at ${parts[0]}/<product>/<unit>${want}`);
      continue;
    }
    const scope = parts[1];
    const ok = known.has(scope) || (u.kind === "package" && shared.has(scope));
    if (!ok)
      add(
        u,
        `\`${scope}\` is not a product key of .generated/product-map.json${u.kind === "package" ? ` or a shared scope (${[...shared].join(", ")})` : ""}${want}`,
      );
  }
  return out;
}

function suggestion(u, productOf) {
  const product = productOf.get(u.path);
  if (!product) return "";
  const name = u.path.split("/").at(-1);
  return `; the product map says ${product}: ${u.path.split("/")[0]}/${product}/${name}`;
}

const allowedRootFile = (kind, name) => {
  if (DOC_FILES.has(name) || TOOL_CONFIG_FILES.has(name)) return true;
  if (TOOL_CONFIG_PATTERNS.some((re) => re.test(name))) return true;
  return (UNIT_LAYOUT[kind]?.rootFiles ?? []).includes(name);
};

/**
 * layout: what a unit holds at its root and directly in its src/.
 * An app keeps only tool config files, package docs, public/, __tests__/ and scripts/ at its root (owner rule b: everything else is under src/),
 * a service keeps encore.service.ts, docs and assets/, and every unit's src/ holds only the folders of its kind (UNIT_LAYOUT) plus the
 * folders SRC_DIRS_BY_UNIT gives that one unit (the docs app's src/internal).
 * One finding per offending entry (a folder counts once, with its file count). Python units are not read.
 */
export function layoutFindings({ files, units, keys }) {
  const out = [];
  const known = new Set(keys);
  const readable = units.filter((u) => !u.python);
  const unitPaths = new Set(units.map((u) => u.path));
  const owner = (f) => {
    let dir = f;
    for (;;) {
      const cut = dir.lastIndexOf("/");
      if (cut < 0) return null;
      dir = dir.slice(0, cut);
      if (unitPaths.has(dir)) return dir;
    }
  };
  const byUnit = new Map(readable.map((u) => [u.path, { u, root: new Map(), src: new Map() }]));
  for (const f of files) {
    const o = owner(f);
    const slot = o ? byUnit.get(o) : undefined;
    if (!slot) continue;
    const rel = f.slice(o.length + 1);
    const segs = rel.split("/");
    bump(slot.root, segs[0], segs.length > 1);
    if (segs[0] === "src" && segs.length > 1) bump(slot.src, segs[1], segs.length > 2);
  }
  const addAt = (dir, entry, message) =>
    out.push({ rule: "layout", path: `${dir}/${entry}`, message });
  for (const { u, root, src } of byUnit.values()) {
    const spec = UNIT_LAYOUT[u.kind];
    const name = u.path.split("/").at(-1);
    const byTool = { ...FRAMEWORK_ROOT_DIRS, ...FRAMEWORK_ROOT_DIRS_BY_UNIT[name] };
    const dirsOk = new Set(spec.rootDirs);
    if (u.kind === "app" || u.kind === "worker" || u.kind === "package")
      for (const d of Object.keys(byTool)) dirsOk.add(d);
    for (const [entry, info] of root) {
      if (info.dir) {
        if (dirsOk.has(entry)) continue;
        if (
          u.kind === "services" &&
          (known.has(entry) || hasUnitUnder(unitPaths, `${u.path}/${entry}`))
        )
          continue; // product folders and service folders: the placement rule judges the services
        addAt(u.path, entry, rootDirMessage(u.kind, entry, info.count));
      } else if (!allowedRootFile(u.kind, entry)) {
        addAt(u.path, entry, rootFileMessage(u.kind, entry));
      }
    }
    if (u.kind === "services") continue;
    const srcByUnit = SRC_DIRS_BY_UNIT[name] ?? {};
    for (const [entry, info] of src) {
      if (info.dir ? spec.srcDirs.includes(entry) : spec.srcFiles.some((re) => re.test(entry)))
        continue;
      if (info.dir && Object.hasOwn(srcByUnit, entry)) continue;
      addAt(
        `${u.path}/src`,
        entry,
        info.dir
          ? `src/${entry}/ is not a folder of ${article(u.kind)} (${info.count} file${info.count === 1 ? "" : "s"}); its src/ holds ${spec.srcDirs.join(", ")}${spec.srcFiles.length ? " and its entry files" : ""}`
          : `src/${entry} is not an entry file of ${article(u.kind)}; it belongs in a folder of its kind`,
      );
    }
  }
  return out;
}

function bump(map, key, isDir) {
  const cur = map.get(key) ?? { dir: false, count: 0 };
  cur.dir ||= isDir;
  cur.count += 1;
  map.set(key, cur);
}

function hasUnitUnder(unitPaths, dir) {
  for (const p of unitPaths) if (p.startsWith(`${dir}/`)) return true;
  return false;
}

function rootDirMessage(kind, entry, count) {
  const counted = `${count} file${count === 1 ? "" : "s"}`;
  if (kind === "service")
    return `${entry}/ at a service root (${counted}); a service keeps encore.service.ts, its docs, assets/ and src/`;
  if (kind === "services")
    return `${entry}/ at the services root (${counted}); it holds product folders, scripts/ and __tests__/`;
  return `${entry}/ at the root of ${article(kind)} (${counted}); the root keeps only tool config files, package docs, public/, __tests__/ and scripts/: move it under src/`;
}

function rootFileMessage(kind, entry) {
  if (kind === "service")
    return `${entry} at a service root; a service keeps encore.service.ts, its docs, assets/ and src/`;
  return `${entry} at the root of ${article(kind)} is not a tool config file or a package doc: move it under src/`;
}

const ARTICLES = {
  app: "an app",
  worker: "a worker",
  package: "a package",
  service: "a service",
  services: "the services unit",
};
const article = (kind) => ARTICLES[kind] ?? kind;
