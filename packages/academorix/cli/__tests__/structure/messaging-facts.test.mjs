// node --test packages/academorix/cli/__tests__/structure/messaging-facts.test.mjs  (part of pnpm repo:check:test)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { loadTypeScript } from "../../src/core/api/functions/handler-facts.function.mjs";
import {
  createMessagingReader,
  MAX_DEPTH,
} from "../../src/core/structure/functions/messaging-facts.mjs";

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

// ---- ACA-3041: handler-level, fail-closed --------------------------------------------------

/** The 1-based line of `export const <name>` in a real file, or -1. */
function lineOf(file, name) {
  const text = existsSync(join(root, file)) ? readFileSync(join(root, file), "utf8") : "";
  return text.split("\n").findIndex((l) => l.includes(`export const ${name} `)) + 1;
}

test("a file's imports don't make every handler in it a send: only the handler's own call graph", () => {
  // The batch-18 case: the action file gains a helper that sends; the endpoints that don't call it
  // stay tools.
  const sends = readerOf({
    "/repo/services/x/api.action.ts": `${HEADER}import { notifyStaff } from "./notify";
import { saveRow } from "./rows";
export const saveCategory = api({ method: "POST" }, async () => saveRow());
export const remind = api({ method: "POST" }, async () => notifyStaff());
`,
    "/repo/services/x/notify.ts": `import { messaging } from "~encore/clients";
export async function notifyStaff() { return messaging.startGroup({}); }
`,
    "/repo/services/x/rows.ts": `export async function saveRow() { return { ok: true }; }
`,
  });
  assert.deepEqual(sends.decide("services/x/api.action.ts:4"), { verdict: "none", reason: null });
  assert.equal(sends("services/x/api.action.ts:4"), false);
  assert.equal(sends.decide("services/x/api.action.ts:5").verdict, "send");
  assert.equal(sends("services/x/api.action.ts:5"), true);
});

test("an import it can't follow, a name its file doesn't declare, a computed import: undecided, refused", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import { gone } from "./missing";
import { absent } from "./helpers";
export const viaMissing = api({ method: "POST" }, async () => gone());
export const viaAbsent = api({ method: "POST" }, async () => absent());
export const viaComputed = api({ method: "POST" }, async (req: { p: string }) => import(req.p));
export const viaMissingDynamic = api({ method: "POST" }, async () => import("./nowhere"));
`,
    "/repo/services/x/helpers.ts": `export function ok() { return 1; }
`,
  });
  for (const line of [4, 5, 6, 7]) {
    assert.equal(sends.decide(`services/x/a.ts:${line}`).verdict, "undecided", `line ${line}`);
    assert.equal(sends(`services/x/a.ts:${line}`), true, `line ${line}`);
  }
  assert.match(sends.decide("services/x/a.ts:4").reason, /can't resolve \.\/missing/);
  assert.match(sends.decide("services/x/a.ts:5").reason, /absent is not declared/);
  assert.match(sends.decide("services/x/a.ts:6").reason, /computed path/);
});

test("a module used whole (a dynamic import, a namespace passed on) is read whole", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import * as h from "./helpers";
import * as s from "./sender";
export const quietDynamic = api({ method: "POST" }, async () => (await import("./helpers")).ok());
export const loudDynamic = api({ method: "POST" }, async () => (await import("./sender")).other());
export const quietNamespace = api({ method: "POST" }, async () => Object.values(h));
export const loudNamespace = api({ method: "POST" }, async () => Object.values(s));
export const member = api({ method: "POST" }, async () => h.ok());
`,
    "/repo/services/x/helpers.ts": `export function ok() { return 1; }
`,
    "/repo/services/x/sender.ts": `import { messaging } from "~encore/clients";
export function other() { return 1; }
export function tell() { return messaging.startThread({}); }
`,
  });
  assert.equal(sends.decide("services/x/a.ts:4").verdict, "none");
  // Read whole: `tell` sends even though the handler calls `other`.
  assert.equal(sends.decide("services/x/a.ts:5").verdict, "send");
  assert.equal(sends.decide("services/x/a.ts:6").verdict, "none");
  assert.equal(sends.decide("services/x/a.ts:7").verdict, "send");
  assert.equal(sends.decide("services/x/a.ts:8").verdict, "none");
});

test("a call graph deeper than MAX_DEPTH is undecided, refused", () => {
  const n = MAX_DEPTH + 2;
  const chain = Array.from({ length: n }, (_, i) =>
    i === n - 1 ? `function f${i}() { return 1; }` : `function f${i}() { return f${i + 1}(); }`,
  ).join("\n");
  const sends = readerOf({
    "/repo/services/x/deep.ts": `${HEADER}export const deep = api({ method: "POST" }, async () => f0());
${chain}
`,
  });
  assert.equal(sends.decide("services/x/deep.ts:2").verdict, "undecided");
  assert.match(sends.decide("services/x/deep.ts:2").reason, /deeper than/);
});

test("it follows #lib, re-exports, star exports, constants and object methods; types don't count", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import { tell } from "#lib/tell";
import { relay, gate, Wire } from "./barrel";
export const viaLib = api({ method: "POST" }, async () => tell());
export const viaBarrel = api({ method: "POST" }, async () => relay());
export const viaObject = api({ method: "POST" }, async () => gate.open());
export const typed = api({ method: "POST" }, async (req: Wire): Promise<Wire> => req);
`,
    "/repo/services/platform/service-kit/tell.ts": `import { messaging } from "~encore/clients";
export const tell = () => messaging.startThread({});
`,
    "/repo/services/x/barrel.ts": `export { send as relay } from "./send";
export * from "./gate";
export interface Wire { id: string }
`,
    "/repo/services/x/send.ts": `import * as c from "~encore/clients";
export function send() { return c.messaging.startThread({}); }
`,
    "/repo/services/x/gate.ts": `import { tell } from "#lib/tell";
export const gate = { open: () => tell() };
`,
  });
  assert.equal(sends.decide("services/x/a.ts:4").verdict, "send");
  assert.equal(sends.decide("services/x/a.ts:5").verdict, "send");
  assert.equal(sends.decide("services/x/a.ts:6").verdict, "send");
  // An interface used as a type is read to the end: nothing to send, nothing undecided.
  assert.deepEqual(sends.decide("services/x/a.ts:7"), { verdict: "none", reason: null });
});

test("packages and data imports are not followed, even when a file passes them on", () => {
  const sends = readerOf({
    "/repo/services/x/a.ts": `${HEADER}import { withTenant } from "@academorix/db";
import table from "./table.json";
import { MARKER } from "./pass";
export const save = api({ method: "POST" }, async () => withTenant(table, MARKER));
`,
    "/repo/services/x/pass.ts": `import { MARKER } from "@academorix/domain";
export { MARKER };
`,
  });
  assert.deepEqual(sends.decide("services/x/a.ts:5"), { verdict: "none", reason: null });
});

test("the real handlers: batch 18's dropped writes don't reach Messages; the studio plan send does", () => {
  const sends = createMessagingReader(ts, { root });
  const at = (file, name) => {
    const line = lineOf(file, name);
    assert.ok(line > 0, `${name} is declared in ${file}`);
    return sends.decide(`${file}:${line}`);
  };
  // ACA-3041: these came back once the read was handler-level (finance.saveCategory,
  // people.archiveAthletes) or are writes the CTO ruled back behind approval.
  for (const [file, name] of [
    ["services/pay/finance/src/modules/finance/actions/api.action.ts", "saveCategory"],
    [
      "services/academorix/people/src/modules/athletes/actions/athletes.action.ts",
      "archiveAthletes",
    ],
    ["services/academorix/people/src/modules/trials/actions/trials.action.ts", "createTrialSlot"],
    [
      "services/academorix/people/src/modules/trials/actions/trials.action.ts",
      "inviteTrialCandidate",
    ],
    ["services/academorix/scheduling/src/modules/scheduling/actions/api.action.ts", "respondRsvp"],
  ])
    assert.deepEqual(at(file, name), { verdict: "none", reason: null }, name);
  assert.equal(
    at(
      "services/studio/studio/src/modules/studio/actions/plan-staff.action.ts",
      "sendStudioPlanToCoaches",
    ).verdict,
    "send",
  );
});
