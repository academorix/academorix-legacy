// `pnpm --filter @academorix/docs test`: the Developers tab is read from the generated API catalogue
// (ACA-2680 item 4, CTO ruling 29 Nov 2026; ADR 0050), never typed by hand.
//   - the generated pages, facts and OpenAPI file are current (scripts/developers-gen.mjs --check)
//   - every endpoint, operation, event, object and code sample a page renders is in the catalogue:
//     docs/api/actions.json (key, method, path, permission), tests/e2e/api/inventory.json (fields,
//     request bodies, response shapes, Idempotency-Key), docs/api/events.json and the webhooks
//     service's own event list; a page naming anything else fails (the checker is tested on one)
//   - the words cover every field, parameter, event field and MCP tool in en, ar and ru, and name
//     nothing the catalogue lacks; no address or path is written in the words
//   - the MCP tools table says "Needs" and each tool's permission key, as the MCP server checks it
//   - the tab is Beta (lib/product-stages.ts); what academies can't use today says "by invitation"
//   - the changelog points only at catalogue operations, and each day is its commit's (git)
import "./tsx-hooks.mjs";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../..");
const content = join(app, "content", "docs", "developers");
const LANGS = ["en", "ar", "ru"];

const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const actions = json("docs/api/actions.json").actions;
const inventory = json("tests/e2e/api/inventory.json").endpoints;
const events = json("docs/api/events.json").topics;
const iamKeys = new Set(
  Object.keys(
    JSON.parse(readFileSync(join(app, "lib", "product-facts.generated.json"), "utf8")).permissions,
  ),
);
const webhookDomain = readFileSync(join(root, "services/platform/webhooks/domain.ts"), "utf8");
const mcpSource = readFileSync(join(root, "services/insights/assistant/mcp.ts"), "utf8");

const { DEV } = await import("../lib/developers.ts");
const { DEV_COPY, DEV_PAGES } = await import("../lib/developers-copy.ts");
const { DEV_CHANGELOG } = await import("../lib/developers-changelog.ts");
const { PRODUCT_STAGES } = await import("../lib/product-stages.ts");
const { productBadge } = await import("../lib/help-nav.ts");
const { SHELL } = await import("../lib/shell-copy.ts");
const devParts = await import("../components/developer-parts.tsx");

/** Every file under `dir`, relative to the repository. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [relative(root, path)];
  });
}

const pages = files(content).filter((f) => f.endsWith(".mdx"));

// --- the catalogue's view of the wire --------------------------------------------------------------------

/** The exposed, authenticated action at `method path`, or undefined. */
const actionAt = (method, path) =>
  actions.find(
    (a) =>
      a.endpoint.expose &&
      a.endpoint.auth &&
      a.endpoint.method === method &&
      a.endpoint.path === path,
  );

/** The inventory row at `method path`, or undefined. */
const wireAt = (method, path) =>
  inventory.find((e) => e.path === path && e.methods.includes(method));

/** A concrete path (`/webhooks/endpoints/$ID/test`) matched against the catalogue's `:param` paths. */
function catalogPath(method, concrete) {
  const segments = concrete.split("/");
  return actions.find((a) => {
    if (!a.endpoint.expose || a.endpoint.method !== method) return false;
    const want = a.endpoint.path.split("/");
    return (
      want.length === segments.length &&
      want.every((s, i) =>
        s.startsWith(":") ? /^(\$[A-Z_]+|\$\{\w+\})$/.test(segments[i] ?? "") : s === segments[i],
      )
    );
  });
}

/** Every key path of a JSON value (`items.id`), array items under their parent's name. */
function keyPaths(value, prefix = "") {
  if (Array.isArray(value)) return value.flatMap((v) => keyPaths(v, prefix));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => {
      const path = prefix ? `${prefix}.${k}` : k;
      return [path, ...keyPaths(v, path)];
    });
  return [];
}

/** Every key path a JSON schema node from the inventory allows. */
function schemaPaths(node, prefix = "") {
  if (!node || typeof node !== "object") return [];
  if (node.type === "array") return schemaPaths(node.items, prefix);
  if (node.type === "object" && node.properties)
    return Object.entries(node.properties).flatMap(([k, v]) => {
      const path = prefix ? `${prefix}.${k}` : k;
      return [path, ...schemaPaths(v, path)];
    });
  if (node.type === "object" && node.additionalProperties)
    return schemaPaths(node.additionalProperties, prefix ? `${prefix}.*` : "*");
  return [];
}

/** Whether every key path of `example` is one the schema allows (`*` stands for any map key). */
function unknownKeys(example, allowed) {
  const ok = new Set(allowed);
  return keyPaths(example).filter((p) => {
    if (ok.has(p)) return false;
    const parts = p.split(".");
    return !allowed.some((a) => {
      const want = a.split(".");
      return want.length === parts.length && want.every((w, i) => w === "*" || w === parts[i]);
    });
  });
}

// --- the checker: what a page renders, against the catalogue -----------------------------------------------

/**
 * Every claim a developer page makes about the API that the catalogue does not back: endpoint bars,
 * operations, events, objects, the URLs, methods, headers and bodies of its code samples and its JSON
 * examples. Empty when the page is whole.
 */
function unbacked(source) {
  const out = [];
  const operation = /operation="([^"]+)"/.exec(source)?.[1];
  const op = operation ? actions.find((a) => a.key === operation) : undefined;
  if (operation && !op) out.push(`operation ${operation} is not in docs/api/actions.json`);

  for (const m of source.matchAll(
    /<Endpoint method="([A-Z]+)" path="([^"]+)"(?: needs="([^"]+)")? \/>/g,
  )) {
    const [, method, path, needs] = m;
    const action = actionAt(method, path);
    if (!action)
      out.push(`endpoint ${method} ${path} is not an exposed action in docs/api/actions.json`);
    else if (op && action.key !== op.key) out.push(`endpoint ${method} ${path} is not ${op.key}`);
    if (needs && (!action?.permission.includes(needs) || !iamKeys.has(needs)))
      out.push(`endpoint ${method} ${path} needs ${needs}, which the catalogue does not say`);
  }

  for (const m of source.matchAll(/event="([^"]+)"/g)) {
    const type = m[1];
    const listed =
      events.some((t) => (t.webhookEvents ?? []).includes(type)) ||
      new RegExp(`type: "${type.replace(".", "\\.")}"`).test(webhookDomain);
    if (!listed) out.push(`event ${type} is not in docs/api/events.json or the webhooks service`);
  }

  for (const m of source.matchAll(/<ApiObject name="([^"]+)" \/>/g)) {
    const object = DEV.objects.find((o) => o.name === m[1]);
    const named =
      object &&
      inventory.some((e) => JSON.stringify(e.response ?? {}).includes(`"${object.schema}"`));
    if (!named) out.push(`object ${m[1]} is not a response shape in tests/e2e/api/inventory.json`);
  }

  // The code samples: the API's own URLs, their method, headers and body.
  // The default data region's API origin (packages/academorix/domain, read by the generator; the
  // first test proves the facts current).
  const base = DEV.base;
  for (const block of source.matchAll(/```(bash|js)\n([\s\S]*?)```/g)) {
    const code = block[2];
    for (const u of code.matchAll(/https:\/\/[^\s"'`]+/g)) {
      const url = u[0];
      if (!url.startsWith(`${base}/`)) {
        out.push(`sample calls ${url}, not the API base ${base}`);
        continue;
      }
      const method = /-X ([A-Z]+)/.exec(code)?.[1] ?? /method: "([A-Z]+)"/.exec(code)?.[1] ?? "GET";
      const action = catalogPath(method, url.slice(base.length));
      if (!action) {
        out.push(`sample ${method} ${url} is not an exposed action in docs/api/actions.json`);
        continue;
      }
      const wire = wireAt(method, action.endpoint.path);
      const sendsKey = /Idempotency-Key/.test(code);
      if (sendsKey !== Boolean(wire?.idempotencyKey))
        out.push(`sample ${method} ${url}: Idempotency-Key does not match the inventory`);
      // The curl body is JSON as sent (the JavaScript one is the same object, formatted as code).
      const body = /-d '([^']+)'/.exec(code)?.[1];
      if (body) {
        const fields = new Set(
          (wire?.fields ?? []).filter((f) => f.in === "body").map((f) => f.wireName),
        );
        for (const key of Object.keys(JSON.parse(body)))
          if (!fields.has(key))
            out.push(`sample ${method} ${url} sends ${key}, not a body field of it`);
      }
    }
  }

  // The JSON examples of an operation page: only keys its response shape has.
  if (op) {
    const wire = wireAt(op.endpoint.method, op.endpoint.path);
    const allowed = schemaPaths(wire?.response);
    for (const block of source.matchAll(/```json\n([\s\S]*?)```/g))
      for (const key of unknownKeys(JSON.parse(block[1]), allowed))
        out.push(
          `example key ${key} is not in ${op.key}'s response in tests/e2e/api/inventory.json`,
        );
  }
  return out;
}

test("the developer pages, facts and OpenAPI file are what the generator writes", () => {
  // The generator reads TypeScript sources Node can't strip, so it runs as its own process.
  const r = spawnSync(
    process.execPath,
    [
      "--no-warnings",
      "--experimental-transform-types",
      "--import",
      "../../tools/scripts/ts-resolve.mjs",
      "scripts/developers-gen.mjs",
      "--check",
    ],
    { cwd: app, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(pages.length, DEV_PAGES.length * LANGS.length);
});

test("every endpoint, event, object and example a developer page renders is in the catalogue", () => {
  for (const page of pages) {
    const source = readFileSync(join(root, page), "utf8");
    assert.deepEqual(unbacked(source), [], page);
  }
});

test("the checker fails on an endpoint or an example the catalogue does not have", () => {
  assert.notDeepEqual(unbacked('<Endpoint method="GET" path="/identity/api-keys/all" />'), []);
  assert.notDeepEqual(unbacked('<Endpoint method="DELETE" path="/webhooks/endpoints/:id" />'), []);
  assert.notDeepEqual(
    unbacked('<Endpoint method="GET" path="/webhooks/deliveries" needs="billing.manage" />'),
    [],
  );
  assert.notDeepEqual(unbacked('<ApiParams operation="webhooks.purge" />'), []);
  assert.notDeepEqual(unbacked('<EventDetails event="athlete.deleted" />'), []);
  assert.notDeepEqual(unbacked('<ApiObject name="Invoice" />'), []);
  const sample = (code) =>
    `<ApiParams operation="webhooks.listDeliveries" />\n\`\`\`bash\n${code}\n\`\`\``;
  assert.notDeepEqual(
    unbacked(sample('curl "https://api.academorix.com/webhooks/everything"')),
    [],
  );
  assert.notDeepEqual(unbacked(sample('curl "https://api.example.com/webhooks/deliveries"')), []);
  assert.notDeepEqual(
    unbacked(
      sample(`curl -X POST "https://api.academorix.com/webhooks/endpoints" -d '{"secret":"x"}'`),
    ),
    [],
  );
  assert.notDeepEqual(
    unbacked(
      '<ApiParams operation="webhooks.listDeliveries" />\n```json\n{ "items": [{ "body": "x" }] }\n```',
    ),
    [],
  );
  // And the real list-deliveries page is whole.
  const real = readFileSync(join(content, "webhooks", "list-deliveries.mdx"), "utf8");
  assert.deepEqual(unbacked(real), []);
});

test("the facts match the catalogue: each operation's method, path, permission and fields", () => {
  assert.match(DEV.base, /^https:\/\/api\./);
  assert.ok(DEV.operations.length >= 10);
  for (const op of DEV.operations) {
    const action = actions.find((a) => a.key === op.key);
    assert.ok(action, op.key);
    assert.equal(action.endpoint.method, op.method, op.key);
    assert.equal(action.endpoint.path, op.path, op.key);
    assert.ok(
      op.needs === null || (action.permission.includes(op.needs) && iamKeys.has(op.needs)),
      op.key,
    );
    const wire = wireAt(op.method, op.path);
    assert.ok(wire, `${op.key} is in the inventory`);
    assert.deepEqual(
      op.params.map((p) => `${p.in}:${p.name}:${p.required}`),
      wire.fields
        .filter((f) => f.in !== "header")
        .map((f) => `${f.in}:${f.wireName}:${f.required}`),
      op.key,
    );
    assert.equal(op.idempotencyKey, wire.idempotencyKey, op.key);
  }
  for (const e of DEV.events)
    assert.ok(new RegExp(`type: "${e.type.replace(".", "\\.")}"`).test(webhookDomain), e.type);
  const mcp = actions.find((a) => a.key === DEV.mcp.key);
  assert.equal(mcp?.endpoint.path, DEV.mcp.path);
  assert.equal(mcp?.endpoint.method, DEV.mcp.method);
});

test("the words cover every field, parameter and tool in en, ar and ru, and name nothing else", () => {
  const flat = (fields, prefix = "") =>
    fields.flatMap((f) => {
      const path = prefix ? `${prefix}.${f.name}` : f.name;
      return [path, ...(f.type === "object" && f.properties ? flat(f.properties, path) : [])];
    });
  const eventFields = [...new Set(DEV.events.flatMap((e) => flat(e.body.properties ?? [])))].sort();
  for (const lang of LANGS) {
    const copy = DEV_COPY[lang];
    for (const page of DEV_PAGES)
      assert.ok(copy.pages[page]?.title, `${lang}: ${page} has a title`);
    for (const op of DEV.operations)
      for (const p of op.params)
        assert.ok(copy.params[op.key]?.[p.name], `${lang}: ${op.key} ${p.name} has a line`);
    for (const [key, words] of Object.entries(copy.params)) {
      const op = DEV.operations.find((o) => o.key === key);
      assert.ok(op, `${lang}: params names ${key}, which is not a public operation`);
      for (const name of Object.keys(words))
        assert.ok(
          op.params.some((p) => p.name === name),
          `${lang}: ${key} has no parameter ${name}`,
        );
    }
    for (const o of DEV.objects) {
      const fields = flat(o.shape.properties ?? []).sort();
      assert.deepEqual(
        Object.keys(copy.objects[o.name] ?? {}).sort(),
        fields,
        `${lang}: ${o.name}`,
      );
    }
    assert.deepEqual(
      Object.keys(copy.events.fields).sort(),
      eventFields,
      `${lang}: the event fields' words are the events' fields`,
    );
    assert.deepEqual(Object.keys(copy.events.headers).sort(), [...DEV.webhooks.headers].sort());
    assert.deepEqual(
      Object.keys(copy.mcp.toolText).sort(),
      DEV.mcp.tools.map((t) => t.name).sort(),
      `${lang}: one line per MCP tool`,
    );
  }
});

test("the words never write an address or an API path by hand", () => {
  const strings = (node) =>
    typeof node === "string"
      ? [node]
      : node && typeof node === "object"
        ? Object.values(node).flatMap(strings)
        : [];
  for (const lang of LANGS)
    for (const text of strings(DEV_COPY[lang])) {
      assert.doesNotMatch(text, /\/(identity|webhooks|assistant)\//, `${lang}: "${text}"`);
      assert.doesNotMatch(
        text.replace("https://your-endpoint.example", ""),
        /https?:\/\//,
        `${lang}: "${text}"`,
      );
    }
});

test("the MCP tools table says Needs and the permission key the server checks", () => {
  const permission = Object.fromEntries(
    [
      ...(/MCP_TOOL_PERMISSION[^=]*=\s*\{([^}]*)\}/.exec(mcpSource)?.[1] ?? "").matchAll(
        /(\w+): "([^"]+)"/g,
      ),
    ].map((m) => [m[1], m[2]]),
  );
  assert.ok(Object.keys(permission).length >= 5);
  for (const tool of DEV.mcp.tools) assert.equal(tool.needs, permission[tool.name], tool.name);
  for (const lang of LANGS) {
    assert.ok(SHELL[lang].developers.needs, `${lang}: the Needs word`);
    const html = renderToStaticMarkup(h(devParts.McpServer, { lang }));
    assert.ok(html.includes(`>${SHELL[lang].developers.needs}<`), `${lang}: the Needs column`);
    for (const tool of DEV.mcp.tools) {
      assert.ok(html.includes(`>${tool.name}</code>`), `${lang}: ${tool.name}`);
      assert.ok(
        html.includes(`>${tool.needs}</code>`),
        `${lang}: ${tool.name} needs ${tool.needs}`,
      );
    }
  }
});

test("the tab is Beta and what academies can't use today says by invitation", () => {
  assert.equal(PRODUCT_STAGES.developers, "beta");
  assert.equal(productBadge("developers"), "beta");
  const invitation = { en: /by invitation/i, ar: /بدعوة/, ru: /по приглашению/i };
  for (const lang of LANGS) {
    const copy = DEV_COPY[lang];
    assert.match(copy.home.invitation, invitation[lang], `${lang}: the badge`);
    assert.match(copy.intro.sdkText, invitation[lang], `${lang}: the SDK`);
    assert.match(copy.home.blocks.sdk.text, invitation[lang], `${lang}: the SDK block`);
    assert.match(copy.mcp.signInText, invitation[lang], `${lang}: OAuth sign-in`);
    const home = renderToStaticMarkup(h(devParts.DevelopersHome, { lang }));
    assert.ok(home.includes(copy.home.invitation), `${lang}: the home shows By invitation`);
    assert.match(home, /data-tone="beta"/, `${lang}: the home shows Beta`);
    assert.ok(home.includes(`href="/developers/openapi-v1.json"`), `${lang}: Download OpenAPI`);
    for (const e of DEV.events) assert.ok(home.includes(`>${e.type}</code>`), `${lang}: ${e.type}`);
  }
});

test("the changelog points at catalogue operations, each on its commit's day", () => {
  const shallow =
    spawnSync("git", ["rev-parse", "--is-shallow-repository"], {
      cwd: root,
      encoding: "utf8",
    }).stdout.trim() === "true";
  for (const entry of DEV_CHANGELOG) {
    if (entry.ref.kind === "operation")
      assert.ok(
        actions.some((a) => a.key === entry.ref.key && a.endpoint.expose),
        `${entry.id}: ${entry.ref.key} is an exposed action`,
      );
    for (const lang of LANGS)
      assert.ok(DEV_COPY[lang].changelog.entries[entry.id], `${lang}: ${entry.id}`);
    const log = spawnSync("git", ["log", "-1", "--format=%cs", entry.commit], {
      cwd: root,
      encoding: "utf8",
    });
    // A shallow CI clone lacks old commits; the full-history runs (full-checks.yml) prove each day.
    if (log.status !== 0)
      assert.ok(shallow, `${entry.id}: commit ${entry.commit} is in the history`);
    else
      assert.equal(
        log.stdout.trim(),
        entry.day,
        `${entry.id}: ${entry.commit} landed on ${entry.day}`,
      );
  }
  const days = DEV_CHANGELOG.map((e) => e.day);
  assert.deepEqual(days, [...days].sort().reverse(), "newest first");
});
