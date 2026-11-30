// Pure tests for the ACA-2934 subscriber guard (scripts/test-subscriptions.ts): the topic map read
// from the real app and from a small fixture tree, and the publish-time guard driven with
// stand-in Topic / Subscription classes. No Encore runtime needed.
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

import { installSubscriberGuard, subscriberMap } from "./test-subscriptions.ts";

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

describe("installSubscriberGuard", () => {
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
    const guard = installSubscriberGuard({ Topic, Subscription }, {}, async (m) => {
      loads.push(m);
    });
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
    installSubscriberGuard({ Topic, Subscription }, { "topic-a": ["/app/a/broken.ts"] }, () =>
      Promise.reject(new Error("Cannot access 'x' before initialization")),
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
    );
    // Best-effort publishers do this: the guard must still fail the test.
    await new Topic("topic-a").publish({}).catch(() => undefined);
    expect(guard.takeFailures()).toEqual([
      'topic "topic-a": no subscription registered in this test process after importing ' +
        "/app/a/subs.ts; a message published now reaches nobody",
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
    const first = installSubscriberGuard({ Topic, Subscription }, { "topic-a": ["/m.ts"] }, load);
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
    );
    await expect(guard.ensureSubscribers("ok")).resolves.toBeUndefined();
    await expect(guard.ensureSubscribers("broken")).rejects.toThrow(/topic "broken"/);
  });
});
