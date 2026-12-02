// Academorix file contract:
// Purpose: proves `academorix check encore-reexports` catches every way an Encore resource can be re-exported (the
//          ACA-2958 C1 bucket no-op: files' bucket.service.ts re-exported careFiles / brandAssets), lets direct imports
//          and type re-exports through, and that the repository has none.
// Boundary: writes scratch trees under the OS temp folder; reads services/ of the repository.
// Runtime: node
// Governing contract: packages/academorix/cli/src/core/scripts/check/check-encore-reexports.script.mjs
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { parseSource, scan } from "../../src/core/scripts/check/check-encore-reexports.script.mjs";

const BUCKETS = [
  `import { Bucket } from "encore.dev/storage/objects";`,
  `export const careFiles = new Bucket("care-files", { public: false });`,
  `export const brandAssets = new Bucket("brand-assets", { public: true });`,
].join("\n");

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "encore-reexports-"));
  for (const [rel, body] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  }
  return root;
}

const found = (root, opts) =>
  scan(root, opts).map((f) => `${f.file}:${f.line} ${f.kind} ${f.name}`);

test("parses every kind of Encore resource declaration, including aliased constructors", () => {
  const src = [
    `import { Bucket as B } from "encore.dev/storage/objects";`,
    `import { Topic } from "encore.dev/pubsub";`,
    `import { SQLDatabase } from "encore.dev/storage/sqldb";`,
    `import { CacheCluster, StringKeyspace } from "encore.dev/storage/cache";`,
    `import { secret } from "encore.dev/config";`,
    `export const files = new B("files");`,
    `export const changed = new Topic<Changed>("changed", { deliveryGuarantee: "at-least-once" });`,
    `export const db = new SQLDatabase("x", { migrations: "./migrations" });`,
    `export const other = SQLDatabase.named("other");`,
    `export const cluster = new CacheCluster("c");`,
    `export const keys = new StringKeyspace<{ k: string }>(cluster, { keyPattern: "k/:k" });`,
    `export const apiKey = secret("ApiKey");`,
    `export const notOne = new Map();`,
  ].join("\n");
  assert.deepEqual(
    [...parseSource(src).declared].map(([n, d]) => `${n}:${d.kind}`),
    [
      "files:Bucket",
      "changed:Topic",
      "db:SQLDatabase",
      "other:SQLDatabase",
      "cluster:CacheCluster",
      "keys:StringKeyspace",
      "apiKey:secret",
    ],
  );
});

test("flags the ACA-2958 C1 shape: a service file re-exporting the infra buckets", () => {
  const root = tree({
    "services/platform/files/src/infra/buckets.ts": BUCKETS,
    "services/platform/files/src/modules/files/services/bucket.service.ts": [
      `import { appMeta } from "encore.dev";`,
      `export { careFiles, brandAssets } from "../../../infra/buckets";`,
      `export const variantKey = (k: string) => k;`,
    ].join("\n"),
  });
  assert.deepEqual(found(root), [
    "services/platform/files/src/modules/files/services/bucket.service.ts:2 Bucket careFiles",
    "services/platform/files/src/modules/files/services/bucket.service.ts:2 Bucket brandAssets",
  ]);
  assert.equal(scan(root)[0].declaredIn, path.join("services/platform/files/src/infra/buckets.ts"));
});

test("flags renamed, star, local and chained re-exports of every resource kind", () => {
  const root = tree({
    "services/a/src/infra/buckets.ts": BUCKETS,
    "services/a/src/infra/topics.ts": `import { Topic } from "encore.dev/pubsub";\nexport const t = new Topic("t", {});`,
    "services/a/src/infra/secrets.ts": `import { secret } from "encore.dev/config";\nexport const key = secret("Key");`,
    "services/a/src/infra/cache.ts": `import { CacheCluster } from "encore.dev/storage/cache";\nexport const c = new CacheCluster("c");`,
    "services/a/src/database/database.ts": `import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("a", { migrations: "./migrations" });`,
    "services/a/src/renamed.ts": `export { careFiles as files } from "./infra/buckets";`,
    "services/a/src/star.ts": `export * from "./infra/topics";`,
    "services/a/src/local.ts": `import { key } from "./infra/secrets";\nexport { key };`,
    "services/a/src/cache.ts": `export { c } from "./infra/cache/";`,
    "services/a/src/infra/database.ts": `export { db } from "../database/database";`,
    "services/a/src/chain.ts": `export { db } from "./infra/database";`,
  });
  assert.deepEqual(found(root).sort(), [
    "services/a/src/cache.ts:1 CacheCluster c",
    "services/a/src/chain.ts:1 SQLDatabase db",
    "services/a/src/infra/database.ts:1 SQLDatabase db",
    "services/a/src/local.ts:2 secret key",
    "services/a/src/renamed.ts:1 Bucket files",
    "services/a/src/star.ts:1 Topic t",
  ]);
});

test("lets direct imports, type re-exports, plain values and non-Encore classes through", () => {
  const root = tree({
    "services/a/src/infra/buckets.ts": BUCKETS,
    "services/a/src/user.ts": `import { careFiles } from "./infra/buckets";\nexport const n = () => careFiles.name;`,
    "services/a/src/types.ts": `export type { careFiles } from "./infra/buckets";\nexport { type brandAssets } from "./infra/buckets";`,
    "services/a/src/helpers.ts": `export const variantKey = (k: string) => k;`,
    "services/a/src/reexport-helpers.ts": `export { variantKey } from "./helpers";\nexport * from "./helpers";`,
    "services/a/src/own-bucket.ts": `class Bucket { constructor(_n: string) {} }\nexport const fake = new Bucket("x");`,
    "services/a/src/reexport-own.ts": `export { fake } from "./own-bucket";`,
    "services/a/src/commented.ts": `// export { careFiles } from "./infra/buckets";\n/* export { brandAssets } from "./infra/buckets"; */`,
    "services/node_modules/x/index.ts": `export { careFiles } from "../../a/src/infra/buckets";`,
  });
  assert.deepEqual(found(root), []);
});

test("an allowed path is skipped, nothing else", () => {
  const root = tree({
    "services/a/src/infra/buckets.ts": BUCKETS,
    "services/a/src/one.ts": `export { careFiles } from "./infra/buckets";`,
    "services/a/src/two.ts": `export { careFiles } from "./infra/buckets";`,
  });
  assert.deepEqual(found(root, { allowed: ["services/*/src/one.ts"] }), [
    "services/a/src/two.ts:1 Bucket careFiles",
  ]);
});

test("the default allow list covers only the one-hop infra/database.ts of a service", () => {
  const root = tree({
    "services/a/b/src/database/database.ts": `import { SQLDatabase } from "encore.dev/storage/sqldb";\nexport const db = new SQLDatabase("b", { migrations: "./migrations" });`,
    "services/a/b/src/infra/database.ts": `export { db } from "../database/database";`,
    "services/a/b/src/modules/m/services/db.service.ts": `export { db } from "../../../infra/database";`,
    "services/a/b/src/infra/buckets.ts": BUCKETS,
    "services/a/b/src/infra/database-and-bucket.ts": `export { careFiles } from "./buckets";`,
  });
  assert.deepEqual(found(root).sort(), [
    "services/a/b/src/infra/database-and-bucket.ts:1 Bucket careFiles",
    "services/a/b/src/modules/m/services/db.service.ts:1 SQLDatabase db",
  ]);
});

test("the repository re-exports no Encore resource (files' buckets come straight from src/infra/buckets)", () => {
  const root = path.resolve(import.meta.dirname, "../../../../..");
  assert.deepEqual(scan(root), []);
});
