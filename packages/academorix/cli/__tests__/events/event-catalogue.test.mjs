// node --test packages/academorix/cli/__tests__/events/event-catalogue.test.mjs  (pnpm academorix test events)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blankCommentLines,
  buildCatalogue,
  catalogueFindings,
  compareHandTable,
  handTableNames,
  mapperEvents,
  readCronJobs,
  readImports,
  readSubscriptions,
  readTopics,
  render,
} from "../../src/core/scripts/event-catalogue/event-catalogue.script.mjs";

const service = (dir, name) => ({
  path: `services/${dir}/encore.service.ts`,
  text: `export default new Service("${name}");`,
});

const PEOPLE_EVENTS = `
export interface AthleteRegisteredV1 {
  version: 1;
  tenantId: string;
}
/** Internal queue. @internal-job */
export const sweep = new Topic<SweepV1>("people-sweep", { deliveryGuarantee: "exactly-once" });
export const athleteRegistered = new Topic<AthleteRegisteredV1>("athlete-registered", {
  deliveryGuarantee: "at-least-once",
});
export interface SweepV1 {
  version: 1;
}
export interface NoVersion { x: 1 }
export const loose = new Topic<NoVersion>(
  "loose-topic",
  {},
);
`;

const WEBHOOK_DOMAIN = `
export const WEBHOOK_EVENTS = [
  { type: "athlete.registered", group: "people" },
  { type: "invoice.issued", group: "billing" },
  { type: "invoice.paid", group: "billing" },
  { type: "webhook.test", group: "webhooks" },
] as const;
const INVOICE_KINDS = { issued: "invoice.issued", paid: "invoice.paid" } as const;
export function fromAthleteRegistered(m: { a: { b: string } }): WebhookEvent {
  return { type: "athlete.registered", key: "x" };
}
export function fromInvoiceChanged(m: { kind: string }): WebhookEvent | null {
  const type = INVOICE_KINDS[m.kind as keyof typeof INVOICE_KINDS];
  return type ? { type } : null;
}
`;

const FILES = [
  service("people", "people"),
  service("webhooks", "webhooks"),
  service("notifications", "notifications"),
  { path: "services/people/events.ts", text: PEOPLE_EVENTS },
  {
    path: "services/webhooks/dispatch.ts",
    text: `
import { athleteRegistered } from "../people/events";
import { invoiceChanged } from "../people";
export const _a = new Subscription(
  athleteRegistered,
  "webhooks-athlete-registered",
  { handler: async (msg) => void (await fanOut(fromAthleteRegistered(msg))) },
);
export const _i = new Subscription(invoiceChanged, "webhooks-invoice-changed", {
  handler: async (msg) => { const e = fromInvoiceChanged(msg); },
});
`,
  },
  { path: "services/webhooks/domain.ts", text: WEBHOOK_DOMAIN },
  // invoice-changed is declared in a service file, not an events.ts
  {
    path: "services/people/billing.ts",
    text: `export const invoiceChanged = new Topic<InvoiceChangedV1>("invoice-changed", {});
export interface InvoiceChangedV1 {
  version: 1;
}`,
  },
  {
    path: "services/people/index.ts",
    text: `export { athleteRegistered as ar } from "./events";\nexport * from "./billing";`,
  },
  {
    path: "services/notifications/subs.ts",
    text: `
import { ar, invoiceChanged as inv } from "../people";
import * as people from "../people/events";
import { settingsChanged } from "@academorix/elsewhere";
// new Subscription(commented, "not-real", {})
/**
 *   new Subscription(inDoc, "<svc>-doc", {})
 */
export const _x = new Subscription(ar, "notif-athlete", { handler: async () => {} });
export const _y = new Subscription(inv, "notif-invoice", { handler: async () => {} });
export const _z = new Subscription(people.athleteRegistered, "notif-ns", { handler: async () => {} });
export const _u = new Subscription(settingsChanged, "notif-settings", { handler: async () => {} });
export const _c = new CronJob("notif-digest", { title: "x", schedule: "0 4 * * *", endpoint: e });
export const _d = new CronJob("notif-poll", { every: "5m", endpoint: e });
`,
  },
];

test("readTopics reads the declaration facts, including a multi-line call", () => {
  const topics = readTopics(PEOPLE_EVENTS);
  assert.deepEqual(
    topics.map((t) => [t.name, t.constName, t.version, t.delivery, t.internalJob]),
    [
      ["people-sweep", "sweep", 1, "exactly-once", true],
      ["athlete-registered", "athleteRegistered", 1, "at-least-once", false],
      ["loose-topic", "loose", null, null, false],
    ],
  );
});

test("comment lines are blanked, length kept", () => {
  const src = ' * new Subscription(a, "b")\ncode();';
  assert.equal(blankCommentLines(src).length, src.length);
  assert.deepEqual(readSubscriptions(src), []);
});

test("readSubscriptions and readCronJobs", () => {
  const subs = readSubscriptions(
    `new Subscription(\n  topicA,\n  "sub-a",\n  { handler: () => fromThing(m) },\n);`,
  );
  assert.equal(subs[0].topicRef, "topicA");
  assert.equal(subs[0].name, "sub-a");
  assert.match(subs[0].args, /fromThing\(m\)/);
  assert.deepEqual(
    readCronJobs(
      `new CronJob("a", { schedule: "0 1 * * *" });\nnew CronJob("b", { every: "1h" });`,
    ),
    [
      { name: "a", schedule: "0 1 * * *", every: null },
      { name: "b", schedule: null, every: "1h" },
    ],
  );
});

test("readImports finds named, aliased, namespace and re-exports", () => {
  const i = readImports(
    `import { a, type b, c as d } from "./x";\nimport * as ns from "./y";\nexport { e as f } from "./z";\nexport * from "./w";`,
  );
  assert.deepEqual(i.named.get("d"), { from: "./x", name: "c" });
  assert.deepEqual(i.named.get("b"), { from: "./x", name: "b" });
  assert.deepEqual(i.named.get("ns"), { from: "./y", name: "*" });
  assert.deepEqual(i.reexports.get("f"), { from: "./z", name: "e" });
  assert.deepEqual(i.stars, ["./w"]);
});

test("mapperEvents reads direct literals and const tables", () => {
  const m = mapperEvents(WEBHOOK_DOMAIN);
  assert.deepEqual(m.get("fromAthleteRegistered"), ["athlete.registered"]);
  assert.deepEqual(m.get("fromInvoiceChanged"), ["invoice.issued", "invoice.paid"]);
});

const doc = buildCatalogue({ files: FILES });

test("topics are found anywhere, sorted, with their service and facts", () => {
  assert.deepEqual(
    doc.topics.map((t) => t.topic),
    ["athlete-registered", "invoice-changed", "loose-topic", "people-sweep"],
  );
  const t = doc.topics[0];
  assert.equal(t.service, "people");
  assert.equal(t.source, "services/people/events.ts");
  assert.equal(t.export, "athleteRegistered");
  assert.equal(t.payload, "AthleteRegisteredV1");
});

test("subscriptions resolve through imports, aliases, re-exports and namespaces", () => {
  const athlete = doc.topics.find((t) => t.topic === "athlete-registered");
  assert.deepEqual(
    athlete.subscriptions.map((s) => s.name),
    ["notif-athlete", "notif-ns", "webhooks-athlete-registered"],
  );
  const invoice = doc.topics.find((t) => t.topic === "invoice-changed");
  assert.deepEqual(
    invoice.subscriptions.map((s) => [s.name, s.service]),
    [
      ["notif-invoice", "notifications"],
      ["webhooks-invoice-changed", "webhooks"],
    ],
  );
});

test("an unresolvable reference is kept, not guessed; comments are ignored", () => {
  assert.deepEqual(doc.unresolvedSubscriptions, [
    {
      name: "notif-settings",
      service: "notifications",
      source: "services/notifications/subs.ts",
      topic: null,
      topicRef: "settingsChanged",
    },
  ]);
});

test("webhook event types come from the mappers the subscriptions call", () => {
  const by = Object.fromEntries(doc.topics.map((t) => [t.topic, t.webhookEvents]));
  assert.deepEqual(by["athlete-registered"], ["athlete.registered"]);
  assert.deepEqual(by["invoice-changed"], ["invoice.issued", "invoice.paid"]);
  assert.deepEqual(by["loose-topic"], []);
});

// The layout form (apps/academorix/docs/src/internal/standards/repo-layout.md): the subscription is in a module's `listeners/`
// folder and the mappers are in the same module's `functions/domain.ts`.
const LAYOUT_FILES = [
  service("people", "people"),
  {
    path: "services/platform/webhooks/encore.service.ts",
    text: `export default new Service("webhooks");`,
  },
  { path: "services/people/events.ts", text: PEOPLE_EVENTS },
  {
    path: "services/platform/webhooks/src/modules/webhooks/listeners/dispatch.listener.ts",
    text: `
import { athleteRegistered } from "../../../../../../people/events";
import { invoiceChanged } from "../../../../../../people/billing";
export const _a = new Subscription(athleteRegistered, "webhooks-athlete-registered", {
  handler: async (msg) => void (await fanOut(fromAthleteRegistered(msg))),
});
export const _i = new Subscription(invoiceChanged, "webhooks-invoice-changed", {
  handler: async (msg) => { const e = fromInvoiceChanged(msg); },
});
`,
  },
  {
    path: "services/platform/webhooks/src/modules/webhooks/functions/domain.function.ts",
    text: WEBHOOK_DOMAIN,
  },
  // a domain.ts in another module that does not name WEBHOOK_EVENTS is never picked
  {
    path: "services/platform/webhooks/src/modules/other/functions/domain.ts",
    text: `export function fromAthleteRegistered() { return { type: "nope" }; }`,
  },
  {
    path: "services/people/billing.ts",
    text: `export const invoiceChanged = new Topic<InvoiceChangedV1>("invoice-changed", {});
export interface InvoiceChangedV1 {
  version: 1;
}`,
  },
];

test("webhook event types are found when the mappers sit in the module functions folder", () => {
  const layout = buildCatalogue({ files: LAYOUT_FILES });
  const by = Object.fromEntries(layout.topics.map((t) => [t.topic, t.webhookEvents]));
  assert.deepEqual(by["athlete-registered"], ["athlete.registered"]);
  assert.deepEqual(by["invoice-changed"], ["invoice.issued", "invoice.paid"]);
  assert.deepEqual(layout.unresolvedSubscriptions, []);
  const sub = layout.topics.find((t) => t.topic === "athlete-registered").subscriptions[0];
  assert.deepEqual(
    [sub.service, sub.source],
    ["webhooks", "services/platform/webhooks/src/modules/webhooks/listeners/dispatch.listener.ts"],
  );
});

test("cron jobs and totals", () => {
  assert.deepEqual(
    doc.cronJobs.map((c) => [c.name, c.schedule, c.every]),
    [
      ["notif-digest", "0 4 * * *", null],
      ["notif-poll", null, "5m"],
    ],
  );
  assert.deepEqual(doc.totals, { topics: 4, subscriptions: 6, cronJobs: 2, services: 3 });
});

test("output is deterministic whatever the input order", () => {
  const again = buildCatalogue({ files: [...FILES].reverse() });
  assert.equal(render(again), render(doc));
  assert.match(doc.note, /^Generated by pnpm academorix events catalogue - do not edit\./);
});

test("a topic declared twice is an error", () => {
  assert.throws(
    () =>
      buildCatalogue({
        files: [
          service("a", "a"),
          { path: "services/a/events.ts", text: `export const x = new Topic<X>("dup", {});` },
          { path: "services/a/more.ts", text: `export const y = new Topic<X>("dup", {});` },
        ],
      }),
    /declared twice/,
  );
});

test("findings are report-only and skip internal jobs for the version rule", () => {
  const list = catalogueFindings(doc);
  assert.ok(list.every((f) => f.blocking === false));
  const rules = list.map((f) => `${f.rule}:${f.path}`);
  assert.ok(rules.includes("topic-without-version:services/people/events.ts"));
  assert.equal(list.filter((f) => f.rule === "topic-without-version").length, 1);
  assert.deepEqual(
    list.filter((f) => f.rule === "subscription-unresolved").map((f) => f.severity),
    ["warn"],
  );
  assert.deepEqual(
    list.filter((f) => f.rule === "topic-without-subscriber").map((f) => f.message.split(" ")[1]),
    ["loose-topic", "people-sweep"],
  );
});

test("the hand table diff names what is missing on each side", () => {
  const md = [
    "| Topic | Owner |",
    "| --- | --- |",
    "| `athlete-registered` | people |",
    "| (consumed) `scheduling.roster-changed`, `invoice-changed` | x |",
    "| `ghost-topic` | y |",
    "| (category, not a topic) `documents` | z |",
  ].join("\n");
  assert.deepEqual([...handTableNames(md)].sort(), [
    "athlete-registered",
    "ghost-topic",
    "invoice-changed",
    "roster-changed",
  ]);
  assert.deepEqual(compareHandTable(doc, md), {
    notInDocument: ["loose-topic", "people-sweep"],
    notInCatalogue: ["ghost-topic", "roster-changed"],
  });
});
