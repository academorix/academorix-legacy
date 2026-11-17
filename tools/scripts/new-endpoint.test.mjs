// node --test tools/scripts/new-endpoint.test.mjs
//
// The endpoint scaffold (F11) on a scaffolded temporary service: the files it adds, `gen-service --check`
// clean afterwards, every rendered .ts parses, the catalogue (buildCatalogue with the declared reader) reads
// the new endpoint's permission and audit, and every refusal. Nothing writes into the repository.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildCatalogue, parseRiskTable } from "./action-catalogue.mjs";
import { checkFolder, generate } from "./gen-service.mjs";
import { declaredIndex, readDeclarations } from "./lib/declaration-facts.mjs";
import { walkFolder } from "./lib/gen-service/read-service.mjs";
import { createFactsReader, loadTypeScript } from "./lib/handler-facts.mjs";
import { buildService } from "./new-service.mjs";
import {
  ScaffoldError,
  appendToOrder,
  buildEndpoint,
  conversionHelp,
  endpointDir,
  hookName,
  pathParams,
  renderReport,
  sharedFormSchema,
} from "./new-endpoint.mjs";
import { writeAll } from "./lib/scaffold.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const ts = loadTypeScript(repo);
const temps = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "new-endpoint-"));
  temps.push(d);
  return d;
};
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

const ID = "platform/gadgets";
const cli = (args) =>
  spawnSync(process.execPath, [join(here, "new-endpoint.mjs"), ...args], { encoding: "utf8" });

/** A fresh temporary root holding the scaffolded service. */
function service() {
  const root = tmp();
  writeAll(root, buildService({ id: ID, root, ts }).files);
  return root;
}

const ARCHIVE = {
  service: ID,
  name: "archiveItem",
  kind: "action",
  method: "POST",
  path: "/gadgets/items/:id/archive",
  permission: "structure.edit",
  audit: "item.archived",
};
const DETAIL = {
  service: ID,
  name: "itemDetail",
  kind: "query",
  method: "GET",
  path: "/gadgets/items/:id",
  permission: "member",
};
const add = (root, over) => {
  const built = buildEndpoint({ root, ts, ...over });
  writeAll(root, built.files);
  return built;
};
const read = (root, rel) => readFileSync(join(root, "services", ID, rel), "utf8");
const parses = (path, text) => {
  const out = ts.transpileModule(text, {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext },
  });
  return (out.diagnostics ?? []).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
};

describe("an action", () => {
  test("it adds the declaration, a handler stub and a test stub, and appends to `order`", () => {
    const root = service();
    const before = new Set(walkFolder(join(root, "services", ID)));
    const built = add(root, ARCHIVE);
    const afterFiles = walkFolder(join(root, "services", ID));
    const added = afterFiles.filter((f) => !before.has(f));
    assert.deepEqual(added, [
      "actions/archive-item.action.test.ts",
      "actions/archive-item.action.ts",
      "handlers/archive-item.ts",
      "inputs/archive-item.input.ts",
    ]);
    assert.match(read(root, "service.declaration.ts"), /order: \["listItems", "archiveItem"\]/);
    // the paths it wrote are exactly the new files, the declaration and generated files
    for (const f of built.files)
      assert.ok(
        f.path === `services/${ID}/service.declaration.ts` ||
          f.path.startsWith(`services/${ID}/actions/`) ||
          f.path.startsWith(`services/${ID}/handlers/`) ||
          f.path.startsWith(`services/${ID}/inputs/`) ||
          built.generated.has(f.path),
        f.path,
      );
  });

  test("the declaration carries the permission, the audit action, the idempotency op and meta.risk", () => {
    const root = service();
    add(root, ARCHIVE);
    const text = read(root, "actions/archive-item.action.ts");
    assert.match(text, /export const archiveItem = defineAction\(/);
    assert.match(text, /key: "item\.archive"/);
    assert.match(text, /endpoint: \{ method: "POST", path: "\/gadgets\/items\/:id\/archive" \}/);
    assert.match(text, /permission: \{ key: "structure\.edit", scope: null \}/);
    assert.match(text, /idempotency: \{ op: "archiveItem:\{req\.id\}" \}/);
    assert.match(text, /audit: \{ action: "item\.archived" \}/);
    assert.match(text, /input: "Idem & \{ id: string \}"/);
    assert.match(
      text,
      /handler: \{ file: "\.\.\/handlers\/archive-item", export: "archiveItemHandler" \}/,
    );
    // the risk of structure.edit in permission-risk.ts
    assert.match(text, /risk: "L2"/);
    // F20: the path parameter makes a request with a field, so the input schema is named in meta.input
    assert.match(
      text,
      /input: \{ file: "\.\.\/inputs\/archive-item\.input", export: "archiveItemInput" \}/,
    );
  });

  test("gen-service --check is clean afterwards (library and command line) and api.ts lists both endpoints", () => {
    const root = service();
    add(root, ARCHIVE);
    const g = generate({ root, id: ID, ts });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(checkFolder({ root, id: ID, generated: g }), []);
    const r = spawnSync(
      process.execPath,
      [join(here, "gen-service.mjs"), ID, "--check", "--root", root],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const api = read(root, "api.ts");
    assert.ok(api.indexOf("export const listItems") < api.indexOf("export const archiveItem"));
    assert.match(api, /requirePermission\(a, "structure\.edit", null\)/);
    assert.match(api, /action: "item\.archived"/);
    assert.match(api, /archiveItemHandler\(\{ a, em \}, req\)/);
  });

  test("the handler is a stub that answers unimplemented, with the right types", () => {
    const root = service();
    add(root, ARCHIVE);
    const h = read(root, "handlers/archive-item.ts");
    assert.match(h, /export async function archiveItemHandler\(/);
    assert.match(h, /_req: \{ id: string \}/);
    assert.match(h, /Promise<ActionResult<\{ ok: boolean \}>>/);
    assert.match(h, /APIError\.unimplemented\(/);
    assert.match(h, /from "\.\.\/\.\.\/\.\.\/lib\/kit\/action"/);
  });

  test("the test stub lists permission, isolation, idempotency and audit cases as todos", () => {
    const root = service();
    add(root, ARCHIVE);
    const t = read(root, "actions/archive-item.action.test.ts");
    assert.match(t, /describe\("archiveItem"/);
    assert.match(t, /lacks structure\.edit/);
    assert.match(t, /tenant B cannot reach tenant A's records/);
    assert.match(t, /same Idempotency-Key/);
    assert.match(t, /item\.archived/);
    assert.doesNotMatch(t, /\bit\(/);
  });

  test("every rendered .ts file parses", () => {
    const root = service();
    const built = add(root, ARCHIVE);
    const sources = built.files.filter((f) => f.path.endsWith(".ts"));
    assert.ok(sources.length >= 6);
    for (const f of sources) assert.deepEqual(parses(f.path, f.text), [], f.path);
  });

  test("the catalogue reads the new endpoint's permission and audit (declared reader)", () => {
    const root = service();
    add(root, ARCHIVE);
    add(root, DETAIL);
    const api = readFileSync(join(root, "services", ID, "api.ts"), "utf8");
    const lineOf = (needle) => api.split("\n").findIndex((l) => l.includes(needle)) + 1;
    const IDEM = {
      name: "idempotencyKey",
      wireName: "Idempotency-Key",
      in: "header",
      required: true,
    };
    const row = (endpoint, method, path, extra = {}) => ({
      service: "gadgets",
      endpoint,
      kind: "typed",
      methods: [method],
      path,
      auth: true,
      expose: true,
      fields: [],
      response: { type: "object", properties: {}, name: `${endpoint}Response` },
      source: `services/${ID}/api.ts:${lineOf(`export const ${endpoint} =`)}`,
      ...extra,
    });
    const inventory = {
      endpoints: [
        row("listItems", "GET", "/gadgets/items"),
        row("archiveItem", "POST", "/gadgets/items/:id/archive", { fields: [IDEM] }),
        row("itemDetail", "GET", "/gadgets/items/:id"),
      ],
    };
    const reader = createFactsReader(ts);
    const findings = [];
    const doc = buildCatalogue({
      inventory,
      factsFor: (r) => {
        const [file, line] = r.source.split(/:(?=\d+$)/);
        return reader.factsAt(join(root, file), Number(line));
      },
      riskTable: parseRiskTable(
        readFileSync(join(repo, "packages/figentra/iam/src/academorix/permission-risk.ts"), "utf8"),
      ),
      declared: declaredIndex(readDeclarations(root, ts)).index,
      findings,
    });
    const rows = Object.fromEntries(doc.actions.map((a) => [a.key, a]));
    const archive = rows["gadgets.archiveItem"];
    assert.deepEqual(archive.permission, ["structure.edit"]);
    assert.equal(archive.permissionSource, "declared");
    assert.deepEqual(archive.audit, ["item.archived"]);
    assert.equal(archive.risk, "L2");
    assert.equal(archive.idempotency, "required");
    assert.equal(archive.write, true);
    const detail = rows["gadgets.itemDetail"];
    assert.deepEqual(detail.permission, []);
    assert.equal(detail.permissionSource, "declared");
    assert.equal(detail.risk, "L0");
    assert.equal(detail.write, false);
    assert.deepEqual(
      findings.filter(
        (f) => f.rule === "declaration-disagrees" || f.rule === "declaration-unreadable",
      ),
      [],
    );
  });
});

describe("the input schema (F20)", () => {
  const apiOf = (root) => read(root, "api.ts");

  test("an action with a path parameter gets inputs/<kebab>.input.ts and meta.input; the wrapper validates", () => {
    const root = service();
    add(root, ARCHIVE);
    const input = read(root, "inputs/archive-item.input.ts");
    assert.match(input, /import \{ z \} from "zod";/);
    assert.match(
      input,
      /export const archiveItemInput = z\.object\(\{ id: z\.string\(\)\.min\(1, "Enter id\."\) \}\);/,
    );
    assert.doesNotMatch(input, /idempotencyKey/);
    assert.deepEqual(parses("archive-item.input.ts", input), []);
    const decl = read(root, "actions/archive-item.action.ts");
    assert.match(
      decl,
      /meta: \{\s*risk: "L2",\s*input: \{ file: "\.\.\/inputs\/archive-item\.input", export: "archiveItemInput" \}/,
    );
    const api = apiOf(root);
    assert.match(api, /import \{ validateInput \} from "\.\.\/\.\.\/lib\/kit\/validate-input";/);
    assert.match(api, /import \{ archiveItemInput \} from "\.\/inputs\/archive-item\.input";/);
    assert.match(api, /validateInput\(archiveItemInput, req\);/);
    // after the permission check, before the replay
    assert.ok(
      api.indexOf('requirePermission(a, "structure.edit"') <
        api.indexOf("validateInput(archiveItemInput"),
    );
    const g = generate({ root, id: ID, ts });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(checkFolder({ root, id: ID, generated: g }), []);
    const r = spawnSync(
      process.execPath,
      [join(here, "gen-service.mjs"), ID, "--check", "--root", root],
      { encoding: "utf8" },
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(read(root, "actions/archive-item.action.test.ts"), /input schema refuses/);
  });

  test("a shared form schema named after the resource is extended, not copied", () => {
    const root = service();
    const built = add(root, {
      ...ARCHIVE,
      name: "archiveBranch",
      path: "/gadgets/branches/:id/archive",
    });
    const input = read(root, "inputs/archive-branch.input.ts");
    assert.match(input, /import \{ branchSchema \} from "@academorix\/forms\/schemas";/);
    assert.match(
      input,
      /branchSchema\s*\.partial\(\)\s*\.extend\(\{ id: z\.string\(\)\.min\(1, "Enter id\."\) \}\)/,
    );
    assert.ok(built.notes.some((n) => /extends branchSchema of @academorix\/forms/.test(n)));
    assert.deepEqual(generate({ root, id: ID, ts }).findings, []);
  });

  test("sharedFormSchema: a plain z.object only; nothing for an unknown resource", () => {
    assert.equal(sharedFormSchema(ts, repo, "branch"), "branchSchema");
    assert.equal(sharedFormSchema(ts, repo, "gadget"), null);
    // a refined schema cannot be extended: the fixture root has one
    const root = tmp();
    mkdirSync(join(root, "packages/figentra/forms/src/schemas"), { recursive: true });
    writeFileSync(
      join(root, "packages/figentra/forms/src/schemas/index.ts"),
      'export * from "./thing";\n',
    );
    writeFileSync(
      join(root, "packages/figentra/forms/src/schemas/thing.ts"),
      'import { z } from "zod";\nexport const thingSchema = z.object({ a: z.string() }).refine((v) => v.a !== "x");\n',
    );
    assert.equal(sharedFormSchema(ts, root, "thing"), null);
  });

  test("--no-input (library and command line) writes no schema and no meta.input", () => {
    const root = service();
    add(root, { ...ARCHIVE, input: false });
    assert.equal(existsSync(join(root, "services", ID, "inputs")), false);
    assert.doesNotMatch(read(root, "actions/archive-item.action.ts"), /input: \{ file/);
    assert.doesNotMatch(apiOf(root), /validateInput/);
    const cliRoot = service();
    const r = cli([
      ID,
      "archiveItem",
      "--kind",
      "action",
      "--method",
      "POST",
      "--path",
      "/gadgets/items/:id/archive",
      "--permission",
      "structure.edit",
      "--no-input",
      "--root",
      cliRoot,
    ]);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(cliRoot, "services", ID, "inputs")), false);
    assert.deepEqual(generate({ root: cliRoot, id: ID, ts }).findings, []);
  });

  test("no schema for an action without a path parameter (a note says so) or for a query", () => {
    const root = service();
    const touch = buildEndpoint({
      root,
      ts,
      ...ARCHIVE,
      name: "touchItem",
      path: "/gadgets/touch",
    });
    assert.ok(touch.files.every((f) => !f.path.includes("/inputs/")));
    assert.ok(touch.notes.some((n) => /no input schema/.test(n)));
    const query = buildEndpoint({ root, ts, ...DETAIL });
    assert.ok(query.files.every((f) => !f.path.includes("/inputs/")));
    assert.ok(query.notes.every((n) => !/input schema/.test(n)));
  });
});

describe("a query", () => {
  test("a member query with a path parameter: no idempotency, no audit, risk L0", () => {
    const root = service();
    add(root, DETAIL);
    const text = read(root, "queries/item-detail.query.ts");
    assert.match(text, /export const itemDetail = defineQuery\(/);
    assert.match(text, /key: "item_detail\.get"/);
    assert.match(text, /permission: "member"/);
    assert.match(text, /input: "\{ id: string \}"/);
    assert.doesNotMatch(text, /idempotency|audit/);
    assert.match(text, /meta: \{ risk: "L0" \}/);
    assert.deepEqual(generate({ root, id: ID, ts }).findings, []);
    const h = read(root, "handlers/item-detail.ts");
    assert.match(h, /Promise<\{ ok: boolean \}>/);
    assert.doesNotMatch(h, /ActionResult/);
  });

  test("a query with no request takes no request argument in its handler", () => {
    const root = service();
    add(root, { ...DETAIL, name: "itemCount", path: "/gadgets/count" });
    const h = read(root, "handlers/item-count.ts");
    assert.doesNotMatch(h, /_req/);
    const g = generate({ root, id: ID, ts });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(checkFolder({ root, id: ID, generated: g }), []);
  });

  test("the risk defaults: the permission's level; member write L1; --risk wins", () => {
    const root = service();
    add(root, { ...DETAIL, name: "itemView", path: "/gadgets/view", permission: "structure.view" });
    assert.match(read(root, "queries/item-view.query.ts"), /meta: \{ risk: "L0" \}/);
    const member = buildEndpoint({
      root,
      ts,
      ...ARCHIVE,
      name: "touchItem",
      path: "/gadgets/touch",
      permission: "member",
    });
    assert.match(
      member.files.find((f) => f.path.endsWith("touch-item.action.ts")).text,
      /risk: "L1"/,
    );
    assert.ok(member.notes.some((n) => /risk defaulted to L1/.test(n)));
    const high = buildEndpoint({
      root,
      ts,
      ...ARCHIVE,
      name: "wipeItems",
      path: "/gadgets/wipe",
      risk: "L4",
    });
    assert.match(
      high.files.find((f) => f.path.endsWith("wipe-items.action.ts")).text,
      /risk: "L4"/,
    );
  });
});

describe("what it prints and does not edit", () => {
  test("the hooks entry, the registry entry and the error code keys", () => {
    const root = service();
    const built = add(root, ARCHIVE);
    const out = renderReport(built);
    assert.match(out, /packages\/academorix\/api\/hooks\.config\.json/);
    assert.match(out, /"gadgets\.archiveItem"/);
    assert.match(out, /"name": "useArchiveItem"/);
    assert.match(out, /services\/endpoints\.json/);
    assert.match(out, /"idempotent": true/);
    assert.match(out, /error\.code\.gadgets_item_not_found/);
    assert.match(out, /error\.code\.gadgets_archive_item_invalid_input/);
    assert.equal(hookName("archiveItem"), "useArchiveItem");
    // it edited none of them
    assert.equal(existsSync(join(root, "packages")), false);
    assert.equal(existsSync(join(root, "services/endpoints.json")), false);
  });

  test("an unregistered audit action is noted, a default is noted", () => {
    const root = service();
    const a = buildEndpoint({ root, ts, ...ARCHIVE });
    assert.ok(
      a.notes.some((n) =>
        /"item\.archived" is not in packages\/figentra\/audit\/src\/actions\.ts/.test(n),
      ),
    );
    const b = buildEndpoint({
      root,
      ts,
      ...ARCHIVE,
      audit: undefined,
      name: "dropItem",
      path: "/gadgets/drop",
    });
    // the key follows the generator's key rule (<snake name>.run for an action), and so does the default
    assert.ok(b.notes.some((n) => /audit action defaulted to the key: drop_item\.run/.test(n)));
  });

  test("the command line: --dry-run writes nothing, a real run writes, a second run refuses the name", () => {
    const root = service();
    const args = [
      ID,
      "archiveItem",
      "--kind",
      "action",
      "--method",
      "POST",
      "--path",
      "/gadgets/items/:id/archive",
      "--permission",
      "structure.edit",
      "--audit",
      "item.archived",
      "--idempotent",
      "--root",
      root,
    ];
    const before = walkFolder(join(root, "services", ID));
    const dry = cli([...args, "--dry-run"]);
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /would write/);
    assert.deepEqual(walkFolder(join(root, "services", ID)), before);
    const real = cli(args);
    assert.equal(real.status, 0, real.stderr);
    assert.match(real.stdout, /useArchiveItem/);
    const again = cli(args);
    assert.equal(again.status, 2);
    assert.match(again.stderr, /already has an endpoint called archiveItem/);
  });
});

describe("refusals (nothing is written)", () => {
  const root = service();
  const files = () => walkFolder(join(root, "services", ID));
  const snapshot = files();
  const refuse = (over, pattern) => {
    assert.throws(
      () => buildEndpoint({ root, ts, ...ARCHIVE, ...over }),
      (e) => {
        assert.ok(e instanceof ScaffoldError, String(e));
        assert.match(e.message, pattern);
        return true;
      },
    );
    assert.deepEqual(files(), snapshot);
  };

  test("a service with no service.declaration.ts: how to convert it", () => {
    const r = tmp();
    mkdirSync(join(r, "services/platform/legacy"), { recursive: true });
    writeFileSync(join(r, "services/platform/legacy/encore.service.ts"), "export default 1;\n");
    assert.throws(
      () => buildEndpoint({ root: r, ts, ...ARCHIVE, service: "platform/legacy" }),
      (e) => {
        assert.match(e.message, /has no service\.declaration\.ts/);
        assert.match(e.message, /gen-service\.mjs platform\/legacy/);
        assert.match(e.message, /new-service\.mjs/);
        return true;
      },
    );
    assert.equal(
      conversionHelp("a/b", false).includes("services/academy/structure/service.declaration.ts"),
      true,
    );
  });

  test("a service that still lists its endpoints inline: the codemod command", () => {
    const r = tmp();
    cpSync(join(here, "lib/gen-service/fixtures/good/services"), join(r, "services"), {
      recursive: true,
    });
    assert.throws(
      () => buildEndpoint({ root: r, ts, ...ARCHIVE, service: "platform/gadgets" }),
      /declaration-to-actions\.mjs platform\/gadgets --write/,
    );
  });

  test("a folder that is not there", () => {
    refuse({ service: "platform/nothing" }, /does not exist/);
  });

  test("a permission key that is not in permissions.ts", () => {
    refuse({ permission: "structure.nonsense" }, /not a permission key.*structure\.edit/s);
  });

  test("a name that exists, a name with an acronym, a bad name", () => {
    refuse({ name: "listItems", path: "/z" }, /already has an endpoint called listItems/);
    refuse({ name: "getIBAN" }, /does not round-trip/);
    refuse({ name: "Archive" }, /camelCase/);
  });

  test("kind and method must agree", () => {
    refuse({ kind: "query", method: "POST", audit: undefined }, /a query is a read/);
    refuse({ kind: "action", method: "GET" }, /an action is a write/);
    refuse({ kind: "thing" }, /--kind is action or query/);
    refuse({ method: "FETCH" }, /--method is one of/);
  });

  test("a query takes no audit and no --idempotent", () => {
    refuse({ ...DETAIL, audit: "x.y" }, /a query records no audit line/);
    refuse({ ...DETAIL, idempotent: true }, /a query carries no idempotency key/);
  });

  test("the session decides the tenant and the scope, not the path", () => {
    refuse({ path: "/gadgets/:tenantId/archive" }, /names the tenant or scope/);
    refuse({ path: "/gadgets/:scopePath" }, /names the tenant or scope/);
    refuse({ path: "/gadgets/:tenant_id" }, /names the tenant or scope/);
  });

  test("a path that clashes with another endpoint is refused by the generator, not written", () => {
    // a query takes no --audit: clear the one ARCHIVE brings, so the clash is what is refused
    refuse(
      { ...DETAIL, audit: undefined, name: "itemsAgain", path: "/gadgets/items" },
      /same method and path/,
    );
  });

  test("a risk that is not L0 to L4, an audit that is not an action name, a key already used", () => {
    refuse({ risk: "L9" }, /--risk is one of/);
    refuse({ audit: "Archived" }, /--audit is a dotted/);
    refuse(
      { name: "makeItem", key: "item.list", path: "/gadgets/make" },
      /already used by listItems/,
    );
    refuse({ name: "makeItem", key: "Bad Key", path: "/gadgets/make" }, /snake_case/);
  });
});

describe("helpers", () => {
  test("pathParams", () => {
    assert.deepEqual(pathParams("/a/:id/b/:slug"), ["id", "slug"]);
    assert.deepEqual(pathParams("/a"), []);
  });

  test("endpointDir follows the folders the service already uses", () => {
    assert.equal(endpointDir("action", []), "actions");
    assert.equal(endpointDir("query", []), "queries");
    assert.equal(endpointDir("action", ["queries/x.query.ts"]), "actions");
    assert.equal(endpointDir("action", ["x.query.ts"]), "");
    assert.equal(endpointDir("query", ["a.action.ts"]), "");
    assert.equal(
      endpointDir("action", ["src/modules/shop/queries/x.query.ts"]),
      "src/modules/shop/actions",
    );
    assert.equal(
      endpointDir("action", ["src/modules/shop/actions/y.action.ts", "queries/x.query.ts"]),
      "src/modules/shop/actions",
    );
  });

  test("appendToOrder: appends, returns null with no order, refuses a comment inside", () => {
    const head = `import { defineService } from "../../lib/kit/declaration";\nexport const declaration = defineService({\n  name: "x",\n`;
    assert.equal(
      appendToOrder(ts, `${head}  order: ["a", "b"],\n});\n`, "c").includes(
        'order: ["a", "b", "c"]',
      ),
      true,
    );
    assert.equal(appendToOrder(ts, `${head}});\n`, "c"), null);
    assert.throws(
      () => appendToOrder(ts, `${head}  order: [\n    // first\n    "a",\n  ],\n});\n`, "c"),
      /comment inside/,
    );
    assert.throws(() => appendToOrder(ts, "export const x = 1;\n", "c"), /no defineService/);
  });
});
