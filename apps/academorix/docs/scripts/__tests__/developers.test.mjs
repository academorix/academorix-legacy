// `pnpm --filter @academorix/docs test`: the Developers tab is read from the generated API catalogue
// (ACA-2680 item 4, CTO ruling 29 Nov 2026; ADR 0050), never typed by hand.
//   - the generated pages, facts and OpenAPI file are current (scripts/developers-gen.mjs --check)
//   - every endpoint, operation, event, object and code sample a page renders is in the catalogue:
//     apps/academorix/docs/src/internal/api/actions.json (key, method, path, permission), apps/e2e/src/__tests__/api/inventory.json (fields,
//     request bodies, response shapes, Idempotency-Key), apps/academorix/docs/src/internal/api/events.json and the webhooks
//     service's own event list; a page naming anything else fails (the checker is tested on one)
//   - the words cover every field, parameter, event field and MCP tool in en, ar and ru, and name
//     nothing the catalogue lacks; no address or path is written in the words
//   - the MCP tools table says "Needs" and each tool's permission key, as the MCP server checks it
//   - the tab is Beta (lib/product-stages.ts); what academies can't use today says "by invitation"
//   - the changelog points only at catalogue operations, and each day is its commit's (git)
//   - the sidebar keeps the boards' order (DEV_PAGES) and links the introduction's own headings
//   - the Connectors page (ACA-2703) lists every connector an academy can set up today and none
//     that is "Coming soon", in the console's order and its catalogue's words, with set-up links
//     that are articles
import "../tsx-hooks.mjs";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs", "developers");
const LANGS = ["en", "ar", "ru"];

const json = (path) => JSON.parse(readFileSync(join(root, path), "utf8"));
const actions = json("apps/academorix/docs/src/internal/api/actions.json").actions;
const inventory = json("apps/e2e/src/__tests__/api/inventory.json").endpoints;
const events = json("apps/academorix/docs/src/internal/api/events.json").topics;
const iamKeys = new Set(
  Object.keys(
    JSON.parse(readFileSync(join(app, "src", "functions", "product-facts.generated.json"), "utf8"))
      .permissions,
  ),
);
const webhookDomain = readFileSync(
  join(root, "services/platform/webhooks/src/modules/webhooks/functions/domain.function.ts"),
  "utf8",
);
const mcpSource = readFileSync(
  join(root, "services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts"),
  "utf8",
);

const { DEV } = await import("../../src/functions/developers.ts");
const { DEV_COPY, DEV_PAGES, DEV_RECEIVER, DEV_SECTIONS, DEV_SIGNATURE_VALUE } =
  await import("../../src/functions/developers-copy.ts");
const { DEV_CHANGELOG } = await import("../../src/functions/developers-changelog.ts");
const { PRODUCT_STAGES } = await import("../../src/functions/product-stages.ts");
const { productBadge } = await import("../../src/functions/help-nav.ts");
const { SHELL } = await import("../../src/functions/shell-copy.ts");
const devParts = await import("../../src/components/brand-illustration/developer-parts.tsx");
const { flatten } = await import("../../src/functions/developers.ts");
const { developerMarkdown, UNRENDERED_PART } =
  await import("../../src/functions/developers-markdown.ts");
const { INTEGRATIONS } =
  await import("../../../../../packages/academorix/domain/src/core/integrations.ts");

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

/** Whether `type` is a webhook event: in apps/academorix/docs/src/internal/api/events.json or the webhooks service's own list. */
const isEvent = (type) =>
  events.some((t) => (t.webhookEvents ?? []).includes(type)) ||
  new RegExp(`type: "${type.replace(".", "\\.")}"`).test(webhookDomain);

/**
 * Every string under an event-type key (`events`, `eventType`) of a JSON value, at any depth (the
 * catalogue's `events` holds objects, searched in turn).
 */
function eventValues(value) {
  if (Array.isArray(value)) return value.flatMap(eventValues);
  if (!value || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([k, v]) =>
    k === "events" || k === "eventType"
      ? [v].flat().flatMap((x) => (typeof x === "string" ? [x] : eventValues(x)))
      : eventValues(v),
  );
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
  if (operation && !op)
    out.push(`operation ${operation} is not in apps/academorix/docs/src/internal/api/actions.json`);

  for (const m of source.matchAll(
    /<Endpoint method="([A-Z]+)" path="([^"]+)"(?: needs="([^"]+)")? \/>/g,
  )) {
    const [, method, path, needs] = m;
    const action = actionAt(method, path);
    if (!action)
      out.push(
        `endpoint ${method} ${path} is not an exposed action in apps/academorix/docs/src/internal/api/actions.json`,
      );
    else if (op && action.key !== op.key) out.push(`endpoint ${method} ${path} is not ${op.key}`);
    if (needs && (!action?.permission.includes(needs) || !iamKeys.has(needs)))
      out.push(`endpoint ${method} ${path} needs ${needs}, which the catalogue does not say`);
  }

  for (const m of source.matchAll(/event="([^"]+)"/g))
    if (!isEvent(m[1]))
      out.push(
        `event ${m[1]} is not in apps/academorix/docs/src/internal/api/events.json or the webhooks service`,
      );

  for (const m of source.matchAll(/<ApiSampleLabel kind="object" name="([^"]+)" \/>/g))
    if (!DEV.objects.some((o) => o.name === m[1]))
      out.push(`sample label names ${m[1]}, not an object of the reference`);

  for (const m of source.matchAll(/<ApiObject name="([^"]+)" \/>/g)) {
    const object = DEV.objects.find((o) => o.name === m[1]);
    const named =
      object &&
      inventory.some((e) => JSON.stringify(e.response ?? {}).includes(`"${object.schema}"`));
    if (!named)
      out.push(
        `object ${m[1]} is not a response shape in apps/e2e/src/__tests__/api/inventory.json`,
      );
  }

  // The code samples: the API's own URLs, their method, headers and body.
  // The default data region's API origin (packages/academorix/domain, read by the generator; the
  // first test proves the facts current).
  const base = DEV.base;
  for (const block of source.matchAll(/```(bash|js)\n([\s\S]*?)```/g)) {
    const code = block[2];
    for (const u of code.matchAll(/https:\/\/[^\s"'`]+/g)) {
      const url = u[0];
      // The reader's own address, only as the value of a body's webhook `url`.
      if (url === DEV_RECEIVER) {
        const inBody =
          code.includes(`"url":"${DEV_RECEIVER}"`) || code.includes(`url: "${DEV_RECEIVER}"`);
        if (!inBody) out.push(`sample calls ${url}, the reader's own address`);
        continue;
      }
      if (!url.startsWith(`${base}/`)) {
        out.push(`sample calls ${url}, not the API base ${base}`);
        continue;
      }
      const method = /-X ([A-Z]+)/.exec(code)?.[1] ?? /method: "([A-Z]+)"/.exec(code)?.[1] ?? "GET";
      const action = catalogPath(method, url.slice(base.length));
      if (!action) {
        out.push(
          `sample ${method} ${url} is not an exposed action in apps/academorix/docs/src/internal/api/actions.json`,
        );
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
        const sent = JSON.parse(body);
        for (const key of Object.keys(sent))
          if (!fields.has(key))
            out.push(`sample ${method} ${url} sends ${key}, not a body field of it`);
        for (const type of eventValues(sent))
          if (!isEvent(type)) out.push(`sample ${method} ${url} sends event ${type}, not an event`);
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
          `example key ${key} is not in ${op.key}'s response in apps/e2e/src/__tests__/api/inventory.json`,
        );
  }
  // Any JSON example names only real events.
  for (const block of source.matchAll(/```json\n([\s\S]*?)```/g))
    for (const type of eventValues(JSON.parse(block[1])))
      if (!isEvent(type)) out.push(`example names event ${type}, not an event`);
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
      "../../../packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs",
      "scripts/developers-gen.mjs",
      "--check",
    ],
    { cwd: app, encoding: "utf8" },
  );
  assert.equal(r.status, 0, `${r.stdout}${r.stderr}`);
  assert.equal(pages.length, DEV_PAGES.length * LANGS.length);
});

test("no public developer page or generated file names the internal collection (ACA-3040)", async () => {
  // check-public-build finds a path of src/internal in the build output; the frontmatter `sources` and the
  // facts' $comment are published, so they list public files only (the catalogues have no public copy).
  const { INTERNAL_PATH, publicSources } = await import("../public-sources.mjs");
  for (const page of pages) {
    const front = readFileSync(join(root, page), "utf8").split("\n---\n")[0];
    assert.ok(front.includes("\nsources:\n  - "), `${page}: sources lists at least one file`);
    assert.ok(!front.includes("src/internal"), `${page}: frontmatter names src/internal`);
  }
  const facts = readFileSync(join(app, "src", "functions", "developers.generated.json"), "utf8");
  assert.ok(!facts.includes("src/internal"), "developers.generated.json names src/internal");
  assert.deepEqual(publicSources("p", ["a.ts", "a.ts", "b.ts"]), ["a.ts", "b.ts"]);
  assert.throws(() => publicSources("p", [`${INTERNAL_PATH}api/actions.json`, "a.ts"]), /internal/);
  assert.throws(() => publicSources("p", []), /no public source/);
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
  // A sample body naming an event the service lacks, or the reader's address outside a body.
  assert.notDeepEqual(
    unbacked(
      sample(
        `curl -X POST "https://api.academorix.com/webhooks/endpoints" -H "Idempotency-Key: $(uuidgen)" -d '{"url":"${DEV_RECEIVER}","events":["athlete.deleted"]}'`,
      ),
    ),
    [],
  );
  assert.notDeepEqual(unbacked(sample(`curl "${DEV_RECEIVER}"`)), []);
  assert.notDeepEqual(
    unbacked('```json\n{ "items": [{ "eventType": "athlete.deleted" }] }\n```'),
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
      assert.doesNotMatch(text.replace(DEV_RECEIVER, ""), /https?:\/\//, `${lang}: "${text}"`);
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

test("the sidebar keeps the boards' order and links the introduction's own headings", () => {
  // The operations, and each section's pages, follow DEV_PAGES (the HelpApiIntro board).
  const at = (op) => DEV_PAGES.findIndex((p) => p === `${op.group}/${op.slug}`);
  const order = DEV.operations.map(at);
  assert.ok(!order.includes(-1), "every operation has a page");
  assert.deepEqual(
    order,
    [...order].sort((a, b) => a - b),
    "operations in the sidebar's order",
  );
  assert.deepEqual(
    DEV.operations.filter((op) => op.group === "webhooks").map((op) => op.key),
    [
      "webhooks.catalog",
      "webhooks.listEndpoints",
      "webhooks.createEndpoint",
      "webhooks.updateEndpoint",
      "webhooks.sendTest",
      "webhooks.rotateSecret",
      "webhooks.listDeliveries",
      "webhooks.replayDelivery",
    ],
    "the webhooks group as the board draws it",
  );
  for (const lang of LANGS) {
    const suffix = lang === "en" ? "" : `.${lang}`;
    for (const section of DEV_SECTIONS) {
      const { pages: listed } = JSON.parse(
        readFileSync(join(content, section, `meta${suffix}.json`), "utf8"),
      );
      const names = listed.filter((p) => !p.startsWith("["));
      assert.deepEqual(
        names,
        DEV_PAGES.filter((p) => p.startsWith(`${section}/`)).map((p) => p.split("/")[1]),
        `${lang}: ${section}`,
      );
    }
    // Get started: the introduction, then its headings, each a link to an id the intro renders.
    const { pages: start } = JSON.parse(
      readFileSync(join(content, "get-started", `meta${suffix}.json`), "utf8"),
    );
    const intro = renderToStaticMarkup(h(devParts.ApiIntro, { lang }));
    const links = start.filter((p) => p.startsWith("["));
    assert.deepEqual(
      links.map((l) => /#([a-z-]+)\)$/.exec(l)?.[1]),
      ["authentication", "pagination", "errors"],
    );
    for (const link of links) {
      const [, words, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(link) ?? [];
      const id = href?.split("#")[1];
      assert.ok(href?.startsWith(`/${lang}/developers/get-started/introduction#`), link);
      assert.ok(intro.includes(`<h2 id="${id}">${words}</h2>`), `${lang}: ${link}`);
    }
  }
});

test("a sample sends what the API takes: a real event and the reader's own address", () => {
  const create = readFileSync(join(content, "webhooks", "create-endpoint.mdx"), "utf8");
  const [type] = DEV.events.map((e) => e.type);
  assert.ok(create.includes(`"url":"${DEV_RECEIVER}"`), "curl sends the reader's address");
  assert.ok(create.includes(`"events":["${type}"]`), "curl sends a real event");
  assert.ok(create.includes(`url: "${DEV_RECEIVER}"`), "JavaScript sends the reader's address");
  const deliveries = readFileSync(join(content, "webhooks", "list-deliveries.mdx"), "utf8");
  assert.ok(deliveries.includes(`"eventType": "${type}"`), "a delivery names a real event");
  for (const page of pages)
    assert.doesNotMatch(
      readFileSync(join(root, page), "utf8"),
      /"(url|eventType)": "string"|"events": \[\s*"string"/,
      `${page}: a bare type where the catalogue names the value`,
    );
});

test("the code panel labels each sample as the boards do, in every language", () => {
  for (const page of pages) {
    const source = readFileSync(join(root, page), "utf8");
    const label = (kind) => source.includes(`<ApiSampleLabel kind="${kind}"`);
    if (/<ApiParams operation=/.test(source)) assert.ok(label("request"), `${page}: Request`);
    if (/<EventDetails event=/.test(source))
      assert.ok(label("example"), `${page}: Example request`);
    const object = /<ApiObject name="([^"]+)" \/>/.exec(source)?.[1];
    if (object)
      assert.ok(
        source.includes(`<ApiSampleLabel kind="object" name="${object}" />`),
        `${page}: The ${object} object`,
      );
  }
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      h(devParts.ApiSampleLabel, { lang, kind: "object", name: "ApiKey" }),
    );
    assert.ok(html.includes(`<code dir="ltr">ApiKey</code>`), `${lang}: the object's name in mono`);
    assert.doesNotMatch(html, /\{name\}/, `${lang}: the slot is filled`);
    for (const words of Object.values(DEV_COPY[lang].ref.sample))
      assert.ok(words.trim(), `${lang}: every label has words`);
  }
});

// --- a developer page as Markdown ------------------------------------------------------------------------

const FENCE = /^\s*(```|~~~)/;

/**
 * A page's body with its frontmatter gone, as the .md route gets it; `compact` also drops the blank
 * lines outside code, as Fumadocs' processed Markdown does inside a part (`<Tab>` then the fence).
 */
function bodyOf(file, compact) {
  const body = readFileSync(join(root, file), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
  if (!compact) return body;
  let fenced = false;
  const kept = [];
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) fenced = !fenced;
    else if (!fenced && line.trim() === "") continue;
    kept.push(line);
  }
  return kept.join("\n");
}

/** The lines of a Markdown text outside its code blocks. */
function proseOf(md) {
  let fenced = false;
  return md
    .split("\n")
    .filter((line) => {
      if (FENCE.test(line)) {
        fenced = !fenced;
        return false;
      }
      return !fenced;
    })
    .join("\n");
}

const pathsOf = (fields) => flatten(fields).map((f) => f.path);

test("an event page draws the signature's value in code, in every language", () => {
  for (const lang of LANGS) {
    const [event] = DEV.events;
    const html = renderToStaticMarkup(h(devParts.EventDetails, { lang, event: event.type }));
    assert.ok(
      html.includes(
        `<code dir="ltr">${DEV_SIGNATURE_VALUE.replace("<", "&lt;").replace(">", "&gt;")}</code>`,
      ),
      `${lang}: the value is in a code word`,
    );
    assert.ok(!html.includes("{signature}"), `${lang}: no slot is left`);
  }
});

/** A catalogue's values, however deep its JSON nests (packages/figentra/i18n/assets/lang/<lang>.json). */
function catalogueValues(lang) {
  const out = new Map();
  const walk = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object") walk(value, path);
      else out.set(path, value);
    }
  };
  walk(json(`packages/figentra/i18n/assets/lang/${lang}.json`), "");
  return out;
}

test("the Connectors page lists what an academy can connect today, in the console's own words", () => {
  const registry = readFileSync(
    join(root, "apps/academorix/console/src/components/dashboard/settings/connectors/registry.ts"),
    "utf8",
  );
  const order = JSON.parse(
    (/DISPLAY_ORDER[^=]*=\s*(\[[^\]]*\])/.exec(registry)?.[1] ?? "[]").replace(/,\s*\]/, "]"),
  );
  assert.ok(order.length > 0, "the console's display order");
  const built = order.filter((id) => INTEGRATIONS.some((i) => i.id === id && !i.soon));
  assert.deepEqual(
    DEV.connectors.items.map((c) => c.id),
    built,
    "every connector that is not Coming soon, in the console's order",
  );
  for (const i of INTEGRATIONS.filter((x) => x.soon))
    assert.ok(!DEV.connectors.items.some((c) => c.id === i.id), `${i.id} is Coming soon`);
  for (const c of DEV.connectors.items) {
    const domain = INTEGRATIONS.find((i) => i.id === c.id);
    assert.deepEqual(c.unlocks, [...domain.unlocks], `${c.id}: what it unlocks`);
    assert.equal(c.category, domain.category, `${c.id}: its category`);
    assert.match(registry, new RegExp(`name: ${JSON.stringify(c.name)}`), `${c.id}: its name`);
    if (c.guide)
      assert.ok(
        statSync(join(app, "src", "content", "docs", `${c.guide}.mdx`)).isFile(),
        `${c.id}: ${c.guide} is an article`,
      );
  }
  for (const lang of LANGS) {
    // Every word on the page but the copy's three lines is the console's, under its connectors keys.
    const values = new Set(
      [...catalogueValues(lang)]
        .filter(([key]) => key.startsWith("console.settings.connectors."))
        .map(([, value]) => value),
    );
    const labels = DEV.connectors.labels[lang];
    for (const text of Object.values(labels)) assert.ok(values.has(text), `${lang}: "${text}"`);
    for (const c of DEV.connectors.items) {
      const words = c.words[lang];
      assert.ok(words.does.length > 0 && words.access.length > 0, `${lang}: ${c.id} has words`);
      for (const text of [
        words.description,
        ...words.does,
        ...words.access,
        words.stops,
        words.keeps,
      ])
        assert.ok(values.has(text), `${lang}: ${c.id} "${text}" is the console's`);
    }
    const copy = DEV_COPY[lang].connectors;
    assert.ok(copy.lede && copy.soon, `${lang}: the opening lines`);
    assert.match(copy.guide, /\{name\}/, `${lang}: the set-up link names the connector`);
    const html = renderToStaticMarkup(h(devParts.DevConnectors, { lang }));
    assert.ok(html.includes(labels.secretsNote), `${lang}: the write-only note`);
    for (const c of DEV.connectors.items) {
      assert.ok(html.includes(`<h2 id="connector-${c.id}">${c.name}</h2>`), `${lang}: ${c.id}`);
      if (c.guide) assert.ok(html.includes(`href="/${lang}/${c.guide}"`), `${lang}: ${c.id} link`);
    }
  }
});

test("a developer page's Markdown carries what the page shows, never an unrendered part", () => {
  // The .md route draws the parts of a developer page (the Developers home tells an agent to read it).
  const route = readFileSync(
    join(app, "src", "app", "md", "[lang]", "[...slug]", "route.ts"),
    "utf8",
  );
  assert.match(route, /developerMarkdown\(processed, lang\)/, "the .md route draws the parts");
  // The checker sees a part it does not know.
  assert.match(proseOf(developerMarkdown('<ApiNew name="x" />', "en")), UNRENDERED_PART);
  for (const file of pages) {
    const lang = /\.(ar|ru)\.mdx$/.exec(file)?.[1] ?? "en";
    const copy = DEV_COPY[lang];
    const source = bodyOf(file, false);
    for (const compact of [false, true]) {
      const md = developerMarkdown(bodyOf(file, compact), lang);
      const prose = proseOf(md);
      const why = `${file}${compact ? " (processed)" : ""}`;
      assert.doesNotMatch(prose, UNRENDERED_PART, `${why}: a part's tag is left`);
      assert.doesNotMatch(prose, /^\s*<\/?[A-Z]/m, `${why}: a tag is left`);
      const has = (word, what) => assert.ok(md.includes(word), `${why}: ${what} ${word}`);
      for (const [, key] of source.matchAll(/<ApiParams operation="([^"]+)"/g)) {
        const op = DEV.operations.find((o) => o.key === key);
        assert.ok(op, `${why}: ${key}`);
        has(`\`${op.method} ${op.path}\``, "the endpoint");
        if (op.needs) has(`${SHELL[lang].developers.needs} \`${op.needs}\``, "what it needs");
        for (const p of op.params) has(`\`${p.name}\``, "a parameter");
        if (op.idempotencyKey) has("`Idempotency-Key`", "the header");
        has(`## ${copy.ref.responses}`, "the responses");
        has("`401`", "the 401");
      }
      for (const [, name] of source.matchAll(/<ApiObject name="([^"]+)"/g)) {
        const object = DEV.objects.find((o) => o.name === name);
        assert.ok(object, `${why}: ${name}`);
        for (const path of pathsOf(object.shape.properties ?? [])) has(`\`${path}\``, "a field");
      }
      for (const [, type] of source.matchAll(/<EventDetails event="([^"]+)"/g)) {
        const e = DEV.events.find((x) => x.type === type);
        assert.ok(e, `${why}: ${type}`);
        has(`\`POST ${DEV_RECEIVER}\``, "where it is sent");
        for (const header of DEV.webhooks.headers) has(`\`${header}\``, "a signing header");
        has(`\`${DEV_SIGNATURE_VALUE}\``, "the signature's value in code");
        assert.doesNotMatch(
          prose.replace(/`[^`\n]*`/g, ""),
          /<base64>/,
          `${why}: <base64> outside backticks`,
        );
        for (const path of pathsOf(e.body.properties ?? [])) has(`\`${path}\``, "a body field");
        has(copy.events.noPii, "the no-personal-data note");
      }
      if (/<ApiIntro\b/.test(source)) {
        for (const heading of ["baseUrl", "auth", "pagination", "writes", "errors"])
          has(`## ${copy.intro[heading]}`, "a heading");
        has(`\`${DEV.base}\``, "the base URL");
        has(`Bearer ${DEV.keyPrefix}`, "the key prefix");
        has("`Idempotency-Key`", "the header");
        for (const group of DEV.keyGroups) has(`\`${group}\``, "a key group");
        for (const op of DEV.operations.filter((o) => o.paginated))
          has(`(/${lang}/developers/${op.group}/${op.slug}.md)`, "a paged list's Markdown");
        has("/developers/openapi-v1.json", "the OpenAPI file");
        for (const page of DEV_PAGES.filter((pg) => pg !== "get-started/introduction"))
          has(`(/${lang}/developers/${page}.md)`, "a link to every other page's Markdown");
      }
      if (/<McpServer\b/.test(source)) {
        has(`\`${DEV.base}${DEV.mcp.path}\``, "the server address");
        has(`\`${DEV.mcp.header}\``, "the token header");
        for (const tool of DEV.mcp.tools) {
          has(`\`${tool.name}\``, "a tool");
          has(`${SHELL[lang].developers.needs} \`${tool.needs}\``, "what a tool needs");
        }
      }
      if (/<DevChangelog\b/.test(source))
        for (const entry of DEV_CHANGELOG) has(copy.changelog.entries[entry.id], "an entry");
      if (/<DevConnectors\b/.test(source))
        for (const c of DEV.connectors.items) {
          const words = c.words[lang];
          has(`## ${c.name}`, "a connector");
          for (const text of [words.description, ...words.does, ...words.access, words.stops])
            has(text, "a connector's words");
          has(words.keeps, "what is kept");
          if (c.guide) has(`(/${lang}/${c.guide}.md)`, "the set-up article's Markdown");
        }
    }
  }
});
