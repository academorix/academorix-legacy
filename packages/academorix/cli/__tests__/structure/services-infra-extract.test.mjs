// node --test packages/academorix/cli/__tests__/structure/services-infra-extract.test.mjs (also in pnpm academorix test check)
import assert from "node:assert/strict";
import { test } from "node:test";

import { planInfraExtraction } from "../../src/core/structure/functions/services-infra-extract.function.mjs";
import { loadTypescript } from "../../src/core/structure/functions/services-resources.function.mjs";

const ts = loadTypescript();
const SVC = "/repo/services/a/b";
const JOBS = `${SVC}/src/modules/m/actions/jobs.ts`;
const BUCKETS = `${SVC}/src/modules/m/services/bucket.ts`;
const USER = `${SVC}/src/modules/m/actions/upload.ts`;

const FILES = new Map([
  [
    JOBS,
    `import { api } from "encore.dev/api";
import { secret } from "encore.dev/config";
import { CronJob } from "encore.dev/cron";
import { helper } from "../services/helper";

const signingKey = secret("SigningKey");
const EVERY = "1h";

export const sweep = api({ method: "POST", path: "/x" }, async () => {
  helper(signingKey());
});

/** Runs the sweep every hour. */
export const _sweep = new CronJob("a-sweep", { title: "sweep", every: EVERY, endpoint: sweep });
`,
  ],
  [
    BUCKETS,
    `import { Bucket } from "encore.dev/storage/objects";

export const careFiles = new Bucket("care-files", { public: false, versioned: false });

export const keyOf = (id: string) => \`care/\${id}\`;
`,
  ],
  [
    USER,
    `import { careFiles } from "../services/bucket";

export const put = () => careFiles.name;
`,
  ],
  [`${SVC}/src/modules/m/services/helper.ts`, `export const helper = (s: string) => s;\n`],
  [
    `${SVC}/src/modules/m/__tests__/jobs.test.ts`,
    `import { secret } from "encore.dev/config";\nconst k = secret("NotMoved");\n`,
  ],
]);

const run = (files = FILES) => planInfraExtraction(ts, SVC, files);

test("cron jobs, buckets and secrets move to src/infra; the old place keeps what others read", () => {
  const { edits, moved } = run();
  assert.deepEqual(
    moved.map((m) => `${m.kind}:${m.name}`),
    ["secret:signingKey", "cron:_sweep", "bucket:careFiles"],
  );
  const jobs = edits.get(JOBS);
  assert.doesNotMatch(jobs, /CronJob|new Bucket|secret\(/);
  assert.match(jobs, /import \{ signingKey \} from "\.\.\/\.\.\/\.\.\/infra\/secrets";/);
  assert.match(jobs, /export const EVERY = "1h";/);
  assert.doesNotMatch(jobs, /import \{ secret \}/);

  const cron = edits.get(`${SVC}/src/infra/cron.ts`);
  assert.match(cron, /import \{ CronJob \} from "encore\.dev\/cron";/);
  assert.match(cron, /import \{ EVERY, sweep \} from "\.\.\/modules\/m\/actions\/jobs";/);
  assert.match(
    cron,
    /\/\*\* Runs the sweep every hour\. \*\/\nexport const _sweep = new CronJob\("a-sweep"/,
  );

  const secrets = edits.get(`${SVC}/src/infra/secrets.ts`);
  assert.match(secrets, /import \{ secret \} from "encore\.dev\/config";/);
  assert.match(secrets, /export const signingKey = secret\("SigningKey"\);/);
  assert.doesNotMatch(secrets, /NotMoved/);

  const buckets = edits.get(`${SVC}/src/infra/buckets.ts`);
  assert.match(buckets, /export const careFiles = new Bucket\("care-files"/);
  // another file imports careFiles from the old place: it stays readable there
  const old = edits.get(BUCKETS);
  assert.match(old, /export \{ careFiles \} from "\.\.\/\.\.\/\.\.\/infra\/buckets";/);
  assert.match(old, /export const keyOf/);
  assert.doesNotMatch(old, /import \{ Bucket \}/);
  // the test file is not touched
  assert.ok(!edits.has(`${SVC}/src/modules/m/__tests__/jobs.test.ts`));
});

test("a second run changes nothing", () => {
  const first = run();
  const files = new Map(FILES);
  for (const [p, t] of first.edits) files.set(p, t);
  const again = run(files);
  assert.deepEqual(again.moved, []);
  assert.equal(again.edits.size, 0);
});

test("a secret read in two files is declared once", () => {
  const other = `${SVC}/src/modules/m/services/other.ts`;
  const files = new Map(FILES);
  files.set(
    other,
    `import { secret } from "encore.dev/config";\nconst key = secret("SigningKey");\nexport const read = () => key();\n`,
  );
  const { edits, moved } = run(files);
  assert.equal(moved.filter((m) => m.kind === "secret").length, 1);
  const secrets = edits.get(`${SVC}/src/infra/secrets.ts`);
  assert.equal((secrets.match(/secret\("SigningKey"\)/g) ?? []).length, 1);
  // the second file imports the one declaration under its own local name
  assert.match(
    edits.get(other),
    /import \{ signingKey as key \} from "\.\.\/\.\.\/\.\.\/infra\/secrets";/,
  );
});

test("an existing infra file is extended, not replaced", () => {
  const files = new Map(FILES);
  files.set(
    `${SVC}/src/infra/cron.ts`,
    `// Cron jobs of this service.\nimport { CronJob } from "encore.dev/cron";\nimport { tick } from "../modules/m/actions/tick";\n\nexport const _tick = new CronJob("a-tick", { title: "tick", every: "5m", endpoint: tick });\n`,
  );
  const cron = run(files).edits.get(`${SVC}/src/infra/cron.ts`);
  assert.match(cron, /^\/\/ Cron jobs of this service\./);
  assert.match(cron, /_tick = new CronJob\("a-tick"/);
  assert.match(cron, /_sweep = new CronJob\("a-sweep"/);
  assert.equal((cron.match(/from "encore\.dev\/cron"/g) ?? []).length, 1);
});

test("the service file at the root hands its secret to src/infra too", () => {
  const root = `${SVC}/encore.service.ts`;
  const files = new Map(FILES);
  files.set(
    root,
    `import { secret } from "encore.dev/config";
import { Service } from "encore.dev/service";
import { registerEdgeProof } from "#lib/rate-limit";

const edgeWorkerSharedSecret = secret("EdgeWorkerSharedSecret");
registerEdgeProof(() => edgeWorkerSharedSecret());

export default new Service("b", { middlewares: [] });
`,
  );
  const { edits } = run(files);
  const service = edits.get(root);
  assert.doesNotMatch(service, /secret\(|import \{ secret \}/);
  assert.match(service, /import \{ edgeWorkerSharedSecret \} from "\.\/src\/infra\/secrets";/);
  assert.match(service, /registerEdgeProof\(\(\) => edgeWorkerSharedSecret\(\)\);/);
  assert.match(
    edits.get(`${SVC}/src/infra/secrets.ts`),
    /export const edgeWorkerSharedSecret = secret\("EdgeWorkerSharedSecret"\);/,
  );
});
