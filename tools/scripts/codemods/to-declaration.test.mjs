// node --test tools/scripts/codemods/to-declaration.test.mjs
//
// The to-declaration codemod on a fixture service (fixtures/to-declaration/base: platform/trinkets, a
// hand-written service with every shape the codemod knows and some it refuses). Everything runs on a
// temporary copy; nothing here touches the repository's services. The proof a conversion has to give:
// the plan names declared and hand per endpoint with a reason, a dry run writes nothing, an --apply result
// passes `gen-service --check`, the Encore-visible surface (what the typed client is made from) is equal
// before and after, importers are re-pointed, a second run changes nothing and the output is deterministic.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkFolder, generate, surface } from "../gen-service.mjs";
import { readService } from "../lib/gen-service/read-service.mjs";
import { loadTypeScript } from "../lib/handler-facts.mjs";
import {
  REASONS,
  convertService,
  createImportIndex,
  listServices,
  markdown,
  planText,
} from "./to-declaration.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "../../..");
const base = join(here, "fixtures/to-declaration/base");
const script = join(here, "to-declaration.mjs");
const ts = loadTypeScript(repo);
const ID = "platform/trinkets";
const temps = [];
after(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })));

function copy() {
  const d = mkdtempSync(join(tmpdir(), "to-declaration-"));
  temps.push(d);
  cpSync(base, d, { recursive: true });
  return d;
}
const read = (p) => readFileSync(p, "utf8");
const svc = (root) => join(root, "services", ID);
/** Every file of a tree as `{ relative path: text }`. */
function snapshot(dir) {
  const out = {};
  (function walk(d) {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n);
      if (statSync(p).isDirectory()) walk(p);
      else out[relative(dir, p)] = read(p);
    }
  })(dir);
  return out;
}
const byName = (r) => Object.fromEntries(r.endpoints.map((e) => [e.name, e]));

describe("the plan (dry run)", () => {
  test("every endpoint is declared or hand, with one reason per hand endpoint", () => {
    const root = copy();
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "ready");
    assert.deepEqual(r.counts, { declared: 8, hand: 6 });
    const e = byName(r);
    for (const n of [
      "listTrinkets",
      "getTrinket",
      "createTrinket",
      "renameTrinket",
      "archiveTrinket",
      "trinketSummary",
      "shipTrinket",
      "lookupTrinket",
    ])
      assert.equal(e[n].status, "declared", n);
    const why = (n) => e[n].reason.id;
    assert.equal(why("trinketInternal"), "internal");
    assert.equal(why("trinketFeed"), "raw");
    assert.equal(why("moveTrinket"), "multi-tx");
    assert.equal(why("myTrinkets"), "session-caller");
    assert.equal(why("bumpTrinket"), "write-not-action");
    assert.equal(why("tokenTrinket"), "idem-key-body");
    for (const n of Object.keys(e))
      if (e[n].status === "hand") assert.ok(e[n].reason.text.length > 20, `${n} has a sentence`);
  });

  test("the permission moves before the replay only where it is checked inside it today", () => {
    const e = byName(convertService({ root: copy(), id: ID, ts }));
    assert.equal(e.renameTrinket.movesBeforeReplay, true);
    for (const n of ["createTrinket", "archiveTrinket", "shipTrinket"])
      assert.equal(e[n].movesBeforeReplay, false, n);
    assert.equal(e.lookupTrinket.permission, "member");
    assert.equal(e.createTrinket.permission, "structure.edit");
  });

  test("the steps outside the transaction are named: prepare, before, afterCommit, finish", () => {
    const e = byName(convertService({ root: copy(), id: ID, ts }));
    assert.deepEqual(e.getTrinket.zones, ["prepare"]);
    assert.deepEqual(e.createTrinket.zones, ["prepare"]);
    assert.deepEqual(e.shipTrinket.zones, ["before", "afterCommit", "finish"]);
    assert.deepEqual(e.trinketSummary.zones, ["finish"]);
    assert.deepEqual(e.listTrinkets.zones, []);
  });

  test("keys are unique and follow the format's rule", () => {
    const r = convertService({ root: copy(), id: ID, ts });
    const keys = r.endpoints.filter((e) => e.status === "declared").map((e) => e.key);
    assert.equal(new Set(keys).size, keys.length);
    for (const k of keys)
      assert.match(k, /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*\.[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/);
    assert.equal(r.endpoints.find((e) => e.name === "createTrinket").key, "trinket.create");
  });

  test("an erasure handler that does more than the standard call stays by hand", () => {
    const standard = convertService({ root: copy(), id: ID, ts });
    assert.ok(!standard.notes.some((n) => n.startsWith("erasure.ts stays by hand")));
    // support's shape: extra deletes after the standard call (the template would drop them)
    const root = copy();
    const f = join(svc(root), "erasure.ts");
    const text = read(f);
    const extra = text
      .replace("return handleTenantErasure(", "const result = await handleTenantErasure(")
      .replace(/msg,\n {2}\);\n\}/, "msg,\n  );\n  await clearDrawers(msg);\n  return result;\n}");
    assert.notEqual(extra, text);
    writeFileSync(f, `${extra}\nasync function clearDrawers(_m: unknown) {}\n`);
    const r = convertService({ root, id: ID, ts });
    assert.ok(r.notes.includes("erasure.ts stays by hand (not the standard two-export shape)"));
    // a second top-level declaration beside the standard handler is also kept by hand
    const root2 = copy();
    const f2 = join(svc(root2), "erasure.ts");
    writeFileSync(f2, `${read(f2)}\nconst keep = 1;\nvoid keep;\n`);
    const r2 = convertService({ root: root2, id: ID, ts });
    assert.ok(r2.notes.includes("erasure.ts stays by hand (not the standard two-export shape)"));
  });

  test("a dry run writes nothing", () => {
    const root = copy();
    const untouched = snapshot(root);
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "ready");
    assert.deepEqual(snapshot(root), untouched);
  });

  test("the plan text names declared, hand, the reason and the permission move", () => {
    const text = planText(convertService({ root: copy(), id: ID, ts }));
    assert.match(text, /renameTrinket +declared .*MOVES \(checked inside the replay today\)/);
    assert.match(text, /createTrinket +declared .*permission before the replay: already/);
    assert.match(text, /moveTrinket +hand +more than one transaction/);
    assert.match(text, /proof: surface equal/);
  });

  test("every reason the analyser can give has a sentence", () => {
    const src = readFileSync(join(here, "to-declaration/analyse.mjs"), "utf8");
    const ids = new Set([...src.matchAll(/\b(?:hand|why)\("([a-z-]+)"/g)].map((m) => m[1]));
    assert.ok(ids.size > 20);
    for (const id of ids) assert.ok(id in REASONS, `reason ${id} is in REASONS`);
  });
});

describe("--apply on a copy", () => {
  let root;
  let dir;
  let tree; // every file before the conversion
  let surfaceBefore;
  let r;
  before(() => {
    root = copy();
    dir = svc(root);
    tree = snapshot(root);
    surfaceBefore = surface({ root, id: ID, ts });
    r = convertService({ root, id: ID, ts, write: true });
  });

  test("it is applied and the folder passes gen-service --check", () => {
    assert.equal(r.status, "applied", r.blockers.join("\n"));
    const g = generate({ root, id: ID, ts, legacy: false });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(checkFolder({ root, id: ID, generated: g }), []);
    assert.equal(g.extras.format, "split");
    assert.equal(g.declaration.endpoints.length, 8);
  });

  test("the Encore-visible surface (the typed client's source) is equal before and after", () => {
    assert.equal(r.surface, "equal");
    assert.equal(surface({ root, id: ID, ts }), surfaceBefore);
  });

  test("one action or query file per declared endpoint, in actions/ and queries/", () => {
    const files = readdirSync(join(dir, "actions"))
      .concat(readdirSync(join(dir, "queries")))
      .sort();
    assert.deepEqual(files, [
      "archive-trinket.action.ts",
      "create-trinket.action.ts",
      "get-trinket.query.ts",
      "list-trinkets.query.ts",
      "lookup-trinket.query.ts",
      "rename-trinket.action.ts",
      "ship-trinket.action.ts",
      "trinket-summary.query.ts",
    ]);
    assert.equal(
      read(join(dir, "queries/get-trinket.query.ts")),
      `import { defineQuery } from "../../../lib/kit/declaration";

export const getTrinket = defineQuery({
  key: "trinket.get",
  doc: \`One trinket by id.
A bad id is refused before the database is used.\`,
  endpoint: { method: "GET", path: "/trinkets/:id", tags: ["safety-read"] },
  permission: { key: "structure.view", scope: null },
  prepare: { file: "../endpoints", export: "prepareGetTrinket" },
  input: "{ id: string }",
  output: "TrinketWire",
  typeImports: [{ from: "../wire", names: ["TrinketWire"] }],
  handler: { file: "../endpoints", export: "getTrinketHandler" },
  meta: { risk: "L0", app: null, sensitive: false },
});
`,
    );
  });

  test("the service file declares the service level and lists every hand endpoint with its reason", () => {
    const text = read(join(dir, "service.declaration.ts"));
    assert.match(text, /name: "trinkets"/);
    assert.match(
      text,
      /database: \{ name: "trinkets", migrations: "\.\/migrations", entities: \["TrinketRow", "DrawerRow"\] \}/,
    );
    assert.match(text, /idempotency: \{ keyspace: "idempotencyStore", hours: 24 \}/);
    assert.match(text, /audit: \{ recorders: \["recordAudit"\] \}/);
    assert.match(text, /erasure: \{\s+mode: "standard"/);
    assert.match(text, /topics: \[\{ name: "trinket-changed"/);
    assert.match(
      text,
      /\/\/ internal \(expose: false\)[^\n]*\n\s+\{ export: "trinketInternal", file: "\.\/endpoints" \}/,
    );
    assert.match(
      text,
      /\/\/ the idempotency key is a body field[^\n]*\n\s+\{ export: "tokenTrinket", file: "\.\/extras" \}/,
    );
    const s = readService(dir, { ts, dir: `services/${ID}`, legacy: false });
    assert.deepEqual(s.findings, []);
    assert.deepEqual(s.value.handWritten.endpoints.map((h) => h.export).sort(), [
      "bumpTrinket",
      "moveTrinket",
      "myTrinkets",
      "tokenTrinket",
      "trinketFeed",
      "trinketInternal",
    ]);
  });

  test("api.ts is generated and the old content lives on in endpoints.ts", () => {
    assert.match(read(join(dir, "api.ts")), /^\/\/ GENERATED by tools\/scripts\/gen-service\.mjs/);
    const e = read(join(dir, "endpoints.ts"));
    assert.match(e, /export const moveTrinket = api\(/);
    assert.match(e, /export async function createTrinketHandler\(/);
    assert.doesNotMatch(e, /export const createTrinket = api\(/);
    assert.doesNotMatch(e, /export const listTrinkets = api\(/);
  });

  test("handlers are plain functions: no guard, no transaction, no audit call", () => {
    const e = read(join(dir, "endpoints.ts"));
    const create = e.slice(
      e.indexOf("export async function createTrinketHandler"),
      e.indexOf("export async function renameTrinketHandler"),
    );
    assert.doesNotMatch(
      create,
      /guard\(|withTenant\(|idempotent\(|recordAudit\(|requirePermission\(/,
    );
    assert.match(create, /return \{\s*out,\s*audit: \{/);
    assert.match(create, /\{ name \}: ReturnType<typeof prepareCreateTrinket>/);
    // two returns inside the body: the closure form keeps both
    const rename = e.slice(
      e.indexOf("export async function renameTrinketHandler"),
      e.indexOf("export async function archiveTrinketHandler"),
    );
    assert.match(rename, /const out = await \(async \(\) => \{/);
    // the audit-null write answers the response itself
    assert.match(e, /archiveTrinketHandler\([\s\S]*?\): Promise<\{ archived: boolean \}> \{/);
  });

  test("the steps outside the transaction became prepare, before, afterCommit and finish functions", () => {
    const x = read(join(dir, "extras.ts"));
    assert.match(
      x,
      /export async function beforeShipTrinket\(a: ActionContext\["a"\], req: ShipRequest\)/,
    );
    assert.match(x, /export async function afterCommitShipTrinket\(/);
    assert.match(x, /export async function finishShipTrinket\(/);
    assert.match(x, /export async function finishTrinketSummary\(/);
    // the types the declaration names are exported
    assert.match(x, /export interface ShipRequest/);
    assert.match(read(join(dir, "endpoints.ts")), /export interface CreateTrinketRequest/);
    // a request pattern becomes a `const { id } = req;` line
    assert.match(
      read(join(dir, "endpoints.ts")),
      /export function prepareGetTrinket\(req: \{ id: string \}\) \{\s+const \{ id \} = req;/,
    );
  });

  test("the imports only the wrapper code used are gone, the others stay", () => {
    const e = read(join(dir, "endpoints.ts"));
    // no hand endpoint of the folder records an audit line any more: the import is gone from both files
    assert.doesNotMatch(e, /recordAudit/);
    assert.doesNotMatch(read(join(dir, "extras.ts")), /recordAudit/);
    // guard, idempotent and tenantCaller are still used by hand endpoints (moveTrinket), so they stay
    assert.match(e, /import \{ coded, guard \} from "\.\.\/\.\.\/lib\/errors";/);
    assert.match(
      e,
      /import \{ idempotencyActor, idempotent \} from "\.\.\/\.\.\/lib\/idempotency";/,
    );
    assert.match(e, /import \{ caller, requirePermission, tenantCaller \} from/);
    const x = read(join(dir, "extras.ts"));
    assert.match(x, /import \{ api, type Header \} from "encore\.dev\/api"/); // tokenTrinket is still an api()
    assert.match(x, /import \{ can, requirePermission, tenantCaller \} from/);
  });

  test("importers of a moved name are re-pointed, in the folder and outside it", () => {
    assert.match(
      read(join(dir, "usage.ts")),
      /import \{ createTrinket, trinketSummary \} from "\.\/api";\nimport \{ moveTrinket \} from "\.\/endpoints";/,
    );
    assert.equal(
      read(join(root, "services/platform/other/uses.ts")),
      'import { trinketSummary } from "../trinkets/api";\n\nexport const summaryOf = trinketSummary;\n',
    );
    assert.ok(r.importersChanged.includes("services/platform/other/uses.ts"));
  });

  test("every file the codemod wrote parses", () => {
    const now = snapshot(root);
    for (const [f, text] of Object.entries(now)) {
      if (!f.endsWith(".ts") || tree[f] === text) continue;
      const sf = ts.createSourceFile(f, text, ts.ScriptTarget.Latest, true);
      assert.deepEqual(sf.parseDiagnostics ?? [], [], f);
    }
  });

  test("a second run changes nothing: the service is already declared", () => {
    const now = snapshot(root);
    const again = convertService({ root, id: ID, ts, write: true });
    assert.equal(again.status, "declared");
    assert.deepEqual(snapshot(root), now);
  });
});

describe("deterministic", () => {
  test("two copies give byte-identical files", () => {
    const a = copy();
    const b = copy();
    convertService({ root: a, id: ID, ts, write: true });
    convertService({ root: b, id: ID, ts, write: true });
    assert.deepEqual(snapshot(a), snapshot(b));
  });

  test("the plan is the same on every run", () => {
    const a = planText(convertService({ root: copy(), id: ID, ts }));
    const b = planText(convertService({ root: copy(), id: ID, ts }));
    assert.equal(a, b);
  });
});

describe("what keeps an endpoint, or the whole service, by hand", () => {
  test("a cache.ts that is not the standard keyspace takes the writes back: service-cache", () => {
    const root = copy();
    const f = join(svc(root), "cache.ts");
    writeFileSync(f, `${read(f)}\nexport const other = 1;\n`);
    const r = convertService({ root, id: ID, ts });
    const e = byName(r);
    assert.equal(e.createTrinket.status, "hand");
    assert.equal(e.createTrinket.reason.id, "service-cache");
    assert.equal(e.listTrinkets.status, "declared");
    assert.equal(r.status, "ready");
  });

  test("an audit-publish.ts with another export takes the audited writes back, not the audit-null write", () => {
    const root = copy();
    const f = join(svc(root), "audit-publish.ts");
    writeFileSync(f, `${read(f)}\nexport const SYSTEM = 1;\n`);
    const e = byName(convertService({ root, id: ID, ts }));
    assert.equal(e.createTrinket.reason.id, "service-audit");
    assert.equal(e.archiveTrinket.status, "declared");
  });

  test("a db.ts that is not the standard file takes every endpoint back", () => {
    const root = copy();
    const f = join(svc(root), "db.ts");
    writeFileSync(f, `${read(f)}\nexport const other = SQLDatabase.named("tenancy");\n`);
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "nothing");
    assert.ok(
      r.endpoints
        .filter((e) => e.status === "hand")
        .every((e) =>
          [
            "service-db",
            "internal",
            "raw",
            "multi-tx",
            "session-caller",
            "write-not-action",
            "idem-key-body",
          ].includes(e.reason.id),
        ),
    );
    assert.equal(byName(r).listTrinkets.reason.id, "service-db");
  });

  test("a middleware the generator does not know blocks the service", () => {
    const root = copy();
    const f = join(svc(root), "encore.service.ts");
    writeFileSync(f, read(f).replace("principalGuard,", "principalGuard,\n    mysteryGuard,"));
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "blocked");
    assert.match(r.blockers.join("\n"), /mysteryGuard/);
  });

  test("the generator's refusal drops one endpoint back to hand with its message", () => {
    const root = copy();
    const f = join(svc(root), "extras.ts");
    // a request interface that extends another type: G1 refuses a named request it cannot read in full
    writeFileSync(
      f,
      read(f)
        .replace(
          "interface ShipRequest {",
          "interface ShipBase {\n  id: string;\n}\n\ninterface ShipRequest extends ShipBase {",
        )
        .replace("  id: string;\n}\n\ninterface TokenRequest", "}\n\ninterface TokenRequest"),
    );
    const r = convertService({ root, id: ID, ts });
    const e = byName(r);
    assert.equal(e.shipTrinket.status, "hand");
    assert.match(e.shipTrinket.reason.id, /^generator-/);
    assert.match(e.shipTrinket.reason.text, /extends another type/);
    assert.equal(e.listTrinkets.status, "declared");
  });

  test("a service that already has a declaration is left alone", () => {
    const root = copy();
    convertService({ root, id: ID, ts, write: true });
    assert.equal(convertService({ root, id: ID, ts }).status, "declared");
  });

  test("a folder with no encore.service.ts is not a service", () => {
    const root = copy();
    assert.equal(convertService({ root, id: "platform/other", ts }).status, "not-a-service");
  });

  test("an api.ts that is imported as a namespace blocks the move", () => {
    const root = copy();
    writeFileSync(
      join(root, "services/platform/other/uses.ts"),
      'import * as t from "../trinkets/api";\n\nexport const x = t;\n',
    );
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "blocked");
    assert.match(r.blockers.join("\n"), /namespace import/);
  });

  test("endpoints.ts already there stops the move of api.ts", () => {
    const root = copy();
    writeFileSync(join(svc(root), "endpoints.ts"), "export const x = 1;\n");
    const r = convertService({ root, id: ID, ts });
    assert.equal(r.status, "blocked");
    assert.match(r.blockers.join("\n"), /endpoints\.ts already exists/);
  });
});

describe("meta.sensitive is decided from the field classes", () => {
  // docs/privacy/field-classes.json is written into a scratch copy: TrinketRow holds a special field,
  // DrawerRow none. drawers.ts adds endpoints that touch a drawer only, touch a trinket through a helper,
  // and touch something the codemod cannot name.
  const FIELD_CLASSES = {
    version: 1,
    services: {
      [ID]: {
        entities: {
          TrinketRow: { fields: { id: "internal", name: "internal", notes: "special" } },
          DrawerRow: { fields: { id: "internal" } },
        },
      },
    },
  };
  const DRAWERS = `import { withTenant } from "@academorix/db";
import { api } from "encore.dev/api";

import { requirePermission, tenantCaller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { DrawerRow, TrinketRow } from "./entities";
import { getOrm } from "./orm";
import { dynamicLookup } from "../../lib/elsewhere";

const trinketCount = async (em: { count: (e: unknown, w: unknown) => Promise<number> }) =>
  em.count(TrinketRow, {});

/** Every drawer. */
export const listDrawers = api(
  { expose: true, auth: true, method: "GET", path: "/drawers" },
  async (): Promise<{ items: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      return withTenant(await getOrm(), a, async (em) => {
        const rows = await em.find(DrawerRow, {});
        return { items: rows.map((r) => (r as unknown as { id: string }).id) };
      });
    }),
);

/** How many trinkets: the trinket is only named in a helper. */
export const countViaHelper = api(
  { expose: true, auth: true, method: "GET", path: "/drawers/count" },
  async (): Promise<{ items: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      return withTenant(await getOrm(), a, async (em) => {
        const n = await trinketCount(em as never);
        return { items: [String(n)] };
      });
    }),
);

/** The entity is a value the codemod cannot name. */
export const drawerOfKind = api(
  { expose: true, auth: true, method: "GET", path: "/drawers/kind" },
  async (): Promise<{ items: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      return withTenant(await getOrm(), a, async (em) => {
        const which = DrawerRow as unknown;
        const rows = await em.find(which as never, {});
        return { items: rows.map(() => "x") };
      });
    }),
);

/** The transaction goes to a function of another package. */
export const drawerElsewhere = api(
  { expose: true, auth: true, method: "GET", path: "/drawers/elsewhere" },
  async (): Promise<{ items: string[] }> =>
    guard(async () => {
      const a = tenantCaller();
      requirePermission(a, "structure.view", null);
      return withTenant(await getOrm(), a, async (em) => {
        await em.find(DrawerRow, {});
        await dynamicLookup(em);
        return { items: [] };
      });
    }),
);

/** The api() options say sensitive. */
export const drawerSecret = api(
  { expose: true, auth: true, method: "GET", path: "/drawers/secret", sensitive: true } as never,
  async (): Promise<{ items: string[] }> => ({ items: [] }),
);
`;
  const prepare = (withClasses = true) => {
    const root = copy();
    if (withClasses) {
      mkdirSync(join(root, "docs/privacy"), { recursive: true });
      writeFileSync(join(root, "docs/privacy/field-classes.json"), JSON.stringify(FIELD_CLASSES));
    }
    writeFileSync(join(svc(root), "drawers.ts"), DRAWERS);
    return root;
  };

  test("an endpoint that touches an entity with a special field is sensitive, and says which field", () => {
    const e = byName(convertService({ root: prepare(), id: ID, ts }));
    for (const n of ["listTrinkets", "getTrinket", "createTrinket", "archiveTrinket"]) {
      assert.equal(e[n].status, "declared", n);
      assert.equal(e[n].sensitive, true, n);
      assert.equal(e[n].sensitiveReason, "sensitive: special field TrinketRow.notes", n);
    }
  });

  test("an endpoint that touches only entities without a special field is not sensitive", () => {
    const e = byName(convertService({ root: prepare(), id: ID, ts }));
    assert.equal(e.listDrawers.status, "declared");
    assert.equal(e.listDrawers.sensitive, false);
    assert.equal(e.listDrawers.sensitiveReason, "not sensitive");
  });

  test("an entity named only in a helper the handler calls still counts", () => {
    const e = byName(convertService({ root: prepare(), id: ID, ts }));
    assert.equal(e.countViaHelper.sensitive, true);
    assert.equal(e.countViaHelper.sensitiveReason, "sensitive: special field TrinketRow.notes");
  });

  test("an endpoint whose touch the codemod cannot read is sensitive (unsure means true)", () => {
    const e = byName(convertService({ root: prepare(), id: ID, ts }));
    assert.equal(e.drawerOfKind.sensitive, true);
    assert.match(e.drawerOfKind.sensitiveReason, /^sensitive: unknown touch \(.*names no entity/);
    assert.equal(e.drawerElsewhere.sensitive, true);
    assert.match(e.drawerElsewhere.sensitiveReason, /dynamicLookup\(\) gets the transaction/);
  });

  test("an api() option `sensitive: true` is still refused, and the plan says it is sensitive", () => {
    const e = byName(convertService({ root: prepare(), id: ID, ts }));
    assert.equal(e.drawerSecret.status, "hand");
    assert.equal(e.drawerSecret.reason.id, "http-option");
    assert.equal(e.drawerSecret.sensitive, true);
    assert.equal(e.drawerSecret.sensitiveReason, "sensitive: api() option sensitive: true");
  });

  test("a service with no special field (or no field-classes file) marks nothing sensitive", () => {
    const e = byName(convertService({ root: prepare(false), id: ID, ts }));
    for (const n of ["listTrinkets", "listDrawers", "drawerOfKind", "countViaHelper"]) {
      assert.equal(e[n].sensitive, false, n);
      assert.equal(e[n].sensitiveReason, "not sensitive", n);
    }
    const root = prepare();
    const noSpecial = JSON.parse(JSON.stringify(FIELD_CLASSES));
    noSpecial.services[ID].entities.TrinketRow.fields.notes = "personal";
    writeFileSync(join(root, "docs/privacy/field-classes.json"), JSON.stringify(noSpecial));
    const r = byName(convertService({ root, id: ID, ts }));
    assert.equal(r.listTrinkets.sensitive, false);
  });

  test("the plan text prints the decision and its reason per endpoint", () => {
    const text = planText(convertService({ root: prepare(), id: ID, ts }));
    assert.match(text, /listTrinkets +declared .*sensitive: special field TrinketRow\.notes/);
    assert.match(text, /listDrawers +declared .*  not sensitive/);
    assert.match(text, /drawerOfKind +declared .*sensitive: unknown touch/);
    assert.match(text, /drawerSecret +hand .*sensitive: api\(\) option sensitive: true/);
  });

  test("--apply writes the decided value into meta, and the folder still passes the generator", () => {
    const root = prepare();
    const r = convertService({ root, id: ID, ts, write: true });
    assert.equal(r.status, "applied", r.blockers.join("\n"));
    const dir = svc(root);
    assert.match(read(join(dir, "queries/list-trinkets.query.ts")), /sensitive: true/);
    assert.match(read(join(dir, "queries/list-drawers.query.ts")), /sensitive: false/);
    const g = generate({ root, id: ID, ts, legacy: false });
    assert.deepEqual(g.findings, []);
    assert.deepEqual(checkFolder({ root, id: ID, generated: g }), []);
  });

  test("--markdown counts the declared endpoints marked sensitive", () => {
    const md = markdown([convertService({ root: prepare(), id: ID, ts })]);
    assert.match(md, /\| platform\/trinkets \| ready \|.* \| \d+ \|\n$/);
    const n = Number(md.trim().split("\n").pop().split("|").at(-2));
    assert.ok(n >= 6, `sensitive count ${n}`);
  });
});

describe("meta.risk carries the hand row's risk from the catalogue", () => {
  const SRC = "services/platform/trinkets/api.ts";
  /** A copy of the fixture with docs/api/actions.json holding the given hand rows `{ name: risk | null }`. */
  function withCatalogue(rows, extra = []) {
    const root = copy();
    mkdirSync(join(root, "docs/api"), { recursive: true });
    const actions = Object.entries(rows).map(([name, risk]) => ({
      key: `trinkets.${name}`,
      service: "trinkets",
      name,
      risk,
      source: SRC,
    }));
    writeFileSync(
      join(root, "docs/api/actions.json"),
      JSON.stringify({ actions: [...actions, ...extra] }),
    );
    return root;
  }

  test("with no catalogue the level is the permission-risk table's (L1 for an action, L0 for a query when it has none)", () => {
    const e = byName(convertService({ root: copy(), id: ID, ts }));
    assert.equal(e.listTrinkets.risk, "L0");
    assert.equal(e.listTrinkets.riskFrom, "table");
    assert.equal(e.createTrinket.risk, "L2");
    assert.equal(e.createTrinket.riskFrom, "table");
  });

  test("a hand row with a different risk wins over the table", () => {
    // two permissions in a hand body: the catalogue takes the highest, the codemod hoists only one
    const root = withCatalogue({ listTrinkets: "L3", createTrinket: "L0" });
    const e = byName(convertService({ root, id: ID, ts }));
    assert.equal(e.listTrinkets.risk, "L3");
    assert.equal(e.listTrinkets.riskFrom, "catalogue");
    assert.equal(e.createTrinket.risk, "L0");
    assert.equal(e.createTrinket.riskFrom, "catalogue");
  });

  test("a row with no risk, a missing row and another service's row keep the table's level", () => {
    const other = {
      key: "other.getTrinket",
      service: "other",
      name: "getTrinket",
      risk: "L4",
      source: "services/platform/other/api.ts",
    };
    const root = withCatalogue({ listTrinkets: null, renameTrinket: "L4" }, [other]);
    const e = byName(convertService({ root, id: ID, ts }));
    assert.equal(e.listTrinkets.risk, "L0");
    assert.equal(e.listTrinkets.riskFrom, "table");
    assert.equal(e.getTrinket.risk, "L0");
    assert.equal(e.getTrinket.riskFrom, "table");
    assert.equal(e.renameTrinket.risk, "L4");
  });

  test("a hand row whose risk is unknown (L4 for want of a level, ACA-2720) keeps the table's level", () => {
    const unknown = (name) => ({
      key: `trinkets.${name}`,
      service: "trinkets",
      name,
      risk: "L4",
      riskSource: "unknown",
      source: SRC,
    });
    const readRow = { ...unknown("createTrinket"), risk: "L3", riskSource: "permission" };
    const root = withCatalogue({}, [unknown("listTrinkets"), readRow]);
    const e = byName(convertService({ root, id: ID, ts }));
    assert.equal(e.listTrinkets.risk, "L0");
    assert.equal(e.listTrinkets.riskFrom, "table");
    // a read risk still wins over the table
    assert.equal(e.createTrinket.risk, "L3");
    assert.equal(e.createTrinket.riskFrom, "catalogue");
  });

  test("an unreadable catalogue is ignored", () => {
    const root = copy();
    mkdirSync(join(root, "docs/api"), { recursive: true });
    writeFileSync(join(root, "docs/api/actions.json"), "{ not json");
    assert.equal(byName(convertService({ root, id: ID, ts })).listTrinkets.riskFrom, "table");
  });

  test("the catalogue option stands in for the file", () => {
    const e = byName(convertService({ root: copy(), id: ID, ts, catalogue: { getTrinket: "L2" } }));
    assert.equal(e.getTrinket.risk, "L2");
  });

  test("--apply writes the hand row's risk into meta, and the folder still passes the generator", () => {
    const root = withCatalogue({ listTrinkets: "L3", createTrinket: "L0" });
    const r = convertService({ root, id: ID, ts, write: true });
    assert.equal(r.status, "applied", r.blockers.join("\n"));
    const dir = svc(root);
    assert.match(read(join(dir, "queries/list-trinkets.query.ts")), /risk: "L3"/);
    assert.match(read(join(dir, "actions/create-trinket.action.ts")), /risk: "L0"/);
    assert.match(read(join(dir, "queries/get-trinket.query.ts")), /risk: "L0"/);
    const g = generate({ root, id: ID, ts, legacy: false });
    assert.deepEqual(g.findings, []);
  });

  test("the plan text names the level and where it came from", () => {
    const text = planText(
      convertService({ root: withCatalogue({ listTrinkets: "L3" }), id: ID, ts }),
    );
    assert.match(text, /listTrinkets +declared .*risk L3 \(catalogue\)/);
    assert.match(text, /getTrinket +declared .*risk L0 \(table\)/);
  });
});

describe("the command line", () => {
  const run = (args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });

  test("the default is a dry run that prints the plan and writes nothing", () => {
    const root = copy();
    const untouched = snapshot(root);
    const p = run([ID, "--root", root]);
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /to-declaration: platform\/trinkets: ready, 8 declared, 6 hand/);
    assert.deepEqual(snapshot(root), untouched);
  });

  test("--apply writes, then the service reports as declared", () => {
    const root = copy();
    const p = run([ID, "--root", root, "--apply"]);
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /platform\/trinkets: applied/);
    assert.match(run([ID, "--root", root]).stdout, /platform\/trinkets: declared/);
  });

  test("--apply with --all, or with --dry-run, is refused", () => {
    assert.equal(run(["--all", "--apply", "--root", copy()]).status, 2);
    assert.equal(run([ID, "--apply", "--dry-run", "--root", copy()]).status, 2);
    assert.equal(run(["--root", copy()]).status, 2);
  });

  test("--check exits 1 while a service can still be converted", () => {
    const root = copy();
    assert.equal(run([ID, "--root", root, "--check"]).status, 1);
    run([ID, "--root", root, "--apply"]);
    assert.equal(run([ID, "--root", root, "--check"]).status, 0);
  });

  test("--markdown prints one table row per service", () => {
    const root = copy();
    const r = convertService({ root, id: ID, ts });
    const md = markdown([r]);
    assert.match(md, /\| platform\/trinkets \| ready \| 8 \| 6 \|/);
    assert.match(md, /\| 1 \/ 0 \| 0 \|\n$/);
  });
});

describe("services of the repository", () => {
  test("the list knows which services are declared", () => {
    // "Declared" is what is on disk, whichever services are converted on this branch (none yet on
    // the base; academy/structure and others on the lane branch).
    const list = listServices(repo);
    assert.ok(list.length > 20);
    for (const s of list)
      assert.equal(
        s.declared,
        existsSync(join(repo, "services", s.id, "service.declaration.ts")),
        `${s.id} declared`,
      );
  });

  test("the import index finds the importers of a module", () => {
    const idx = createImportIndex(base);
    const abs = join(base, "services/platform/trinkets/extras");
    assert.deepEqual(idx.importers(abs), [
      "services/platform/other/uses.ts",
      "services/platform/trinkets/usage.ts",
    ]);
  });
});
