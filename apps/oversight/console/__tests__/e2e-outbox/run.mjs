#!/usr/bin/env node
/*
 * The two-tab outbox journey (ACA-917): one browser context, the same official signed in on two pages, one store
 * (the encrypted device vault in the context's storage).
 * Chromium drives the inspector app's own outbox pieces (harness.ts, served by Vite from this folder) against a
 * server that keeps what it was sent the way the real one does (by the idempotency key: a key it has already
 * applied is answered again and applied never twice), and the journey checks what the leader lock promises:
 *
 *   1. the two pages open; exactly one of them leads (holds the official's Web Lock);
 *   2. offline, the page that does NOT lead queues 3 items; online again, exactly 3 requests reach the server, all
 *      from the leading page, each key once, and every item reads "sent" on both pages;
 *   3. offline again, 3 more items are queued; the leading page is closed; the other page takes the lead, and
 *      online again the server applies exactly 3 more: no key is applied twice. A request the closing page had
 *      in flight may still land as it goes (Chromium lets it out while the page is torn down); the new leader
 *      sends that item again under the same key, which the server answers without applying it twice. The
 *      journey allows only that: at most one replay, of a key the old leader sent while it closed.
 *
 *   node apps/oversight/console/__tests__/e2e-outbox/run.mjs          (OUTBOX_E2E_TRACE=1 prints the timings)
 *
 * No dependency of its own: Playwright is the one `apps/academorix/journeys` installs (as `__tests__/e2e-auth/run.mjs`).
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { createServer, defaultClientConditions } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(here, "..", "..", "..", "e2e", "package.json"))(
  "@playwright/test",
);
const PORT = Number(process.env.OUTBOX_E2E_PORT ?? 3407);

const t0 = Date.now();
const mark = (what) => {
  if (process.env.OUTBOX_E2E_TRACE) console.log(`${Date.now() - t0} ms ${what}`);
};

/** Every request that reached the server, in order. */
const requests = [];
/** What the server applied: one entry per key, the first request that carried it. */
const applied = new Map();
let probes = 0;

const server = await createServer({
  root: here,
  configFile: false,
  // The workspace packages from their source, as the app's own config reads them (the device vault).
  resolve: { conditions: ["academorix-source", ...defaultClientConditions] },
  logLevel: "warn",
  server: { port: PORT, strictPort: true, host: "127.0.0.1" },
  plugins: [
    {
      name: "outbox-journey-server",
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (req.url === "/__outbox/probe") {
            probes += 1;
            res.statusCode = 204;
            res.end();
            return;
          }
          if (req.url !== "/__outbox/send" || req.method !== "POST") {
            next();
            return;
          }
          let body = "";
          req.on("data", (chunk) => (body += chunk));
          req.on("end", () => {
            const { key, tab } = JSON.parse(body);
            const header = req.headers["idempotency-key"];
            const replay = applied.has(header);
            requests.push({ key, tab, header, replay, at: Date.now() - t0 });
            if (!replay) applied.set(header, { key, tab });
            res.statusCode = 200;
            res.setHeader("content-type", "application/json");
            res.end("{}");
          });
        });
      },
    },
  ],
});
await server.listen();
const base = `http://127.0.0.1:${PORT}/index.html?owner=off_journey`;

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, check, ms = 20_000) => {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`Timed out waiting for: ${what}`);
    await pause(100);
  }
};

const browser = await chromium.launch();
let failed = false;
try {
  const context = await browser.newContext();
  const pageA = await context.newPage();
  await pageA.goto(`${base}&tab=a`);
  const pageB = await context.newPage();
  await pageB.goto(`${base}&tab=b`);
  const state = (page) => page.evaluate(() => window.outboxHarness.state());
  const leaders = async () =>
    [(await state(pageA)).leader, (await state(pageB)).leader].filter(Boolean).length;

  // 1. One leader.
  await until(
    "both pages ready",
    async () => (await state(pageA)).ready && (await state(pageB)).ready,
  );
  await until("one page leads", async () => (await leaders()) === 1);
  const aLeads = (await state(pageA)).leader;
  const [leaderPage, followerPage] = aLeads ? [pageA, pageB] : [pageB, pageA];
  const [leaderTab, followerTab] = aLeads ? ["a", "b"] : ["b", "a"];

  // 2. Three items queued offline by the page that does not lead, sent once each by the leader.
  mark("offline, queue the first three");
  await context.setOffline(true);
  assert.equal(
    await followerPage.evaluate(() => window.outboxHarness.enqueue(3, "first")),
    3,
    "three items queued",
  );
  await until(
    "the leader sees the three queued items",
    async () => (await state(leaderPage)).states.length === 3,
  );
  assert.equal(requests.length, 0, "nothing reaches the server while offline");
  mark("online");
  await context.setOffline(false);
  await until("three sends reach the server", async () => requests.length >= 3);
  await until(
    "every item reads sent on both pages",
    async () =>
      (await state(leaderPage)).states.every((s) => s === "sent") &&
      (await state(followerPage)).states.every((s) => s === "sent"),
  );
  await pause(1_500); // a duplicate would land now
  assert.equal(requests.length, 3, "exactly three requests reached the server");
  assert.equal(applied.size, 3, "three items applied");
  assert.ok(
    requests.every((r) => r.header === r.key && !r.replay),
    "each request carries its own idempotency key, once",
  );
  assert.ok(
    requests.every((r) => r.tab === leaderTab),
    "only the leading page sent",
  );
  assert.equal(await leaders(), 1, "still exactly one leader");

  // 3. The leader goes away with items waiting; the other page takes over.
  mark("offline, queue the second three");
  await context.setOffline(true);
  await followerPage.evaluate(() => window.outboxHarness.enqueue(3, "second"));
  await until(
    "the leader sees the second three",
    async () => (await state(leaderPage)).states.length === 6,
  );
  const before = requests.length;
  mark("closing the leader");
  await leaderPage.close();
  mark("leader closed");
  await until("the other page takes the lead", async () => (await state(followerPage)).leader);
  mark("online again");
  await context.setOffline(false);
  await until("three more applied", async () => applied.size >= 6);
  await until("every item reads sent", async () =>
    (await state(followerPage)).states.every((s) => s === "sent"),
  );
  await pause(1_500);
  assert.equal(applied.size, 6, "six items applied in all: none twice after the takeover");
  const after = requests.slice(before);
  const fromOld = after.filter((r) => r.tab === leaderTab);
  const replays = after.filter((r) => r.replay);
  assert.ok(
    fromOld.length <= 1,
    "the closed page let out at most the one request it had in flight",
  );
  assert.ok(
    replays.length <= fromOld.length,
    "a replay only follows a request the closing page let out",
  );
  assert.ok(
    replays.every((r) => r.tab === followerTab && fromOld.some((o) => o.key === r.key)),
    "a replay is the new leader sending that same item again, under the same key",
  );
  assert.ok(
    after.filter((r) => !r.replay && r.tab === followerTab).length === 3 - fromOld.length,
    "the new leader sent the rest of the second three",
  );
  assert.equal(await state(followerPage).then((s) => s.leader), true, "the remaining page leads");
  console.log(
    `PASS outbox two tabs: ${applied.size} applied, ${requests.length} requests (${replays.length} same-key replay), one leader at a time, ${probes} probes`,
  );
} catch (error) {
  failed = true;
  console.error("FAIL outbox two tabs:", error);
  console.error("requests:", JSON.stringify(requests));
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
