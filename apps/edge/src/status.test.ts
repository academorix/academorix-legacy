// ACA-2938: the status file. The feed parser (incident, maintenance to come and under way, resolved,
// maintenance complete in English and Arabic, empty, malformed, quiet reports, links off the status
// page), the cron (writes only a change or a heartbeat, keeps the last answer on a bad feed), and the
// route: served on the switched hosts only, from KV, with the API down and while maintenance is on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, test } from "node:test";

import * as client from "../../../packages/academorix/domain/src/status-file.ts";
import { EDGE_HEADER, type Env, type Fetcher, handle } from "./index.ts";
import { MAINTENANCE_KEYS, resetMaintenanceCache } from "./maintenance.ts";
import {
  cleanTitle,
  INCIDENT_QUIET_MS,
  parseStatusFeed,
  readFeed,
  type StatusFile,
} from "./status-feed.ts";
import {
  DEFAULT_FEED_URL,
  feedUrl,
  HEARTBEAT_MS,
  resetStatusCache,
  runStatusCron,
  STALE_MS,
  STATUS_FILE_PATH,
  STATUS_KEY,
  STATUS_URL,
} from "./status.ts";

const NOW = Date.parse("2026-11-30T20:00:00.000Z");
const rfc = (ms: number) => new Date(ms).toUTCString().replace("GMT", "-0000");
const MIN = 60_000;

/** One RSS item as Better Stack writes it. */
function item(o: {
  title: string;
  path: string;
  at: number;
  text?: string;
  category?: string;
  hash?: string;
}): string {
  return `<item>
      <title>${o.title}</title>
      <link>${STATUS_URL}/${o.path}</link>
      <pubDate>${rfc(o.at)}</pubDate>
      <guid isPermaLink="false">${STATUS_URL}/${o.path}#${o.hash ?? "a1"}</guid>
      ${o.category ? `<category>${o.category}</category>` : ""}
      <description>${o.text ?? ""}</description>
    </item>`;
}
const rss = (...items: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Status updates | Academorix</title>
    <link>${STATUS_URL}/</link>
    ${items.join("\n")}
  </channel>
</rss>`;

const investigating = item({
  title: "Academorix: We are investigating a problem with sign-in",
  path: "incident/77",
  at: NOW - 10 * MIN,
  text: "Academorix: We are investigating a problem with sign-in. Some people may be affected right now. We will post an update by 20:30 UAE time.",
});
const resolved = item({
  title: "Academorix: We are investigating a problem with sign-in",
  path: "incident/77",
  at: NOW - 2 * MIN,
  hash: "b2",
  text: "Academorix: The problem with sign-in is resolved. Everything has worked normally since 19:55 UAE time. / Academorix: تم حل المشكلة في تسجيل الدخول",
});

// The live feed on 30 Nov 2026 (one maintenance item), word for word.
const LIVE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>Status updates | Academorix</title>
    <description>Incidents and maintenance reported on status page for Academorix</description>
    <link>https://status.academorix.com/</link>
    <language>en</language>
    <atom:link rel="self" type="application/rss+xml" href="https://status.academorix.com/feed"/>
    <item>
      <title>Maintenance: Maintenance: sign-in, app and academy websites</title>
      <link>https://status.academorix.com/maintenance/1140656</link>
      <pubDate>Mon, 30 Nov 2026 18:27:35 -0000</pubDate>
      <guid isPermaLink="false">https://status.academorix.com/incident/1140656#1816dc6ea4dd</guid>
      <category>Maintenance</category>
      <description>We're completing an update to our hosting infrastructure. Sign-in, the app and academy websites are unavailable until it's done. No data is affected. We'll post here when everything is back.</description>
    </item>
  </channel>
</rss>
`;

const parse = (xml: string, now = NOW) => parseStatusFeed(xml, now, STATUS_URL);

test("an open incident is the incident state, with its title, first update and link", () => {
  const f = parse(rss(investigating))!;
  assert.equal(f.state, "incident");
  assert.equal(f.phase, null);
  assert.equal(f.title, "Academorix: We are investigating a problem with sign-in");
  assert.equal(f.start, new Date(NOW - 10 * MIN).toISOString());
  assert.equal(f.url, `${STATUS_URL}/incident/77`);
  assert.equal(f.id, "incident/77");
  assert.equal(f.end, null);
});

test("the live feed's maintenance reads as maintenance under way, the prefix taken off", () => {
  const f = parse(LIVE)!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "running");
  assert.equal(f.title, "sign-in, app and academy websites");
  assert.equal(f.url, "https://status.academorix.com/maintenance/1140656");
  assert.equal(f.id, "maintenance/1140656");
});

test("scheduled maintenance is planned, and the scheduled text's 'when the work is complete' does not close it", () => {
  const f = parse(
    rss(
      item({
        title: "Scheduled maintenance: Academorix: Scheduled maintenance on Sunday 7 December 2026",
        path: "maintenance/5",
        at: NOW - 60 * MIN,
        category: "Maintenance",
        text: "Academorix: We will carry out planned maintenance on Sunday 7 December 2026, from 01:00 to 03:00 UAE time. During this time, sign-in will not be available. We will post here when the work is complete.",
      }),
    ),
  )!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "planned");
  assert.equal(f.title, "Academorix: Scheduled maintenance on Sunday 7 December 2026");
});

test("a resolved incident and completed maintenance are operational (English and Arabic)", () => {
  assert.equal(parse(rss(resolved, investigating))!.state, "operational");
  const done = (text: string, title = "Maintenance: Academorix: Scheduled maintenance") =>
    parse(
      rss(
        item({ title, path: "maintenance/5", at: NOW - 30 * MIN, category: "Maintenance" }),
        item({
          title,
          path: "maintenance/5",
          at: NOW - MIN,
          hash: "z",
          category: "Maintenance",
          text,
        }),
      ),
    )!.state;
  assert.equal(
    done("Academorix: The planned maintenance is complete, and you can use sign-in again."),
    "operational",
  );
  assert.equal(done("Academorix: اكتملت الصيانة المجدولة"), "operational");
  assert.equal(done("", "Maintenance: Academorix: Maintenance complete"), "operational");
  assert.equal(
    parse(
      rss(
        item({
          title: "Sign-in",
          path: "incident/9",
          at: NOW - MIN,
          text: "Academorix: تم حل المشكلة في تسجيل الدخول",
        }),
      ),
    )!.state,
    "operational",
  );
});

test("the newest update decides, whatever order the feed lists them in", () => {
  assert.equal(parse(rss(investigating, resolved))!.state, "operational");
  const reopened = item({
    title: "Academorix: We are investigating a problem with sign-in",
    path: "incident/77",
    at: NOW - MIN,
    hash: "c3",
    text: "Academorix: We are investigating a problem with sign-in.",
  });
  assert.equal(parse(rss(resolved, reopened, investigating))!.state, "incident");
});

test("an incident wins over maintenance; maintenance under way over maintenance to come", () => {
  const maint = item({
    title: "Maintenance: Database upgrade",
    path: "maintenance/1",
    at: NOW - MIN,
    category: "Maintenance",
  });
  const soon = item({
    title: "Scheduled maintenance: Network work",
    path: "maintenance/2",
    at: NOW - MIN,
    category: "Maintenance",
  });
  assert.equal(parse(rss(maint, investigating))!.state, "incident");
  assert.equal(parse(rss(soon, maint))!.phase, "running");
  assert.equal(parse(rss(soon))!.phase, "planned");
});

test("an empty feed is operational; something that is not a feed is null (no banner, no throw)", () => {
  assert.equal(parse(rss())!.state, "operational");
  for (const bad of [
    "",
    "<html><body>Bad gateway</body></html>",
    '{"state":"incident"}',
    "<rss><channel><item><title>x",
    "x".repeat(600 * 1024),
  ]) {
    assert.equal(parse(bad), null, `not a feed: ${bad.slice(0, 30)}`);
    assert.equal(readFeed(bad), null);
  }
  // A feed whose items carry no date or link opens nothing.
  assert.equal(parse(rss("<item><title>Down</title></item>"))!.state, "operational");
});

test("a report that went quiet for a day is not shown", () => {
  const old = item({ title: "Problem", path: "incident/3", at: NOW - INCIDENT_QUIET_MS - MIN });
  assert.equal(parse(rss(old))!.state, "operational");
});

test("a link off the status page is never handed on", () => {
  const f = parse(
    rss(
      item({ title: "Problem", path: "x", at: NOW - MIN }).replace(
        /https:\/\/status\.academorix\.com\/x/g,
        "https://evil.example/x",
      ),
    ),
  )!;
  assert.equal(f.state, "incident");
  assert.equal(f.url, STATUS_URL);
  assert.equal(f.id, null);
});

test("Atom reads the same", () => {
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><title>Status</title>
    <entry><title>Scheduled maintenance: Upgrade</title><link href="${STATUS_URL}/maintenance/8"/>
    <id>${STATUS_URL}/maintenance/8#a</id><updated>${new Date(NOW - MIN).toISOString()}</updated>
    <category term="Maintenance"/><content type="html">&lt;p&gt;Soon&lt;/p&gt;</content></entry></feed>`;
  const f = parse(atom)!;
  assert.equal(f.state, "maintenance");
  assert.equal(f.phase, "planned");
  assert.equal(f.id, "maintenance/8");
});

test("titles: entities and CDATA decoded, markup stripped, length capped", () => {
  const f = parse(
    rss(item({ title: "<![CDATA[Sign-in & <b>app</b>]]>", path: "incident/4", at: NOW - MIN })),
  )!;
  assert.equal(f.title, "Sign-in & app");
  assert.equal(cleanTitle("x".repeat(300)).length, 140);
});

// ---- the cron ---------------------------------------------------------------------------------

function memoryKv(seed: Record<string, string> = {}) {
  const data = new Map(Object.entries(seed));
  const kv = {
    reads: 0,
    writes: 0,
    data,
    async get(key: string) {
      kv.reads++;
      return data.get(key) ?? null;
    },
    async put(key: string, value: string) {
      kv.writes++;
      data.set(key, value);
    },
    async delete(key: string) {
      data.delete(key);
    },
  };
  return kv;
}
const feedOf =
  (body: string | null, status = 200) =>
  async (_url: string, _init: RequestInit) => {
    if (body === null) throw new Error("network");
    return new Response(body, { status });
  };

test("the cron writes a change, then nothing until the heartbeat, then the heartbeat", async () => {
  const kv = memoryKv();
  const env = { MAINTENANCE: kv };
  const first = await runStatusCron(env, NOW, feedOf(rss(investigating)));
  assert.equal(first?.state, "incident");
  assert.equal(kv.writes, 1);
  assert.equal(await runStatusCron(env, NOW + MIN, feedOf(rss(investigating))), null);
  assert.equal(kv.writes, 1);
  assert.ok(await runStatusCron(env, NOW + HEARTBEAT_MS + MIN, feedOf(rss(investigating))));
  assert.equal(kv.writes, 2);
  // Resolved: written at once.
  const r = await runStatusCron(
    env,
    NOW + HEARTBEAT_MS + 2 * MIN,
    feedOf(rss(resolved, investigating)),
  );
  assert.equal(r?.state, "operational");
  assert.equal(kv.writes, 3);
});

test("the cron keeps the last answer when the feed fails or is not a feed", async () => {
  const kv = memoryKv();
  const env = { MAINTENANCE: kv };
  await runStatusCron(env, NOW, feedOf(rss(investigating)));
  for (const f of [feedOf(null), feedOf("oops", 502), feedOf("<html>maintenance</html>")])
    assert.equal(await runStatusCron(env, NOW + HEARTBEAT_MS * 2, f), null);
  assert.equal(JSON.parse(kv.data.get(STATUS_KEY)!).state, "incident");
  // No binding: nothing to do, nothing thrown.
  assert.equal(await runStatusCron({}, NOW, feedOf(rss(investigating))), null);
});

test("the feed URL is https only, with the public feed as the default", () => {
  assert.equal(feedUrl({}), DEFAULT_FEED_URL);
  assert.equal(
    feedUrl({ STATUS_FEED_URL: "http://status.academorix.com/feed.rss" }),
    DEFAULT_FEED_URL,
  );
  assert.equal(feedUrl({ STATUS_FEED_URL: "nope" }), DEFAULT_FEED_URL);
  assert.equal(
    feedUrl({ STATUS_FEED_URL: "https://status.example.com/feed.rss" }),
    "https://status.example.com/feed.rss",
  );
});

// ---- the route --------------------------------------------------------------------------------

const app = (name: string): Fetcher & { calls: number } => {
  const f = {
    calls: 0,
    async fetch(_req: Request) {
      f.calls++;
      return new Response(name, { status: 200 });
    },
  };
  return f;
};
const down = (): Fetcher & { calls: number } => {
  const f = {
    calls: 0,
    async fetch(_req: Request): Promise<Response> {
      f.calls++;
      throw new Error("API and app down");
    },
  };
  return f;
};

beforeEach(() => {
  resetStatusCache();
  resetMaintenanceCache();
});

async function seeded(file: StatusFile | null = null) {
  const kv = memoryKv();
  if (!file) await runStatusCron({ MAINTENANCE: kv }, NOW, feedOf(rss(investigating)));
  else kv.data.set(STATUS_KEY, JSON.stringify(file));
  return kv;
}
const get = (host: string, path = STATUS_FILE_PATH, method = "GET") =>
  new Request(`https://${host}${path}`, { method });

test("the switched hosts answer the status file from KV, with the app's Worker down", async (t) => {
  const realNow = Date.now;
  Date.now = () => NOW + MIN;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  const consoleApp = down();
  const ops = down();
  const env: Env = {
    EDGE_ENV: "staging",
    MAINTENANCE: kv,
    CONSOLE: consoleApp,
    OPS: ops,
    WEB: app("web"),
  };
  for (const host of ["staging.console.academorix.com", "staging.ops.academorix.com"]) {
    const res = await handle(get(host), env);
    assert.equal(res.status, 200, host);
    assert.equal(res.headers.get(EDGE_HEADER), "status");
    assert.equal(res.headers.get("Content-Type"), "application/json; charset=utf-8");
    assert.equal(res.headers.get("Cache-Control"), "public, max-age=30");
    assert.equal(res.headers.get("X-Content-Type-Options"), "nosniff");
    const body = client.parseStatusFile(await res.json());
    assert.equal(body?.state, "incident");
    assert.equal(client.statusBanner(body, null)?.kind, "incident");
  }
  assert.equal(consoleApp.calls + ops.calls, 0);
  // HEAD: headers only.
  const head = await handle(get("staging.console.academorix.com", STATUS_FILE_PATH, "HEAD"), env);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), "");
});

test("the status file answers while maintenance is on", async (t) => {
  const realNow = Date.now;
  Date.now = () => NOW + MIN;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  kv.data.set(
    MAINTENANCE_KEYS.manual,
    JSON.stringify({
      on: true,
      until: new Date(NOW + 3600_000).toISOString(),
      reason: "Upgrade",
      by: "Ops",
      at: new Date(NOW).toISOString(),
      audited: true,
    }),
  );
  const env: Env = { EDGE_ENV: "staging", MAINTENANCE: kv, CONSOLE: app("console") };
  assert.equal((await handle(get("staging.console.academorix.com", "/"), env)).status, 503);
  const res = await handle(get("staging.console.academorix.com"), env);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get(EDGE_HEADER), "status");
});

test("other hosts and methods never get the edge's status file", async () => {
  const kv = await seeded();
  const web = app("web");
  const docs = app("docs");
  const consoleApp = app("console");
  const env: Env = {
    EDGE_ENV: "staging",
    MAINTENANCE: kv,
    WEB: web,
    DOCS: docs,
    CONSOLE: consoleApp,
  };
  assert.equal((await handle(get("staging.academorix.com"), env)).headers.get(EDGE_HEADER), "web");
  assert.equal(
    (await handle(get("staging.help.academorix.com"), env)).headers.get(EDGE_HEADER),
    "docs",
  );
  // POST is not a read: the console's Worker answers it.
  const post = await handle(get("staging.console.academorix.com", STATUS_FILE_PATH, "POST"), env);
  assert.equal(post.headers.get(EDGE_HEADER), "console");
});

test("a stale answer, no answer and no binding are served as operational (no banner on a guess)", async (t) => {
  const realNow = Date.now;
  t.after(() => {
    Date.now = realNow;
  });
  const kv = await seeded();
  Date.now = () => NOW + STALE_MS + MIN;
  const stale = await (
    await handle(get("staging.console.academorix.com"), { EDGE_ENV: "staging", MAINTENANCE: kv })
  ).json();
  assert.equal(stale.state, "operational");
  resetStatusCache();
  const none = await (
    await handle(get("staging.console.academorix.com"), {
      EDGE_ENV: "staging",
      MAINTENANCE: memoryKv(),
    })
  ).json();
  assert.equal(none.state, "operational");
  assert.equal(none.url, STATUS_URL);
  resetStatusCache();
  const unbound = await (
    await handle(get("staging.console.academorix.com"), { EDGE_ENV: "staging" })
  ).json();
  assert.equal(unbound.state, "operational");
});

test("the client copy of the status file's path and status page match the edge's", () => {
  assert.equal(client.STATUS_FILE_PATH, STATUS_FILE_PATH);
  assert.equal(client.STATUS_URL, STATUS_URL);
  // Every state the edge writes is one the client reads.
  for (const xml of [rss(investigating), LIVE, rss()]) {
    const f = parse(xml)!;
    assert.deepEqual(client.parseStatusFile(JSON.parse(JSON.stringify(f))), f);
  }
});

test("both environments name the public status feed (no token anywhere)", () => {
  const text = readFileSync(join(import.meta.dirname, "..", "wrangler.jsonc"), "utf8");
  const urls = [...text.matchAll(/"STATUS_FEED_URL":\s*"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(urls.length, 2);
  for (const u of urls) assert.equal(u, DEFAULT_FEED_URL);
  assert.doesNotMatch(text, /BETTER_?STACK|BETTERSTACK_TOKEN|STATUS_TOKEN/i);
});
