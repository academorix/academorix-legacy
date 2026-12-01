#!/usr/bin/env node
// Codemod: a service's inline `endpoints: [...]` -> one `*.action.ts` / `*.query.ts` file per endpoint
// (cbc6fc6270:docs/plans/encore-declaration-format-2026-11.md, section 4.2).
//
//   node packages/academorix/cli/bin/academorix.mjs codemod declaration-to-actions academorix/structure platform/forms --dry-run
//   node packages/academorix/cli/bin/academorix.mjs codemod declaration-to-actions --all --write
//   node packages/academorix/cli/bin/academorix.mjs codemod declaration-to-actions --all --check
//
// Modes (one of them; none = --dry-run):
//   --dry-run  do everything, including the proof, and write nothing; print the key table and the files
//   --check    exit 1 when a service still has the inline format (or is refused); 0 when all are split
//   --write    write the files after the proof
// Options: --layout modules|folders|root (default modules: src/modules/<m>/actions|queries), --module <name> (the
// folder name under src/modules/ for --layout modules; default the service's folder name in snake_case),
// --root <dir> (the repository root: a scratch copy, the generator's fixtures; default this repository).
//
// Per service (idempotent: a service with no `endpoints` property is skipped):
//   1. the service must generate clean as it is (no findings);
//   2. each endpoint is printed with the shared printer (lib/gen-service/write-format.mjs) as
//      `<dir>/<kebab(name)>.<kind>.ts`, refs relative to the new file, a `key` per the rule below;
//   3. `src/service.declaration.ts` is EDITED (not reprinted): `endpoints` becomes `order: [...]` in place,
//      every comment and the header block stay, `defineAction` / `defineQuery` leave the kit import; a
//      comment inside an endpoint element (above a property, after it on its line, above the element,
//      after the last property) is written into that endpoint's file at the same place; a comment in a
//      nested value or between `defineQuery(` and its object has no counterpart: the service is refused;
//   4. every new and changed file goes through the repository's oxfmt (the generator's own function);
//   5. PROOF, in process, before anything is written: the new files overlay the folder on a virtual
//      filesystem and the generator reads it back (split format only, G19 on); the model must have the
//      identical canonical JSON, the identical declarationHash and the identical emitAll output as the
//      old file's, and every generated file must be byte-identical; the order and keys read back must be
//      the ones written. Any difference refuses the service and writes nothing;
//   6. the files are written; a table `name -> key -> file` is printed for review.
//
// Defaults taken (the lane's recommendations of 17 Nov; the owner may override, each one is one line here
// or in the printer/reader):
//   * `endpoint: { method, path }` is inferred (Stackra's README names no option for it); `expose` and
//     `auth` are not written (always true);
//   * refs (`handler.file`, `prepare.file`, ..., `typeImports[].from`, `meta.input.file`) are relative to
//     the declaring file, like an import; the reader re-roots them to `./x`;
//   * `meta` is a nested object field (`meta: { ... }`), carried over unchanged;
//   * the service file keeps its place (`src/service.declaration.ts`) and gets `order: [names]` (today's order,
//     so api.ts is unchanged); it takes the place of `endpoints`;
//   * `doc` stays a property; `name` becomes the export identifier (and the file stem is its kebab-case:
//     a name that does not round-trip, such as `getIDs`, stops the service);
//   * keys: the rule of Appendix A (`proposeKey`) with its five corrections (KEY_FIXES below);
//   * files go to `src/modules/<m>/actions` and `queries` (the services layout); discovery is recursive, so
//     `--layout folders` (actions/ and queries/ at the service root) and `--layout root` read back identically;
//   * `key` and `order` stay out of the hashed model: renaming a key makes no generated file stale.
// Never touches a service outside `--root`; never runs encore, never starts CI.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { findDeclarations, generate, oxfmt } from "../../gen/gen-service.script.mjs";
import { canonicalJson, parseDeclaration } from "../../../gen/functions/declaration.function.mjs";
import { emitAll } from "../../../gen/functions/emit.function.mjs";
import { loadTypeScript } from "../../../api/functions/handler-facts.function.mjs";
import { DECLARATION_PATH } from "../../../gen/functions/layout.function.mjs";
import { camel, kebab, walkFolder } from "../../../gen/functions/read-service.function.mjs";
import {
  convertServiceFile,
  endpointComments,
  layoutDir,
  printEndpointFile,
  proposeKey,
} from "../../../gen/functions/write-format.function.mjs";

const toolsRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../../../../..");

/**
 * The five corrections the reviewer asked for on the rule's proposals (Appendix A), by `<service>:<name>`.
 * A service with other poor keys is corrected in the review of its own conversion.
 */
export const KEY_FIXES = {
  "academorix/structure:listCustomAttributes": "custom_attribute.list",
  "platform/forms:listForms": "form.list",
  "pay/wallet:listPasses": "pass.list",
  "platform/verification:myCases": "case.list_mine",
  "academorix/onboarding:finishOnboardingLater": "onboarding_run.finish_later",
  // Plural readings that list a collection (lead's review of the rule's output, 17 Nov).
  "platform/webhooks:listEndpoints": "endpoint.list",
  "platform/webhooks:listDeliveries": "delivery.list",
  "platform/webhooks:catalog": "catalog.list",
  "academorix/wearables:wearableSessions": "wearable_session.list",
  "academorix/wearables:teamLoad": "team_load.list",
  "care/documents:documentQueue": "document_queue.list",
  "care/documents:documentTemplates": "document_template.list",
  "care/documents:documentTemplateVersions": "document_template_version.list",
  "care/documents:signatureRequests": "signature_request.list",
  "desk/front-desk:dayPassVenues": "day_pass_venue.list",
  "desk/front-desk:dayPasses": "day_pass.list",
  "desk/front-desk:approvals": "approval.list",
};

export const keyFor = (id, e) => KEY_FIXES[`${id}:${e.name}`] ?? proposeKey(e.name, e.kind);

/**
 * Convert one service. Returns `{ id, status, messages, table, files, hash }`: `status` is "converted"
 * (written when `write`), "ready" (dry run: proved, nothing written), "skipped" (no `endpoints`
 * property) or "refused" (`messages` say why; nothing was written).
 */
export function convertService({
  root = toolsRoot,
  id,
  ts,
  layout = "modules",
  module = null,
  write = false,
  format = oxfmt,
}) {
  ts ??= loadTypeScript(toolsRoot);
  const serviceDir = `services/${id}`;
  const dir = join(root, serviceDir);
  const result = { id, status: "refused", messages: [], table: [], files: [], hash: null };
  const refuse = (...m) => ({ ...result, messages: m });

  const declFile = join(dir, DECLARATION_PATH);
  if (!existsSync(declFile)) return refuse(`${serviceDir}/${DECLARATION_PATH} does not exist`);
  const declText = readFileSync(declFile, "utf8");
  const parsed = parseDeclaration(ts, declText, `${serviceDir}/${DECLARATION_PATH}`);
  if (!parsed.value) return refuse(...parsed.findings.map((f) => f.message));
  if (!("endpoints" in parsed.value))
    return { ...result, status: "skipped", messages: ["no endpoints property: already split"] };

  // 1. the service generates clean today
  const old = generate({ root, id, ts, format });
  if (old.findings.length)
    return refuse(
      "the service must generate clean before it is converted:",
      ...old.findings.map((f) => `${f.path}${f.line ? `:${f.line}` : ""} ${f.rule}: ${f.message}`),
    );
  const model = old.declaration;
  const names = model.endpoints.map((e) => e.name);

  // 2. names that do not round-trip to a file stem (a wire name cannot change)
  const bad = names.filter((n) => camel(kebab(n)) !== n);
  if (bad.length)
    return refuse(
      `endpoint names that do not round-trip kebab-case/camelCase (their file would not match the export): ${bad.join(", ")}`,
    );

  // 2b. comments inside the endpoints go back where they were, in the endpoint file
  const found = endpointComments(ts, declText);
  if (found.unsupported.length)
    return refuse(
      `a comment sits where it has no counterpart in the endpoint file (line ${found.unsupported.join(", ")}): move it to a property of its endpoint, the codemod would lose it`,
    );

  // 3. print
  const mod = module ?? id.split("/").at(-1).replace(/-/g, "_");
  const existing = new Set(walkFolder(dir));
  const printed = [];
  const table = [];
  for (const e of model.endpoints) {
    const key = keyFor(id, e);
    const p = printEndpointFile(e, {
      serviceId: id,
      dir: layoutDir(e.kind, layout, mod),
      key,
      comments: found.byName.get(e.name),
      format,
    });
    if (existing.has(p.path))
      return refuse(
        `${serviceDir}/${p.path} already exists: the codemod does not overwrite a file`,
      );
    const c = found.byName.get(e.name);
    const lost = c
      ? [...c.head, ...c.tail, ...Object.values(c.before).flat(), ...Object.values(c.after).flat()]
          .map((t) => t.split("\n")[0].trim())
          .filter((t) => !p.text.includes(t))
      : [];
    if (lost.length) return refuse(`${e.name}: a comment was lost in printing: ${lost[0]}`);
    printed.push(p);
    table.push({ name: e.name, kind: e.kind, key, file: p.path });
  }
  let svcText;
  try {
    svcText = format(`${serviceDir}/${DECLARATION_PATH}`, convertServiceFile(ts, declText, names));
  } catch (err) {
    return refuse(err.message);
  }

  // 5. the proof, on a virtual folder: the old files, the new ones over them
  const overlay = new Map([[DECLARATION_PATH, svcText], ...printed.map((p) => [p.path, p.text])]);
  const prefix = `${serviceDir}/`;
  const io = {
    read: (rel) => {
      if (rel.startsWith(prefix) && overlay.has(rel.slice(prefix.length)))
        return overlay.get(rel.slice(prefix.length));
      return existsSync(join(root, rel)) ? readFileSync(join(root, rel), "utf8") : undefined;
    },
    list: () => [...new Set([...existing, ...overlay.keys()])].sort(),
  };
  const next = generate({ root, id, ts, format, io, legacy: false });
  if (next.findings.length)
    return refuse(
      "the converted files do not read back clean:",
      ...next.findings.map((f) => `${f.path}${f.line ? `:${f.line}` : ""} ${f.rule}: ${f.message}`),
    );
  const diffs = [];
  if (canonicalJson(next.declaration) !== canonicalJson(model))
    diffs.push("the model read back has a different canonical JSON");
  if (next.hash !== old.hash) diffs.push(`declaration hash ${old.hash} became ${next.hash}`);
  const e1 = JSON.stringify(emitAll(model, id));
  const e2 = JSON.stringify(emitAll(next.declaration, id));
  if (e1 !== e2) diffs.push("emitAll gives different text");
  if (JSON.stringify(next.files) !== JSON.stringify(old.files))
    diffs.push("a generated file differs");
  if (JSON.stringify(next.extras.order) !== JSON.stringify(names))
    diffs.push("the order read back is not the order written");
  for (const t of table)
    if (next.extras.keys.get(t.name) !== t.key) diffs.push(`key of ${t.name} did not read back`);
  if (diffs.length) return refuse("the proof failed, nothing is written:", ...diffs);

  // 6. write
  const out = { ...result, status: write ? "converted" : "ready", table, hash: old.hash };
  out.files = [...printed.map((p) => p.path), DECLARATION_PATH];
  if (write) {
    for (const p of printed) {
      mkdirSync(dirname(join(dir, p.path)), { recursive: true });
      writeFileSync(join(dir, p.path), p.text);
    }
    writeFileSync(declFile, svcText);
  }
  return out;
}

// ---- command line --------------------------------------------------------------------------

function main(argv) {
  const flag = (n) => argv.includes(n);
  const value = (n) => {
    const i = argv.indexOf(n);
    return i >= 0 ? argv[i + 1] : null;
  };
  const valued = new Set(["--layout", "--module", "--root"]);
  const root = value("--root") ? resolve(value("--root")) : toolsRoot;
  const layout = value("--layout") ?? "modules";
  const norm = (s) => s.replace(/^services\//, "").replace(/\/$/, "");
  const positional = argv.filter((a, i) => !a.startsWith("--") && !valued.has(argv[i - 1]));
  const ids = flag("--all") ? findDeclarations(root) : positional.map(norm);
  const modes = ["--dry-run", "--check", "--write"].filter(flag);
  if (!ids.length || modes.length > 1 || !["modules", "folders", "root"].includes(layout)) {
    console.error(
      "usage: declaration-to-actions.mjs <service>... | --all [--dry-run | --check | --write] [--layout modules|folders|root] [--module <name>] [--root <dir>]",
    );
    return 2;
  }
  const write = flag("--write");
  const check = flag("--check");
  const ts = loadTypeScript(toolsRoot);
  let failed = 0;
  let pending = 0;
  for (const id of ids) {
    const r = convertService({ root, id, ts, layout, module: value("--module"), write });
    if (r.status === "skipped") {
      console.log(`declaration-to-actions: ${id}: skipped (${r.messages[0]})`);
      continue;
    }
    if (r.status === "refused") {
      failed++;
      console.log(`declaration-to-actions: ${id}: REFUSED`);
      for (const m of r.messages) console.log(`  ${m}`);
      continue;
    }
    pending++;
    console.log(
      `declaration-to-actions: ${id}: ${write ? "converted" : check ? "still inline" : "ready"} ${r.table.length} endpoints (${layout}), declaration sha256 ${r.hash} unchanged, proof passed`,
    );
    if (!check) {
      const w = Math.max(0, ...r.table.map((t) => t.name.length));
      for (const t of r.table)
        console.log(`  ${t.name.padEnd(w)}  ${t.kind.padEnd(6)}  ${t.key.padEnd(32)}  ${t.file}`);
    }
  }
  if (failed) return 1;
  return check && pending ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exit(main(process.argv.slice(2)));
