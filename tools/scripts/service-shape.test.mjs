// node --test tools/scripts/service-shape.test.mjs
//
// The report-only check `service-shape` (F10): hand-written stubs against what the generator would write.
// The hand-written services of the tests are scaffolded services with their declaration removed (their stubs
// are then exactly the template's), which is the cleanest "in shape" case; drift is made by editing a stub.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  CHECK_ID,
  STUBS,
  analyse,
  expectedFor,
  findServices,
  findingsOf,
  firstDifference,
  run,
  serviceNameOf,
  tokensOf,
} from "./checks/service-shape.mjs";
import { loadTypeScript } from "./lib/handler-facts.mjs";
import { buildService } from "./new-service.mjs";
import { writeAll } from "./lib/scaffold.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "../..");
const ts = loadTypeScript(repo);
const temps = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "service-shape-"));
  temps.push(d);
  return d;
};
after(() => {
  for (const d of temps) rmSync(d, { recursive: true, force: true });
});

/** A root with one declared service (`platform/gadgets`) and one hand-written copy (`platform/gizmos`). */
function world() {
  const root = tmp();
  writeAll(root, buildService({ id: "platform/gadgets", root, ts }).files);
  // the hand-written service: the same stubs, no declaration (a service the generator has not met)
  const gizmos = buildService({ id: "platform/gizmos", root, ts });
  writeAll(
    root,
    gizmos.files.filter(
      (f) => !f.path.endsWith("service.declaration.ts") && !f.path.includes("/queries/"),
    ),
  );
  return root;
}
const stub = (root, name) => join(root, "services/platform/gizmos", name);
const statusOf = (a, id = "platform/gizmos") =>
  Object.fromEntries(a.services.find((s) => s.id === id).stubs.map((x) => [x.name, x.status]));

describe("discovery", () => {
  test("a service is a folder with encore.service.ts; declared services are set aside, not compared", () => {
    const root = world();
    assert.deepEqual(findServices(root), ["platform/gadgets", "platform/gizmos"]);
    const a = analyse(root, ts);
    assert.deepEqual(a.generated, ["platform/gadgets"]);
    assert.deepEqual(
      a.services.map((s) => s.id),
      ["platform/gizmos"],
    );
  });

  test("a root with no services folder gives no findings but the summary", () => {
    const f = findingsOf(analyse(tmp(), ts));
    assert.deepEqual(
      f.map((x) => x.rule),
      ["summary"],
    );
  });
});

describe("in shape", () => {
  test("the template's own stubs match, token for token: no drift finding", () => {
    const root = world();
    const a = analyse(root, ts);
    assert.deepEqual(statusOf(a), Object.fromEntries(STUBS.map((n) => [n, "same"])));
    const f = findingsOf(a);
    assert.deepEqual(
      f.map((x) => x.rule),
      ["summary"],
    );
    assert.match(
      f[0].message,
      /1 hand-written services read: 1 in the template's shape, 0 with drift; 1 generated services skipped/,
    );
  });

  test("whitespace, comments and a trailing comma are not drift", () => {
    const root = world();
    const p = stub(root, "db.ts");
    const text = readFileSync(p, "utf8");
    writeFileSync(
      p,
      text
        .replace("{ migrations", "{\n    // where the migrations are\n    migrations")
        .replace('"./migrations" }', '"./migrations",\n  }')
        .concat("\n\n\n/* a note */\n"),
    );
    assert.equal(statusOf(analyse(root, ts))["db.ts"], "same");
  });
});

describe("drift", () => {
  test("an extra keyspace in cache.ts is reported with the first difference", () => {
    const root = world();
    const p = stub(root, "cache.ts");
    writeFileSync(
      p,
      `${readFileSync(p, "utf8")}\nexport const jobs = new StructKeyspace<IdempotencyKey, IdempotencyRecord>(cluster, {\n  keyPattern: "gizmos/jobs/:tenant/:job",\n  defaultExpiry: expireInHours(1),\n});\n`,
    );
    const a = analyse(root, ts);
    assert.equal(statusOf(a)["cache.ts"], "differs");
    const f = findingsOf(a);
    const drift = f.find((x) => x.rule === "stub-drift");
    assert.equal(drift.check, CHECK_ID);
    assert.equal(drift.path, "services/platform/gizmos");
    assert.equal(drift.severity, "info");
    assert.equal(drift.blocking, false);
    assert.match(
      drift.message,
      /^1 of 6 stubs differ from what gen-service would write: cache\.ts \(the file has /,
    );
    assert.match(drift.fix, /gen-service\.mjs platform\/gizmos/);
    assert.match(
      f.find((x) => x.rule === "summary").message,
      /0 in the template's shape, 1 with drift/,
    );
  });

  test("a changed idempotency window is read from the file, so only real differences count", () => {
    const root = world();
    const p = stub(root, "cache.ts");
    writeFileSync(p, readFileSync(p, "utf8").replace("expireInHours(24)", "expireInHours(48)"));
    assert.equal(statusOf(analyse(root, ts))["cache.ts"], "same");
  });

  test("a hand-written audit-publish.ts differs from the kit's recorders", () => {
    const root = world();
    writeFileSync(
      stub(root, "audit-publish.ts"),
      `import { auditRecorded } from "../audit/events";\nexport async function recordAudit(): Promise<void> {\n  await auditRecorded.publish({});\n}\n`,
    );
    assert.equal(statusOf(analyse(root, ts))["audit-publish.ts"], "differs");
  });

  test("an entities list that is a constant is not in the template's shape", () => {
    const root = world();
    writeFileSync(
      stub(root, "orm.ts"),
      `import { serviceOrm } from "@academorix/db";\nimport { db } from "./db";\nimport { ENTITIES } from "./entities";\nexport const getOrm = serviceOrm({\n  connectionString: () => db.connectionString,\n  entities: ENTITIES,\n});\n`,
    );
    const a = analyse(root, ts);
    assert.equal(statusOf(a)["orm.ts"], "unreadable");
    const drift = findingsOf(a).find((x) => x.rule === "stub-drift");
    assert.match(
      drift.message,
      /orm\.ts \(not in the template's shape: the entities are not a literal list/,
    );
  });

  test("a stub the service does not have is not reported; support-recorder drift is", () => {
    const root = world();
    unlinkSync(stub(root, "erasure.ts"));
    writeFileSync(stub(root, "support-recorder.ts"), "export const supportRecorder = {};\n");
    const s = statusOf(analyse(root, ts));
    assert.equal("erasure.ts" in s, false);
    assert.equal(s["support-recorder.ts"], "differs");
  });

  test("detail off: only the file names", () => {
    const root = world();
    writeFileSync(stub(root, "support-recorder.ts"), "export const supportRecorder = {};\n");
    const drift = findingsOf(analyse(root, ts), { detail: false }).find(
      (x) => x.rule === "stub-drift",
    );
    assert.match(drift.message, /: support-recorder\.ts\.$/);
  });
});

describe("the pieces", () => {
  test("tokensOf drops trivia and a comma before a closing bracket", () => {
    assert.deepEqual(tokensOf(ts, "f(a, b,);\n// x\n"), ["f", "(", "a", ",", "b", ")", ";"]);
    assert.deepEqual(tokensOf(ts, "f(a,b)"), ["f", "(", "a", ",", "b", ")"]);
    assert.deepEqual(tokensOf(ts, "const x = {a: 1,};"), [
      "const",
      "x",
      "=",
      "{",
      "a",
      ":",
      "1",
      "}",
      ";",
    ]);
  });

  test("firstDifference", () => {
    assert.equal(firstDifference(["a", "b"], ["a", "b"]), null);
    assert.match(
      firstDifference(["a", "b", "c"], ["a", "x", "c"]),
      /the file has `a b c` where the template has `a x c`/,
    );
    assert.match(
      firstDifference(["a"], ["a", "b"]),
      /the file has the end of the file where the template has `a b`/,
    );
  });

  test("serviceNameOf and expectedFor", () => {
    assert.equal(
      serviceNameOf('export default new Service("front-desk", {});', "academy/front-desk"),
      "front-desk",
    );
    assert.equal(serviceNameOf("", "academy/people"), "people");
    assert.deepEqual(
      Object.keys(expectedFor({ id: "a/b", stub: "db.ts", text: "nothing", serviceName: "b" })),
      ["unreadable"],
    );
    assert.deepEqual(
      Object.keys(
        expectedFor({
          id: "a/b",
          stub: "db.ts",
          text: 'export const db = new SQLDatabase("b", { migrations: "./migrations" });',
          serviceName: "b",
        }),
      ),
      ["expected"],
    );
  });

  test("run() is the repo-check adapter: a list of findings, none blocking, none above info", async () => {
    const f = await run({ root: world() });
    assert.ok(Array.isArray(f));
    assert.ok(
      f.every((x) => x.check === CHECK_ID && x.severity === "info" && x.blocking === false),
    );
  });
});

describe("this repository", () => {
  test("the declared services are skipped and every finding is info and non-blocking", () => {
    const a = analyse(repo, ts);
    for (const id of [
      "academy/structure",
      "platform/wallet",
      "platform/forms",
      "platform/onboarding",
      "platform/verification",
      "platform/ocr",
      "platform/person-registry",
    ])
      assert.ok(a.generated.includes(id), `${id} is declared, so it is skipped`);
    assert.ok(a.services.length > 0);
    assert.ok(a.services.every((s) => !a.generated.includes(s.id)));
    for (const f of findingsOf(a)) {
      assert.equal(f.severity, "info");
      assert.equal(f.blocking, false);
    }
  });
});
