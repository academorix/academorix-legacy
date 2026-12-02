// node --test packages/academorix/cli/__tests__/structure/messaging-facts.test.mjs  (part of pnpm repo:check:test)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import { createMessagingReader } from "../../src/core/structure/functions/messaging-facts.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../../../../..");
const ts = loadTypeScript(root);

/** A reader over in-memory files under /repo. */
function readerOf(files) {
  return createMessagingReader(ts, { root: "/repo", read: (p) => files[p] });
}

const HEADER = `import { api } from "encore.dev/api";\n`;

test("a handler that calls the Messages client directly is a send", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import { messaging, scheduling } from "~encore/clients";
export const share = api({ method: "POST" }, async () => {
  await scheduling.get({});
  return messaging.startThread({ body: "hi" });
});
export const list = api({ method: "GET" }, async () => scheduling.get({}));
`,
  });
  assert.equal(sends("services/x/a.ts:3"), true);
  assert.equal(sends("services/x/a.ts:7"), false);
});

test("it follows local and relatively imported functions, and a renamed or namespace client", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import { notifyCoaches } from "./helpers";
async function core() { return notifyCoaches(); }
export const viaHelper = api({ method: "POST" }, async () => core());
`,
    "/repo/services/x/helpers.ts": `import { messaging as m } from "~encore/clients";
export async function notifyCoaches() { return m.startGroup({}); }
`,
    "/repo/services/x/b.ts": `${HEADER}import * as clients from "~encore/clients";
export const viaNamespace = api({ method: "POST" }, async () => clients.messaging.startThread({}));
`,
  });
  assert.equal(sends("services/x/a.ts:4"), true);
  assert.equal(sends("services/x/b.ts:3"), true);
});

test("a member name or a type-only import is no send; an unreadable source counts as one", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import type { messaging } from "~encore/clients";
const cfg = { messaging: true };
export const read = api({ method: "GET" }, async () => ({ on: cfg.messaging }));
`,
  });
  assert.equal(sends("services/x/a.ts:4"), false);
  // Fail closed: no such file, no api(...) call on the line, no line at all.
  assert.equal(sends("services/x/missing.ts:3"), true);
  assert.equal(sends("services/x/a.ts:2"), true);
  assert.equal(sends(""), true);
});

test("the real studio plan send reaches Messages (the ACA-2721 verify's D3)", () => {
  const file = "services/studio/studio/src/modules/studio/actions/plan-staff.action.ts";
  const text = existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
  const line = text
    .split("\n")
    .findIndex((l) => l.includes("export const sendStudioPlanToCoaches"));
  assert.ok(line >= 0, "sendStudioPlanToCoaches is declared");
  const sends = createMessagingReader(ts, { root });
  assert.equal(sends(`${file}:${line + 1}`), true);
});
