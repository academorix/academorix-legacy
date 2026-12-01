// repo-check adapter: the add-on manifests agree with the price catalogue and the code (F4).
// Report-only: nothing here is blocking. Rules:
//   missing-service       a manifest names a service that has no encore.service.ts
//   unknown-add-on        a manifest id is not a key of ADD_ONS in the price catalogue
//   plan-differs          minimumPlan differs from the price catalogue's
//   core-imports-add-on   a core service or package imports the code of a whole-service add-on
//   app-not-mapped        a whole-service add-on's service is not mapped in service-apps.json
//   shared-service-mapped a shared service is mapped to an app in service-apps.json
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import {
  CATALOGUE_SOURCE_PATH,
  MANIFESTS_PATH,
  SERVICE_APPS_PATH,
  parseAddOnCatalogue,
  parseManifests,
  readTree,
  serviceDirs,
} from "#core/scripts/gen/addon-facts.script.mjs";
import { finding } from "./findings.function.mjs";

const CHECK = "addon-manifest";
const CODE = /\.(?:[mc]?[jt]sx?)$/;

/** Every import specifier of a file with its 1-based line: from "x", import("x"), import "x". */
export function importSpecifiers(text) {
  const out = [];
  const re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(["'])([^"'\n]+)\1/g;
  let m;
  while ((m = re.exec(text))) {
    const line = text.slice(0, m.index).split("\n").length;
    out.push({ spec: m[2], line, index: m.index });
  }
  return out;
}

/** The names imported from `~encore/clients` in one file, with their lines. */
export function encoreClientNames(text) {
  const out = [];
  const re = /import\s*\{([^}]*)\}\s*from\s*["']~encore\/clients["']/g;
  let m;
  while ((m = re.exec(text))) {
    const line = text.slice(0, m.index).split("\n").length;
    for (const part of m[1].split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)[0]
        .trim();
      if (name) out.push({ name, line });
    }
  }
  return out;
}

/**
 * Imports of whole-service add-on code from outside it.
 *   addOns  [{ id, name, dir }]   the whole-service add-ons (not shared)
 *   files   [{ path, text }]      files of services/ and packages/ (repository-relative)
 * A file inside the add-on's own directory is not core. A hit is a relative or `services/...`
 * specifier that lands in the directory, or a `~encore/clients` import of the service name.
 */
export function coreImports({ addOns, files }) {
  const out = [];
  for (const f of files) {
    if (!CODE.test(f.path)) continue;
    const here = posix.dirname(f.path);
    const specs = importSpecifiers(f.text);
    const clients = encoreClientNames(f.text);
    for (const a of addOns) {
      if (f.path === a.dir || f.path.startsWith(`${a.dir}/`)) continue;
      for (const s of specs) {
        const resolved = s.spec.startsWith(".")
          ? posix.normalize(posix.join(here, s.spec))
          : s.spec.replace(/^(?:@\w[\w-]*\/[\w-]+\/)?/, "");
        const inside =
          resolved === a.dir ||
          resolved.startsWith(`${a.dir}/`) ||
          (!s.spec.startsWith(".") &&
            (s.spec.includes(`/${a.dir}/`) || s.spec.endsWith(`/${a.dir}`)));
        if (inside) out.push({ addOn: a, path: f.path, line: s.line, via: s.spec });
      }
      for (const c of clients)
        if (c.name === a.name)
          out.push({ addOn: a, path: f.path, line: c.line, via: "~encore/clients" });
    }
  }
  return out;
}

/**
 * The findings. Pure.
 *   manifests  parseManifests() output
 *   dirs       { serviceName: directory }
 *   catalogue  parseAddOnCatalogue() output
 *   apps       { serviceName: appKey } from service-apps.json
 *   files      the files to scan for core imports (may be [])
 */
export function manifestFindings({ manifests, dirs, catalogue, apps = {}, files = [] }) {
  const out = [];
  const path = MANIFESTS_PATH;
  for (const m of manifests) {
    if (!(m.id in catalogue))
      out.push(
        finding({
          check: CHECK,
          rule: "unknown-add-on",
          severity: "error",
          path,
          message: `Manifest ${m.id} has no entry in ADD_ONS of the price catalogue.`,
          fix: `Add ${m.id} to ${CATALOGUE_SOURCE_PATH}, or correct the manifest id.`,
        }),
      );
    else if (catalogue[m.id].minimumPlan !== m.minimumPlan)
      out.push(
        finding({
          check: CHECK,
          rule: "plan-differs",
          severity: "error",
          path,
          message: `Manifest ${m.id} has minimumPlan ${m.minimumPlan} and the price catalogue has ${catalogue[m.id].minimumPlan}.`,
          fix: "Make the two equal: the catalogue is where the price decision is kept.",
        }),
      );
    for (const s of m.services) {
      if (!(s.name in dirs))
        out.push(
          finding({
            check: CHECK,
            rule: "missing-service",
            severity: "error",
            path,
            message: `Manifest ${m.id} names service "${s.name}" and no services/**/encore.service.ts declares it.`,
            fix: "Use the name in `new Service(...)`, or remove the entry.",
          }),
        );
      if (s.shared && s.name in apps)
        out.push(
          finding({
            check: CHECK,
            rule: "shared-service-mapped",
            severity: "warn",
            path: SERVICE_APPS_PATH,
            message: `Service ${s.name} is shared (it also holds core code) and is mapped to app ${apps[s.name]}: every core endpoint in it would carry the app.`,
            fix: "Remove it from service-apps.json; map endpoints when the gate reaches them.",
          }),
        );
      if (!s.shared && s.name in dirs && apps[s.name] !== m.id)
        out.push(
          finding({
            check: CHECK,
            rule: "app-not-mapped",
            severity: "warn",
            path: SERVICE_APPS_PATH,
            message: `Service ${s.name} holds only add-on ${m.id} and is not mapped to it in service-apps.json.`,
            fix: `Add "${s.name}": "${m.id}" to the services table, then run \`pnpm academorix api catalogue\`.`,
          }),
        );
    }
  }
  const whole = [];
  for (const m of manifests)
    for (const s of m.services)
      if (!s.shared && s.name in dirs) whole.push({ id: m.id, name: s.name, dir: dirs[s.name] });
  for (const hit of coreImports({ addOns: whole, files }))
    out.push(
      finding({
        check: CHECK,
        rule: "core-imports-add-on",
        severity: "warn",
        path: hit.path,
        line: hit.line,
        message: `${hit.path} is not part of add-on ${hit.addOn.id} and imports its code (${hit.via}).`,
        fix: "The core must not import an add-on (ADR 0049 section 2): call a core endpoint, subscribe to a topic, or add a registry the add-on fills.",
      }),
    );
  return out;
}

const readText = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);

export async function run({ root }) {
  const manifestsText = readText(`${root}/${MANIFESTS_PATH}`);
  if (manifestsText === null) return [];
  const manifests = parseManifests(manifestsText);
  const catalogue = parseAddOnCatalogue(readText(`${root}/${CATALOGUE_SOURCE_PATH}`) ?? "");
  const appsDoc = JSON.parse(readText(`${root}/${SERVICE_APPS_PATH}`) ?? "{}");
  const files = [
    ...readTree(root, "services", (p) => CODE.test(p)),
    ...readTree(
      root,
      "packages",
      (p) =>
        CODE.test(p) && !p.includes("/generated/") && !p.startsWith("packages/academorix/cli/"),
    ),
  ];
  return manifestFindings({
    manifests,
    dirs: serviceDirs(root),
    catalogue,
    apps: appsDoc.services ?? {},
    files,
  });
}
