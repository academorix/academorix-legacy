// Pure tests for the ACA-2934 subscriber guard (scripts/test-subscriptions.ts): the topic map read
// from the real app and from a small fixture tree, the publish-time guard driven with stand-in
// Topic / Subscription classes in both modes (report: never throws; fail: throws), and the
// offender list written to a temporary services/ root. No Encore runtime needed.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import {
  appendReportEntries,
  formatReportSummary,
  GUARD_MODE_ENV,
  guardMode,
  installSubscriberGuard,
  REPORT_FILE,
  REPORT_PARTS_FILE,
  reportEntries,
  resetSubscriberReport,
  subscriberMap,
  type SubscriberReport,
  writeSubscriberReport,
} from "../test-subscriptions.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
const rel = (file: string) => path.relative(ROOT, file).split(path.sep).join("/");

/** Every app module with a `new Subscription(` statement in code (not in a comment). */
function modulesDeclaringSubscriptions(dir = ROOT): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (["node_modules", "encore.gen", "scripts"].includes(name) || name.startsWith(".")) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) out.push(...modulesDeclaringSubscriptions(full));
    else if (
      name.endsWith(".ts") &&
      !name.endsWith(".test.ts") &&
      /^\s*(export\s+)?((const|let)\s+\w+\s*=\s*)?new Subscription\(/m.test(
        readFileSync(full, "utf8"),
      )
    ) {
      out.push(full);
    }
  }
  return out.sort();
}

describe("subscriberMap on the app", () => {
  const map = subscriberMap(ROOT);

  it("follows every subscription to its topic (none unresolved)", () => {
    expect(map.unresolved).toEqual([]);
  });

  it("covers every module that declares a subscription", () => {
    expect(map.modules.map(rel)).toEqual(modulesDeclaringSubscriptions().map(rel));
    const listed = new Set(Object.values(map.byTopic).flat());
    expect(map.modules.filter((m) => !listed.has(m)).map(rel)).toEqual([]);
  });

  it("maps the topics ACA-2929 found silent to their subscriber modules", () => {
    expect(map.byTopic["audit-recorded"]?.map(rel)).toContain("platform/audit/subscriptions.ts");
    expect(map.byTopic["grant-changed"]?.map(rel)).toContain("care/safety/wiring.ts");
    expect(map.byTopic["athlete-registered"]?.map(rel)).toContain("care/safety/internal.ts");
  });

  it("never lists a test file or a script", () => {
    const all = Object.values(map.byTopic).flat().map(rel);
    expect(all.filter((m) => m.endsWith(".test.ts") || m.startsWith("scripts/"))).toEqual([]);
  });
});

describe("subscriberMap on a fixture tree", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aca2934-map-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  write(
    "svc/events.ts",
    [
      'import { Topic } from "encore.dev/pubsub";',
      'export const a = new Topic<{ id: string }>("topic-a", { deliveryGuarantee: "at-least-once" });',
      'const hidden = new Topic<{ id: string }>("topic-h", { deliveryGuarantee: "at-least-once" });',
      "export { hidden as renamed };",
    ].join("\n"),
  );
  write("svc/index.ts", 'export * from "./events";\nexport { a as aliasA } from "./events.ts";\n');
  write(
    "svc/sub/one.ts",
    'import { Subscription } from "encore.dev/pubsub";\nimport { a as myA } from "../events";\n' +
      'new Subscription(myA, "one", { handler: async () => {} });\n',
  );
  write(
    "svc/sub/two.ts",
    'import * as ev from "..";\nnew Subscription(ev.renamed, "two", { handler: async () => {} });\n' +
      'export const s = new Subscription(ev.aliasA, "two-b", { handler: async () => {} });\n',
  );
  write(
    "other/three.ts",
    'import { Subscription, Topic } from "encore.dev/pubsub";\n' +
      'const local = new Topic<{ id: string }>("topic-local", {});\n' +
      'new Subscription(local, "three", { handler: async () => {} });\n',
  );
  write(
    "other/bad.ts",
    'import { t } from "@pkg/topics";\nnew Subscription(t, "bad", { handler: async () => {} });\n',
  );
  write("svc/one.test.ts", 'import { a } from "./events";\nnew Subscription(a, "t", {});\n');
  write("scripts/x.ts", 'import { a } from "../svc/events";\nnew Subscription(a, "x", {});\n');

  it("follows aliases, namespace imports, index files and re-exports", () => {
    const map = subscriberMap(root);
    const short = (files: string[] | undefined) => files?.map((f) => path.relative(root, f));
    expect(short(map.byTopic["topic-a"])).toEqual(["svc/sub/one.ts", "svc/sub/two.ts"]);
    expect(short(map.byTopic["topic-h"])).toEqual(["svc/sub/two.ts"]);
    expect(short(map.byTopic["topic-local"])).toEqual(["other/three.ts"]);
  });

  it("lists what it cannot follow, and skips tests and scripts", () => {
    const map = subscriberMap(root);
    expect(map.unresolved).toEqual(["other/bad.ts:2"]);
    expect(map.modules.map((f) => path.relative(root, f))).toEqual([
      "other/bad.ts",
      "other/three.ts",
      "svc/sub/one.ts",
      "svc/sub/two.ts",
    ]);
  });
});

/** Fresh stand-ins for encore.dev/pubsub, shaped like its compiled classes. */
function fakePubSub() {
  const delivered: string[] = [];
  class Topic {
    name: string;
    constructor(name: string) {
      this.name = name;
    }
    async publish(_msg: object): Promise<string> {
      delivered.push(this.name);
      return "msg-id";
    }
  }
  class Subscription {
    topic: Topic;
    constructor(topic: Topic) {
      this.topic = topic;
      this.startSubscribing();
    }
    startSubscribing(): void {}
  }
  const live: Subscription[] = [];
  /** Declare a subscription, as a subscriber module does on import. */
  const subscribe = (topic: Topic) => live.push(new Subscription(topic));
  return { Topic, Subscription, delivered, subscribe };
}

describe("installSubscriberGuard in fail mode", () => {
  it("imports a topic's subscribers once, before its first publish, then delivers", async () => {
    const { Topic, Subscription, delivered, subscribe } = fakePubSub();
    const topic = new Topic("topic-a");
    const loads: string[] = [];
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/subs.ts"] },
      async (m) => {
        loads.push(m);
        subscribe(topic);
      },
      "fail",
    );
    await Promise.all([topic.publish({}), topic.publish({})]);
    await topic.publish({});
    expect(loads).toEqual(["/app/a/subs.ts"]);
    expect(delivered).toEqual(["topic-a", "topic-a", "topic-a"]);
    expect(guard.registered.has("topic-a")).toBe(true);
    expect(guard.takeFailures()).toEqual([]);
  });

  it("loads nothing for a topic nobody subscribes to", async () => {
    const { Topic, Subscription, delivered } = fakePubSub();
    const loads: string[] = [];
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      {},
      async (m) => {
        loads.push(m);
      },
      "fail",
    );
    await new Topic("lonely").publish({});
    expect(loads).toEqual([]);
    expect(delivered).toEqual(["lonely"]);
    expect(guard.takeFailures()).toEqual([]);
  });

  it("fails loudly, on every publish, when the module registers no subscription", async () => {
    const { Topic, Subscription, delivered } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/subs.ts"] },
      async () => {},
      "fail",
    );
    const topic = new Topic("topic-a");
    await expect(topic.publish({})).rejects.toThrow(/topic "topic-a": no subscription registered/);
    await expect(topic.publish({})).rejects.toThrow(/reaches nobody/);
    expect(delivered).toEqual([]);
    expect(guard.takeFailures()).toHaveLength(2);
    expect(guard.takeFailures()).toEqual([]);
  });

  it("names the module whose import failed", async () => {
    const { Topic, Subscription } = fakePubSub();
    installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/broken.ts"] },
      () => Promise.reject(new Error("Cannot access 'x' before initialization")),
      "fail",
    );
    await expect(new Topic("topic-a").publish({})).rejects.toThrow(
      /importing subscriber module \/app\/a\/broken\.ts failed: Cannot access 'x'/,
    );
  });

  it("keeps the failure for afterEach when the caller swallows the publish error", async () => {
    const { Topic, Subscription } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/subs.ts"] },
      async () => {},
      "fail",
    );
    // Best-effort publishers do this: the guard must still fail the test.
    await new Topic("topic-a").publish({}).catch(() => undefined);
    expect(guard.takeFailures()).toEqual([
      {
        topic: "topic-a",
        module: "/app/a/subs.ts",
        problem: "not-registered",
        message:
          'topic "topic-a": no subscription registered in this test process after importing ' +
          "/app/a/subs.ts; a message published now reaches nobody",
      },
    ]);
  });

  it("is installed once per process: a second install returns the first guard", async () => {
    const { Topic, Subscription, subscribe } = fakePubSub();
    const topic = new Topic("topic-a");
    const loads: string[] = [];
    const load = async (m: string) => {
      loads.push(m);
      subscribe(topic);
    };
    const first = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/m.ts"] },
      load,
      "fail",
    );
    const second = installSubscriberGuard({ Topic, Subscription }, { "topic-a": ["/m.ts"] }, load);
    expect(second).toBe(first);
    await topic.publish({});
    expect(loads).toEqual(["/m.ts"]);
  });

  it("ensureSubscribers rejects for a broken topic and resolves for a healthy one", async () => {
    const { Topic, Subscription, subscribe } = fakePubSub();
    const healthy = new Topic("ok");
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { ok: ["/ok.ts"], broken: ["/broken.ts"] },
      async (m) => {
        if (m === "/ok.ts") subscribe(healthy);
      },
      "fail",
    );
    await expect(guard.ensureSubscribers("ok")).resolves.toBeUndefined();
    await expect(guard.ensureSubscribers("broken")).rejects.toThrow(/topic "broken"/);
  });
});

describe("guardMode", () => {
  it("is report by default, and fail only for ACA_2934_SUBSCRIBER_GUARD=fail", () => {
    expect(GUARD_MODE_ENV).toBe("ACA_2934_SUBSCRIBER_GUARD");
    expect(guardMode({})).toBe("report");
    expect(guardMode({ [GUARD_MODE_ENV]: "" })).toBe("report");
    expect(guardMode({ [GUARD_MODE_ENV]: "report" })).toBe("report");
    expect(guardMode({ [GUARD_MODE_ENV]: "yes" })).toBe("report");
    expect(guardMode({ [GUARD_MODE_ENV]: "fail" })).toBe("fail");
    expect(guardMode({ [GUARD_MODE_ENV]: " FAIL " })).toBe("fail");
  });
});

describe("installSubscriberGuard in report mode (the default)", () => {
  it("never throws on a publish of a broken topic, delivers it, and lists the offender", async () => {
    const { Topic, Subscription, delivered } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/subs.ts"] },
      async () => {},
    );
    expect(guard.mode).toBe("report");
    const topic = new Topic("topic-a");
    await expect(topic.publish({})).resolves.toBe("msg-id");
    await expect(topic.publish({})).resolves.toBe("msg-id");
    expect(delivered).toEqual(["topic-a", "topic-a"]);
    const offences = guard.takeFailures();
    expect(offences).toHaveLength(2);
    expect(offences[0]).toMatchObject({
      topic: "topic-a",
      module: "/app/a/subs.ts",
      problem: "not-registered",
    });
    expect(guard.takeFailures()).toEqual([]);
  });

  it("never throws when a subscriber module fails to import, and names it", async () => {
    const { Topic, Subscription, delivered } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/app/a/broken.ts"] },
      () => Promise.reject(new Error("Cannot access 'x' before initialization")),
      "report",
    );
    await expect(new Topic("topic-a").publish({})).resolves.toBe("msg-id");
    expect(delivered).toEqual(["topic-a"]);
    expect(guard.takeFailures()).toEqual([
      {
        topic: "topic-a",
        module: "/app/a/broken.ts",
        problem: "import-failed",
        message:
          'topic "topic-a": importing subscriber module /app/a/broken.ts failed: ' +
          "Cannot access 'x' before initialization",
      },
    ]);
  });

  it("lists every module of a topic nothing registered, once per module", async () => {
    const { Topic, Subscription } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { "topic-a": ["/a.ts", "/b.ts"] },
      (m) => (m === "/a.ts" ? Promise.reject(new Error("boom")) : Promise.resolve()),
    );
    await new Topic("topic-a").publish({});
    expect(guard.takeFailures().map((o) => [o.module, o.problem])).toEqual([
      ["/a.ts", "import-failed"],
      ["/b.ts", "not-registered"],
    ]);
  });

  it("ensureSubscribers resolves for a broken topic and records it", async () => {
    const { Topic, Subscription } = fakePubSub();
    const guard = installSubscriberGuard(
      { Topic, Subscription },
      { broken: ["/broken.ts"] },
      async () => {},
    );
    await expect(guard.ensureSubscribers("broken")).resolves.toBeUndefined();
    expect(guard.takeFailures().map((o) => o.topic)).toEqual(["broken"]);
  });

  it("records nothing for a healthy topic", async () => {
    const { Topic, Subscription, subscribe } = fakePubSub();
    const topic = new Topic("ok");
    const guard = installSubscriberGuard({ Topic, Subscription }, { ok: ["/ok.ts"] }, async () => {
      subscribe(topic);
    });
    await topic.publish({});
    expect(guard.takeFailures()).toEqual([]);
  });
});

describe("the offender list (services/.test-subscriptions-report.json)", () => {
  const root = mkdtempSync(path.join(tmpdir(), "aca2934-report-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const offence = (topic: string, module: string, problem: "import-failed" | "not-registered") => ({
    topic,
    module: path.join(root, module),
    problem,
    message: `${topic} ${problem}`,
  });

  it("is written with topic, module, problem and every test file, sorted and merged", () => {
    resetSubscriberReport(root);
    appendReportEntries(
      root,
      reportEntries(root, path.join(root, "svc/b.test.ts"), [
        offence("topic-z", "z/subs.ts", "not-registered"),
        offence("topic-a", "a/subs.ts", "import-failed"),
        offence("topic-a", "a/subs.ts", "import-failed"),
      ]),
    );
    appendReportEntries(
      root,
      reportEntries(root, path.join(root, "svc/a.test.ts"), [
        offence("topic-a", "a/subs.ts", "import-failed"),
      ]),
    );
    const report = writeSubscriberReport(root, "report", new Date("2026-11-30T23:00:00Z"));
    const written = JSON.parse(
      readFileSync(path.join(root, REPORT_FILE), "utf8"),
    ) as SubscriberReport;
    expect(written).toEqual(report);
    expect(written).toEqual({
      issue: "ACA-2934",
      mode: "report",
      generatedAt: "2026-11-30T23:00:00.000Z",
      offenders: [
        {
          topic: "topic-a",
          module: "a/subs.ts",
          problem: "import-failed",
          message: "topic-a import-failed",
          testFiles: ["svc/a.test.ts", "svc/b.test.ts"],
        },
        {
          topic: "topic-z",
          module: "z/subs.ts",
          problem: "not-registered",
          message: "topic-z not-registered",
          testFiles: ["svc/b.test.ts"],
        },
      ],
    });
    expect(readdirSync(root)).not.toContain(REPORT_PARTS_FILE);
    expect(formatReportSummary(report).split("\n")).toEqual([
      `ACA-2934 subscriber guard (report mode): 2 offender(s); list written to services/${REPORT_FILE}`,
      "- topic-a | a/subs.ts | import-failed | svc/a.test.ts, svc/b.test.ts",
      "- topic-z | z/subs.ts | not-registered | svc/b.test.ts",
    ]);
  });

  it("is written empty when the run found no offender, and an earlier run's list is cleared", () => {
    appendReportEntries(
      root,
      reportEntries(root, path.join(root, "x.test.ts"), [offence("t", "m.ts", "not-registered")]),
    );
    resetSubscriberReport(root);
    expect(readdirSync(root)).not.toContain(REPORT_FILE);
    expect(readdirSync(root)).not.toContain(REPORT_PARTS_FILE);
    const report = writeSubscriberReport(root, "fail");
    expect(report.offenders).toEqual([]);
    expect(report.mode).toBe("fail");
    expect(JSON.parse(readFileSync(path.join(root, REPORT_FILE), "utf8"))).toEqual(report);
    expect(formatReportSummary(report)).toBe(
      `ACA-2934 subscriber guard (fail mode): no offender; list written to services/${REPORT_FILE}`,
    );
  });

  it("appends nothing for a test file without offences", () => {
    resetSubscriberReport(root);
    appendReportEntries(root, reportEntries(root, path.join(root, "x.test.ts"), []));
    expect(readdirSync(root)).not.toContain(REPORT_PARTS_FILE);
  });
});
