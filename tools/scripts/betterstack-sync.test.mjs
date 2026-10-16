// node --test tools/scripts/betterstack-sync.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  BetterStack,
  changedFields,
  desiredMonitor,
  desiredMonitors,
  loadConfig,
  missingResources,
  monitorName,
  planMonitors,
  run,
  unwrap,
  validateConfig,
} from "./betterstack-sync.mjs";

const config = loadConfig();

test("the committed config has no problems", () => {
  assert.deepEqual(validateConfig(config), []);
});

test("validateConfig catches a typo before any API call", () => {
  const bad = structuredClone(config);
  bad.monitors[2].required_keyword = undefined;
  bad.monitors[0].urls.prod = "http://academorix.com/";
  bad.environments.prod.defaults.request_timeout = 60;
  bad.environments.staging.defaults.regions = ["eu"];
  bad.statusPage.resources.push({ monitor: "nope", public_name: "x", widget_type: "plain" });
  const problems = validateConfig(bad).join("\n");
  assert.match(problems, /keyword monitor without required_keyword/);
  assert.match(problems, /not https/);
  assert.match(problems, /request_timeout must not exceed check_frequency/);
  assert.match(problems, /at least two regions/);
  assert.match(problems, /unknown monitor nope/);
});

test("prod monitors page a person; staging only emails and pushes", () => {
  const prod = desiredMonitor(config, "prod", config.monitors[0]);
  const staging = desiredMonitor(config, "staging", config.monitors[0]);
  assert.equal(prod.call, true);
  assert.equal(prod.sms, true);
  assert.equal(staging.call, false);
  assert.equal(staging.sms, false);
  assert.equal(prod.critical_alert, true);
  assert.equal(staging.critical_alert, undefined);
  assert.ok(prod.check_frequency < staging.check_frequency);
  assert.deepEqual(prod.regions, ["eu", "as"]);
  assert.equal(prod.pronounceable_name, monitorName(config, "prod", config.monitors[0]));
});

test("the API monitor is a keyword monitor on the public bootstrap route", () => {
  const api = desiredMonitor(
    config,
    "prod",
    config.monitors.find((m) => m.key === "api"),
  );
  assert.equal(api.monitor_type, "keyword");
  assert.equal(api.required_keyword, "generatedAt");
  assert.match(api.url, /^https:\/\/api\.academorix\.com\/config\/bootstrap\?/);
});

test("one monitor per surface per environment", () => {
  assert.equal(desiredMonitors(config).length, config.monitors.length * 2);
  assert.equal(desiredMonitors(config, "prod").length, config.monitors.length);
});

test("changedFields ignores case, array order and ids typed differently", () => {
  const desired = {
    http_method: "get",
    regions: ["eu", "as"],
    policy_id: "7",
    check_frequency: 30,
  };
  const existing = { http_method: "GET", regions: ["as", "eu"], policy_id: 7, check_frequency: 30 };
  assert.deepEqual(changedFields(desired, existing), {});
  assert.deepEqual(changedFields({ ...desired, check_frequency: 60 }, existing), {
    check_frequency: 60,
  });
});

test("changedFields sees a changed navigation link, not just a changed count", () => {
  const link = (text) => [{ text, href: "https://academorix.com" }];
  assert.deepEqual(
    changedFields(
      { navigation_links: link("Academorix") },
      { navigation_links: link("Academorix") },
    ),
    {},
  );
  assert.deepEqual(
    changedFields({ navigation_links: link("Academorix") }, { navigation_links: link("Home") }),
    {
      navigation_links: link("Academorix"),
    },
  );
});

test("a field the API does not echo is only sent with --force", () => {
  assert.deepEqual(changedFields({ push: true }, {}), {});
  assert.deepEqual(changedFields({ push: true }, {}, { force: true }), { push: true });
});

test("planMonitors creates, updates, leaves ok and reports unmanaged monitors", () => {
  const wanted = desiredMonitors(config, "prod");
  const [landing, consoleM] = wanted;
  const existing = [
    { id: "1", attributes: { ...landing.body } },
    { id: "2", attributes: { ...consoleM.body, check_frequency: 300 } },
    { id: "9", attributes: { pronounceable_name: "Someone else's monitor" } },
  ];
  const { rows, unmanaged } = planMonitors(wanted, existing);
  assert.deepEqual(
    rows.map((r) => r.kind),
    ["ok", "update", "create"],
  );
  assert.deepEqual(rows[1].changes, { check_frequency: 30 });
  assert.deepEqual(unmanaged, ["Someone else's monitor"]);
});

test("unwrap accepts a bare or a data-wrapped create response", () => {
  assert.equal(unwrap({ data: { id: "1" } }).id, "1");
  assert.equal(unwrap({ id: "2", type: "status_page" }).id, "2");
});

test("missingResources only returns monitors not yet on the page", () => {
  const ids = { landing: "1", console: "2", api: "3" };
  const onPage = [{ attributes: { resource_type: "Monitor", resource_id: 2 } }];
  assert.deepEqual(
    missingResources(config, ids, onPage).map((r) => r.monitor),
    ["landing", "api"],
  );
});

/** A fake Better Stack: records the writes, serves the lists it is given. */
function fakeApi({ policies = [], monitors = [], pages = [] } = {}) {
  const writes = [];
  let nextId = 100;
  const fetchImpl = async (url, init) => {
    const { pathname } = new URL(url);
    const ok = (body, status = 200) => ({
      ok: true,
      status,
      text: async () => JSON.stringify(body),
    });
    if (init.method === "GET") {
      if (pathname === "/api/v3/policies")
        return ok({ data: policies, pagination: { next: null } });
      if (pathname === "/api/v2/monitors")
        return ok({ data: monitors, pagination: { next: null } });
      if (pathname === "/api/v2/status-pages")
        return ok({ data: pages, pagination: { next: null } });
      return ok({ data: [], pagination: { next: null } });
    }
    writes.push({ method: init.method, pathname, body: JSON.parse(init.body) });
    return ok({ data: { id: String(nextId++) } }, 201);
  };
  return { fetchImpl, writes };
}

test("BetterStack.list follows pagination and sends the bearer token", async () => {
  const seen = [];
  const bs = new BetterStack({
    base: "https://x.test",
    token: "sentinel-betterstack-ab12-never-printed",
    fetchImpl: async (url, init) => {
      seen.push([url, init.headers.Authorization]);
      const next = url.endsWith("page=2") ? null : "https://x.test/api/v2/monitors?page=2";
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ data: [{ id: url }], pagination: { next } }),
      };
    },
  });
  const all = await bs.list("/api/v2/monitors");
  assert.equal(all.length, 2);
  assert.ok(seen.every(([, auth]) => auth === "Bearer sentinel-betterstack-ab12-never-printed"));
});

test("an API error names the call but never the token", async () => {
  const bs = new BetterStack({
    base: "https://x.test",
    token: "sentinel-betterstack-cd34-never-printed",
    fetchImpl: async () => ({
      ok: false,
      status: 422,
      text: async () => JSON.stringify({ errors: { base: ["URL is invalid."] } }),
    }),
  });
  await assert.rejects(bs.call("POST", "/api/v2/monitors", {}), (e) => {
    assert.match(e.message, /POST \/api\/v2\/monitors → 422/);
    assert.doesNotMatch(e.message, /sentinel/);
    return true;
  });
});

test("run refuses without a token", async () => {
  await assert.rejects(
    run([], {}, () => {}),
    /BETTERSTACK_API_TOKEN is not set/,
  );
});

test("a dry run reads but writes nothing", async () => {
  // Dry run goes through the real BetterStack class, so stub the global fetch for this test.
  const { fetchImpl, writes } = fakeApi({
    policies: [{ id: "5", attributes: { name: config.environments.prod.escalationPolicy } }],
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    const lines = [];
    await run([], { BETTERSTACK_API_TOKEN: "sentinel-betterstack-ef56-never-printed" }, (l) =>
      lines.push(l),
    );
    assert.equal(writes.length, 0);
    assert.match(lines.join("\n"), /DRY RUN/);
    assert.equal(lines.filter((l) => l.startsWith("monitor create")).length, 6);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("--apply creates the monitors with the policy attached, then the status page", async () => {
  const { fetchImpl, writes } = fakeApi({
    policies: [{ id: "5", attributes: { name: config.environments.prod.escalationPolicy } }],
  });
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    await run(
      ["--apply"],
      { BETTERSTACK_API_TOKEN: "sentinel-betterstack-0a78-never-printed" },
      () => {},
    );
    const monitorWrites = writes.filter((w) => w.pathname === "/api/v2/monitors");
    assert.equal(monitorWrites.length, 6);
    const prod = monitorWrites.filter((w) => w.body.pronounceable_name.includes(" prod "));
    assert.ok(prod.every((w) => w.body.policy_id === "5"));
    const staging = monitorWrites.filter((w) => w.body.pronounceable_name.includes(" staging "));
    assert.ok(staging.every((w) => w.body.policy_id === undefined));
    assert.equal(writes.filter((w) => w.pathname === "/api/v2/status-pages").length, 1);
    assert.equal(writes.filter((w) => /\/resources$/.test(w.pathname)).length, 3);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("run stops with instructions when the escalation policy does not exist", async () => {
  const { fetchImpl } = fakeApi();
  const realFetch = globalThis.fetch;
  globalThis.fetch = fetchImpl;
  try {
    await assert.rejects(
      run(
        ["--apply"],
        { BETTERSTACK_API_TOKEN: "sentinel-betterstack-1b89-never-printed" },
        () => {},
      ),
      /escalation policy "Academorix production" does not exist yet/,
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});
