#!/usr/bin/env node
// Academorix file contract:
// Purpose: makes services/node_modules of an installed checkout self-contained for `encore build docker` (ACA-3137 Plan B image fix): the production closure of @academorix/backend's registry dependencies is copied from the root virtual store (node_modules/.pnpm) into services/node_modules/.pnpm and the top-level links are repointed there, so no link leaves the Encore app root.
// Boundary: run by build-image.sh inside its throwaway run folder only (never in a git worktree: it replaces services/node_modules). Copies package files only; reads no secret, writes nothing outside services/node_modules.
// Runtime: node (no dependencies)
// Governing contract: infra/selfhost/RUNBOOK.md ("Image")
//
//   node infra/selfhost/scripts/prod-node-modules.mjs <installed checkout root>
//
// Why: `encore build docker` copies the app root (services/) into the image and drops every symlink that
// points outside it. pnpm links services/node_modules/<dep> to ../../node_modules/.pnpm/…, so the image had
// no registry package at all and the app crash-looped ("Cannot find package 'zod'"). Moving the whole virtual
// store under services/ (--config.virtual-store-dir) works but ships every workspace project's dependencies
// (6.3 GB). This keeps pnpm's own layout and copies only what `pnpm deploy --prod` would: services'
// `dependencies` and `optionalDependencies` (devDependencies left out) and everything they reach. Workspace
// packages (`workspace:`) stay as they are: Encore bundles them.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] ?? ".");
const services = path.join(root, "services");
const store = path.join(root, "node_modules", ".pnpm");
const outModules = path.join(services, "node_modules");
const outStore = path.join(outModules, ".pnpm");

const fail = (msg) => {
  console.error(`prod-node-modules: ${msg}`);
  process.exit(1);
};
if (!fs.existsSync(path.join(services, "encore.app"))) fail(`${services} has no encore.app`);
if (!fs.existsSync(store)) fail(`${store} is missing: run the pnpm install first`);
if (fs.existsSync(outStore)) fail(`${outStore} exists already (run once per run folder)`);

const pkg = JSON.parse(fs.readFileSync(path.join(services, "package.json"), "utf8"));
/** Registry dependencies of the backend (workspace packages are bundled by Encore). */
const direct = Object.entries({ ...pkg.dependencies, ...pkg.optionalDependencies })
  .filter(([, spec]) => !String(spec).startsWith("workspace:"))
  .map(([name]) => name);

/** The virtual-store entry (`node_modules/.pnpm/<id>`) a resolved package path lives in, or undefined. */
const storeEntry = (real) => {
  const rel = path.relative(store, real);
  if (rel.startsWith("..") || path.isAbsolute(rel)) return undefined;
  return rel.split(path.sep)[0];
};

/** Names of the packages in a node_modules folder (scoped ones as `@scope/name`), dot-entries left out. */
const entries = (dir) =>
  fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((n) => !n.startsWith("."))
        .flatMap((n) =>
          n.startsWith("@") ? fs.readdirSync(path.join(dir, n)).map((m) => `${n}/${m}`) : [n],
        )
    : [];

const top = new Map(); // dependency name → store id
const queue = [];
const seen = new Set();
const visit = (id) => {
  if (id && !seen.has(id)) {
    seen.add(id);
    queue.push(id);
  }
};
for (const name of direct) {
  const link = path.join(outModules, name);
  if (!fs.existsSync(link)) {
    if (pkg.optionalDependencies?.[name]) continue;
    fail(`services/node_modules/${name} is missing: the install is incomplete`);
  }
  const id = storeEntry(fs.realpathSync(link));
  if (!id) fail(`services/node_modules/${name} does not resolve into ${store}`);
  top.set(name, id);
  visit(id);
}
while (queue.length > 0) {
  const id = queue.shift();
  const modules = path.join(store, id, "node_modules");
  for (const name of entries(modules)) {
    const p = path.join(modules, name);
    if (!fs.existsSync(p)) continue; // an optional dependency for another platform
    visit(storeEntry(fs.realpathSync(p)));
  }
}

// Copy the closure (links inside .pnpm are relative to it, so they stay valid), then repoint the
// top-level links of the registry dependencies at the copy.
fs.mkdirSync(outStore);
let copied = 0;
for (const id of seen) {
  fs.cpSync(path.join(store, id), path.join(outStore, id), {
    recursive: true,
    verbatimSymlinks: true,
    preserveTimestamps: true,
  });
  copied++;
}
for (const [name, id] of top) {
  const link = path.join(outModules, name);
  fs.rmSync(link, { force: true });
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(
    path.relative(path.dirname(link), path.join(outStore, id, "node_modules", name)),
    link,
  );
}
console.log(
  `prod-node-modules: ${top.size} registry dependencies, ${copied} store entries copied into services/node_modules/.pnpm`,
);
