// The Developers tab, read from the generated API catalogue (ACA-2680 item 4; ADR 0050): nothing on a
// developer page is typed by hand but its words. Every endpoint, field, type, permission and example
// comes from the catalogues and the code they are generated from:
//
//   apps/academorix/docs/src/internal/api/actions.json          key, permission, risk, actors, idempotency, endpoint, tool
//   apps/e2e/src/__tests__/api/inventory.json   the wire: each field's name, place, type and whether it is required,
//                                  and the response's shape
//   apps/academorix/docs/src/internal/api/events.json           which topic feeds each webhook event, its version and delivery
//   services/platform/webhooks     the event bodies (the mappers' `data`, read by the TypeScript
//                                  checker), the signing headers, the attempt budget and the timeout
//   services/academorix/assistant    the MCP server: its tools, their connector scope, the header
//   packages/academorix/iam        the permission groups an API key can be given
//   packages/academorix/domain     the API origin of the default data region, and the integrations
//                                  directory (which connectors are built, what each unlocks)
//   apps/academorix/console …/connectors      the console's Connectors page: each connector's name, where it is
//                                  set up and the catalogue keys of its words
//   packages/figentra/i18n         those words in en, ar and ru, as the console shows them (ACA-2703)
//
// It writes lib/developers.generated.json (what the pages read), public/developers/openapi-v1.json
// (the "Download OpenAPI" file) and the pages under content/docs/developers in en, ar and ru, their
// titles from lib/developers-copy.ts. The public part of the API is the API keys and webhooks
// services' exposed endpoints (the boards' two groups); the rest of the catalogue stays internal.
//
//   pnpm --filter @academorix/docs developers:gen           write them
//   pnpm --filter @academorix/docs developers:gen --check   exit 1 when one is stale (scripts/developers.test.mjs)
//
// Run through packages/academorix/cli/src/core/scripts/structure/ts-resolve.script.mjs (the copy and the package sources are TypeScript). Reads
// files only: no network, no secret, no personal data.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

import { defaultDataRegion } from "../../../../packages/academorix/domain/src/core/platform/data-regions.ts";
import { INTEGRATIONS } from "../../../../packages/academorix/domain/src/core/integrations.ts";
import { API_KEY_GROUPS } from "../../../../packages/academorix/iam/src/core/access/api-keys.ts";
import {
  DEV_COPY,
  DEV_PAGE_UPDATED,
  DEV_PAGES,
  DEV_RECEIVER,
  DEV_SECTIONS,
  DEV_UPDATED,
} from "../src/functions/developers-copy.ts";

import { publicSources } from "./public-sources.mjs";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const LANGS = ["en", "ar", "ru"];

const read = (path) => readFileSync(join(root, path), "utf8");
const json = (path) => JSON.parse(read(path));

const ACTIONS = "apps/academorix/docs/src/internal/api/actions.json";
const INVENTORY = "apps/e2e/src/__tests__/api/inventory.json";
const EVENTS = "apps/academorix/docs/src/internal/api/events.json";
const WEBHOOK_DOMAIN =
  "services/platform/webhooks/src/modules/webhooks/functions/domain.function.ts";
const WEBHOOK_HANDLERS =
  "services/platform/webhooks/src/modules/webhooks/services/webhook-handlers.service.ts";
const WEBHOOK_DISPATCH =
  "services/platform/webhooks/src/modules/webhooks/listeners/dispatch.listener.ts";
const MCP = "services/academorix/assistant/src/modules/ai_consent/functions/mcp/billing-tools.ts";
const MCP_PROTOCOL =
  "services/academorix/assistant/src/modules/ai_consent/functions/mcp/protocol.ts";
const MCP_CONNECTOR =
  "services/academorix/assistant/src/modules/ai_consent/functions/mcp/legacy.ts";
const AI_PERMISSIONS = "packages/academorix/domain/src/core/site/ai-connector-scopes.ts";
const KEY_LOOKUP = "services/id/identity/src/modules/identity/services/api-key-lookup.service.ts";
const INTEGRATIONS_SOURCE = "packages/academorix/domain/src/core/integrations.ts";
const CONNECTORS =
  "apps/academorix/console/src/components/dashboard/settings/connectors/registry.ts";
const catalogueOf = (lang) => `packages/figentra/i18n/assets/lang/${lang}.json`;

/**
 * Where each connector's set-up is explained step by step: a Help Centre article, by its path
 * under content/docs. A connector without one has no link (the generator fails on a path that is
 * no article, in any language).
 */
export const CONNECTOR_GUIDES = {
  stripe: "pay/taking-payments/set-up-academorix-pay",
  calendar: "academorix/schedule/calendar-sync",
  webhooks: "developers/webhooks/create-endpoint",
};

/** The public groups: which actions each holds, by the catalogue's own fields. */
export const GROUPS = [
  { id: "api-keys", holds: (a) => a.endpoint.path.startsWith("/identity/api-keys") },
  { id: "webhooks", holds: (a) => a.service === "webhooks" },
];

/** The objects a reference page describes: the response shapes the API names. */
const OBJECTS = [
  { slug: "api-key-object", group: "api-keys", name: "ApiKey", schema: "ApiKeyView" },
  {
    slug: "webhook-delivery-object",
    group: "webhooks",
    name: "WebhookDelivery",
    schema: "WebhookDeliveryWire",
  },
];

/** The moment every example happens at (a field named `…At`; the signed timestamp). */
const EXAMPLE_TIME = "2026-11-27T18:04:12Z";

const kebab = (s) => s.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

// --- the wire: a field's schema as the pages show it -------------------------------------------------

/** A JSON-schema node from the inventory, trimmed to what a page shows. */
function shape(node) {
  if (!node || typeof node !== "object") return { type: "unknown" };
  const out = { type: node.type ?? "unknown" };
  if (Array.isArray(node.enum)) out.enum = node.enum;
  if (node.nullable === true) out.nullable = true;
  // A named shape (`ApiKeyView`): its name as `ref`, never as a field's `name`.
  if (typeof node.name === "string") out.ref = node.name;
  if (node.type === "array") out.items = shape(node.items);
  if (node.type === "object" && node.properties) {
    const required = new Set(node.required ?? []);
    out.properties = Object.entries(node.properties).map(([name, child]) => ({
      ...shape(child),
      name,
      required: required.has(name),
    }));
  }
  if (node.type === "object" && node.additionalProperties)
    out.additional = shape(node.additionalProperties);
  return out;
}

/**
 * The value the catalogue itself names for a string field where a bare type would make a sample the
 * API refuses: a webhook event type (from the webhooks service's own list) for `events` and
 * `eventType`, the reader's own address (DEV_RECEIVER) for a webhook `url`. Undefined otherwise.
 */
export function namedValue(name, eventType) {
  if (name === "events" || name === "eventType") return eventType;
  if (name === "url") return DEV_RECEIVER;
  return undefined;
}

/**
 * An example value for a shape: the enum's first value, null for a nullable field, a value the
 * catalogue names (namedValue, given the event type samples use), else by type.
 */
export function example(node, name = "", eventType = undefined) {
  if (node.nullable) return null;
  if (node.enum?.length) return node.enum[0];
  switch (node.type) {
    case "string":
      if (eventType !== undefined && namedValue(name, eventType) !== undefined)
        return namedValue(name, eventType);
      if (name.endsWith("At")) return EXAMPLE_TIME;
      if (name.endsWith("On")) return "2026-11-27";
      return "string";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return true;
    case "array":
      return [example(node.items ?? { type: "unknown" }, name, eventType)];
    case "object": {
      if (node.properties)
        return Object.fromEntries(
          node.properties.map((p) => [p.name, example(p, p.name, eventType)]),
        );
      if (node.additional) return { string: example(node.additional, "", eventType) };
      return {};
    }
    default:
      return null;
  }
}

/** Find a named object shape anywhere inside a response. */
function findNamed(node, name) {
  if (!node) return null;
  if (node.ref === name) return node;
  for (const child of [...(node.properties ?? []), node.items, node.additional])
    if (child) {
      const hit = findNamed(child, name);
      if (hit) return hit;
    }
  return null;
}

// --- the operations ------------------------------------------------------------------------------------

const actions = json(ACTIONS);
const inventory = json(INVENTORY);
const events = json(EVENTS);

/** The inventory row of an action (same method and path). */
function wire(action) {
  return inventory.endpoints.find(
    (e) => e.path === action.endpoint.path && e.methods.includes(action.endpoint.method),
  );
}

const permissionKeys = new Set(
  Object.keys(
    JSON.parse(readFileSync(join(app, "src", "functions", "product-facts.generated.json"), "utf8"))
      .permissions,
  ),
);

/** Where a call's page sits in the sidebar (DEV_PAGES, the boards' order); a call it lacks fails. */
function pageOrder(group, action) {
  const at = DEV_PAGES.findIndex((p) => p === `${group.id}/${kebab(action.name)}`);
  if (at < 0) throw new Error(`lib/developers-copy.ts: DEV_PAGES places no page for ${action.key}`);
  return at;
}

/**
 * The public operations, group by group, in the sidebar's order. `eventType` is the webhook event
 * the samples and examples name.
 */
function operations(eventType) {
  const out = [];
  for (const group of GROUPS) {
    const picked = actions.actions
      .filter((a) => a.endpoint.expose && a.endpoint.auth && group.holds(a))
      .sort((a, b) => pageOrder(group, a) - pageOrder(group, b));
    for (const a of picked) {
      const w = wire(a);
      if (!w)
        throw new Error(`${a.key}: no ${a.endpoint.method} ${a.endpoint.path} in ${INVENTORY}`);
      const params = w.fields
        .filter((f) => f.in !== "header")
        .map((f) => ({ name: f.wireName, in: f.in, required: f.required, ...shape(f.schema) }));
      const response = w.response ? shape(w.response) : null;
      const paginated =
        params.some((p) => p.name === "cursor" && p.in === "query") &&
        (response?.properties ?? []).some((p) => p.name === "nextCursor");
      out.push({
        key: a.key,
        group: group.id,
        slug: kebab(a.name),
        method: a.endpoint.method,
        path: a.endpoint.path,
        write: a.write,
        permission: a.permission,
        needs: a.permission.find((p) => permissionKeys.has(p)) ?? null,
        risk: a.risk,
        idempotency: a.idempotency,
        idempotencyKey: w.idempotencyKey,
        actors: a.actors,
        tool: a.tool?.name ?? null,
        source: a.source,
        params,
        response,
        example: response ? example(response, "", eventType) : null,
        paginated,
      });
    }
  }
  return out;
}

// --- the TypeScript sources ------------------------------------------------------------------------------

const program = ts.createProgram(
  [
    WEBHOOK_DOMAIN,
    WEBHOOK_HANDLERS,
    WEBHOOK_DISPATCH,
    MCP,
    MCP_PROTOCOL,
    MCP_CONNECTOR,
    AI_PERMISSIONS,
    KEY_LOOKUP,
  ].map((f) => join(root, f)),
  {
    strict: true,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    types: [],
  },
);
const checker = program.getTypeChecker();
const sourceOf = (path) => {
  const sf = program.getSourceFile(join(root, path));
  if (!sf) throw new Error(`${path}: not readable`);
  return sf;
};

function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}

/** A type as a page shows it (the same shape as the inventory's). */
function typeShape(t) {
  if (t.isUnion()) {
    const parts = t.types.filter(
      (x) => !(x.flags & ts.TypeFlags.Null) && !(x.flags & ts.TypeFlags.Undefined),
    );
    const nullable = parts.length !== t.types.length ? { nullable: true } : {};
    if (parts.length > 0 && parts.every((p) => p.isStringLiteral()))
      return { type: "string", enum: parts.map((p) => p.value), ...nullable };
    if (parts.length > 0 && parts.every((p) => p.flags & ts.TypeFlags.BooleanLiteral))
      return { type: "boolean", ...nullable };
    const first = parts[0];
    if (parts.length === 1 && first) return { ...typeShape(first), ...nullable };
    return { type: checker.typeToString(t), ...nullable };
  }
  if (t.flags & ts.TypeFlags.String) return { type: "string" };
  if (t.isStringLiteral()) return { type: "string", enum: [t.value] };
  if (t.flags & ts.TypeFlags.Number) return { type: "number" };
  if (t.flags & (ts.TypeFlags.Boolean | ts.TypeFlags.BooleanLiteral)) return { type: "boolean" };
  if (t.flags & ts.TypeFlags.Object)
    return {
      type: "object",
      properties: checker.getPropertiesOfType(t).map((p) => ({
        name: p.name,
        required: true,
        ...typeShape(checker.getTypeOfSymbol(p)),
      })),
    };
  return { type: checker.typeToString(t) };
}

/** The literal a `const NAME = …` declaration holds (a number, a string or an object literal). */
function constant(path, name) {
  let found;
  walk(sourceOf(path), (n) => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === name)
      found = n.initializer;
  });
  if (!found) throw new Error(`${path}: no const ${name}`);
  return found;
}

function literal(node) {
  if (!node) return undefined;
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression);
  if (ts.isNumericLiteral(node)) return Number(node.text.replace(/_/g, ""));
  if (ts.isStringLiteralLike(node)) return node.text;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literal);
  if (ts.isObjectLiteralExpression(node)) {
    const out = {};
    for (const p of node.properties)
      if (
        ts.isPropertyAssignment(p) &&
        p.name &&
        (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name))
      )
        out[p.name.text] = literal(p.initializer);
    return out;
  }
  return undefined;
}

/** Every webhook event's `data`, read from where the code builds it (the mappers, the test send). */
function eventBodies() {
  const bodies = new Map();
  for (const path of [WEBHOOK_DOMAIN, WEBHOOK_HANDLERS])
    walk(sourceOf(path), (n) => {
      if (!ts.isObjectLiteralExpression(n)) return;
      const prop = (name) =>
        n.properties.find((p) => p.name && ts.isIdentifier(p.name) && p.name.text === name);
      const type = prop("type");
      const data = prop("data");
      if (!type || !data || !ts.isPropertyAssignment(data)) return;
      if (!ts.isObjectLiteralExpression(data.initializer)) return;
      const typeType = ts.isShorthandPropertyAssignment(type)
        ? checker.getTypeAtLocation(type.name)
        : ts.isPropertyAssignment(type)
          ? checker.getTypeAtLocation(type.initializer)
          : undefined;
      if (!typeType) return;
      const names = typeShape(typeType).enum ?? [];
      const body = typeShape(checker.getTypeAtLocation(data.initializer));
      for (const name of names) bodies.set(name, { data: body, source: path });
    });
  return bodies;
}

/** The webhook event types, in the webhooks service's own order (its WEBHOOK_EVENTS). */
function eventTypes() {
  return literal(constant(WEBHOOK_DOMAIN, "WEBHOOK_EVENTS")).map((e) => e.type);
}

function webhookEvents() {
  const catalog = literal(constant(WEBHOOK_DOMAIN, "WEBHOOK_EVENTS"));
  const bodies = eventBodies();
  return catalog.map(({ type, group }) => {
    const body = bodies.get(type);
    if (!body)
      throw new Error(`${type}: no data built for it in ${WEBHOOK_DOMAIN} or ${WEBHOOK_HANDLERS}`);
    const topic = events.topics.find((t) => t.webhookEvents.includes(type));
    const envelope = {
      type: "object",
      properties: [
        { name: "id", required: true, type: "string" },
        { name: "type", required: true, type: "string", enum: [type] },
        { name: "version", required: true, type: "number", enum: [1] },
        { name: "occurredAt", required: true, type: "string" },
        { name: "data", required: true, ...body.data },
      ],
    };
    return {
      type,
      group,
      slug: type.replace(/\./g, "-"),
      topic: topic?.topic ?? null,
      service: topic?.service ?? "webhooks",
      payload: topic?.payload ?? null,
      delivery: topic?.delivery ?? null,
      source: topic?.source ?? body.source,
      body: envelope,
      example: example(envelope),
    };
  });
}

/** The delivery rules: the signing headers, the timeout, the attempts and their backoff. */
function webhookRules() {
  const headers = [];
  walk(sourceOf(WEBHOOK_DISPATCH), (n) => {
    if (
      ts.isPropertyAssignment(n) &&
      ts.isStringLiteral(n.name) &&
      n.name.text.startsWith("webhook-")
    )
      headers.push(n.name.text);
  });
  let retry;
  walk(sourceOf(WEBHOOK_DISPATCH), (n) => {
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "retryPolicy")
      retry = literal(n.initializer);
  });
  let tolerance;
  walk(sourceOf(WEBHOOK_DOMAIN), (n) => {
    if (
      ts.isParameter(n) &&
      ts.isIdentifier(n.name) &&
      n.name.text === "toleranceSec" &&
      n.initializer
    )
      tolerance = literal(n.initializer);
  });
  return {
    headers,
    timeoutSeconds: literal(constant(WEBHOOK_DISPATCH, "TIMEOUT_MS")) / 1000,
    maxAttempts: literal(constant(WEBHOOK_DOMAIN, "MAX_ATTEMPTS")),
    minBackoff: retry?.minBackoff ?? null,
    maxBackoff: retry?.maxBackoff ?? null,
    toleranceSeconds: tolerance ?? null,
    secretPrefix: literal(constant(WEBHOOK_DOMAIN, "SECRET_PREFIX")),
  };
}

/** The MCP server: its address, header, tools and what each needs. */
function mcpServer() {
  const action = actions.actions.find((a) => a.key === "assistant.mcp");
  if (!action?.endpoint.expose) throw new Error(`assistant.mcp: not exposed in ${ACTIONS}`);
  const scopes = literal(constant(AI_PERMISSIONS, "AI_CONNECTOR_TOOL_SCOPE"));
  const permissions = literal(constant(MCP, "MCP_TOOL_PERMISSION"));
  const tools = literal(constant(MCP, "MCP_TOOLS")).map((t) => {
    if (!scopes[t.name]) throw new Error(`${t.name}: no connector scope in ${AI_PERMISSIONS}`);
    if (!permissions[t.name])
      throw new Error(`${t.name}: no permission in ${MCP} MCP_TOOL_PERMISSION`);
    return {
      name: t.name,
      mode: t.annotations?.readOnlyHint ? "read" : "confirm",
      // The permission the server checks before the tool runs (the "Needs" column), and the
      // connector scope a person grants the assistant in Connected apps.
      needs: permissions[t.name],
      grant: scopes[t.name],
      inputs: Object.keys(t.inputSchema?.properties ?? {}),
    };
  });
  return {
    key: action.key,
    method: action.endpoint.method,
    path: action.endpoint.path,
    header: headerCase(literal(constant(MCP_CONNECTOR, "CONNECTOR_HEADER"))),
    protocol: literal(constant(MCP_PROTOCOL, "MCP_PROTOCOL_VERSION")),
    grantDays: literal(constant(AI_PERMISSIONS, "AI_CONNECTOR_GRANT_DAYS")),
    source: action.source,
    tools,
  };
}

const headerCase = (h) => h.replace(/(^|-)([a-z])/g, (_, d, c) => `${d}${c.toUpperCase()}`);

// --- the connectors ---------------------------------------------------------------------------------------

/** A catalogue as key → text, however deep its JSON nests. */
function catalogue(lang) {
  const out = {};
  const walkJson = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === "object") walkJson(value, path);
      else out[path] = value;
    }
  };
  walkJson(json(catalogueOf(lang)), "");
  return out;
}

/**
 * The console's Connectors registry, read from its source (it imports the console's packages, so
 * it is parsed, not run): the display order, and per connector its name, its settings page, its
 * description key, its capability and access keys, and the key prefix of its disconnect words. The
 * key helpers (`k`, `caps`, `access`) are read too, so a renamed key prefix shows up here.
 */
export function connectorRegistry() {
  const text = read(CONNECTORS);
  const sf = ts.createSourceFile(CONNECTORS, text, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  // The module's own top-level consts only (a function's locals could reuse a name).
  const consts = new Map();
  for (const statement of sf.statements)
    if (ts.isVariableStatement(statement))
      for (const d of statement.declarationList.declarations)
        if (ts.isIdentifier(d.name) && d.initializer) consts.set(d.name.text, d.initializer);
  const need = (name) => {
    const node = consts.get(name);
    if (!node) throw new Error(`${CONNECTORS}: no const ${name}`);
    return node;
  };
  // `const k = (id, part) => \`<prefix>${id}.${part}\`` (the template's head is the prefix).
  const kBody = need("k");
  const template = ts.isArrowFunction(kBody)
    ? ts.isAsExpression(kBody.body)
      ? kBody.body.expression
      : kBody.body
    : undefined;
  if (!template || !ts.isTemplateExpression(template))
    throw new Error(`${CONNECTORS}: k is not a key template`);
  const prefix = template.head.text;
  // `caps(id, n)` and `access(id, n)` are `keys(id, "<part>", n)`: read each one's part.
  const partOf = (name) => {
    const fn = need(name);
    const call = ts.isArrowFunction(fn) ? fn.body : undefined;
    const arg = call && ts.isCallExpression(call) ? call.arguments[1] : undefined;
    if (!arg || !ts.isStringLiteralLike(arg)) throw new Error(`${CONNECTORS}: ${name} has no part`);
    return arg.text;
  };
  const parts = { caps: partOf("caps"), access: partOf("access") };
  const value = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const [id, second] = node.arguments.map(literal);
      const fn = node.expression.text;
      if (fn === "k") return `${prefix}${id}.${second}`;
      if (fn in parts)
        return Array.from({ length: second }, (_, i) => `${prefix}${id}.${parts[fn]}${i + 1}`);
      throw new Error(`${CONNECTORS}: unknown helper ${fn}`);
    }
    return literal(node);
  };
  const extras = need("EXTRAS");
  if (!ts.isObjectLiteralExpression(extras)) throw new Error(`${CONNECTORS}: EXTRAS`);
  const byId = {};
  for (const p of extras.properties) {
    if (!ts.isPropertyAssignment(p) || !ts.isObjectLiteralExpression(p.initializer)) continue;
    const id = p.name.text;
    byId[id] = {};
    for (const q of p.initializer.properties)
      if (ts.isPropertyAssignment(q)) byId[id][q.name.text] = value(q.initializer);
  }
  return { prefix, order: literal(need("DISPLAY_ORDER")), byId };
}

/**
 * The connectors the console lists that an academy can set up today (not "Coming soon"), in the
 * console's order, with the console's own words in each language: what it does, what it can
 * access, what stops and what is kept when it is disconnected. A missing word fails.
 */
function connectors() {
  const registry = connectorRegistry();
  const catalogues = Object.fromEntries(LANGS.map((lang) => [lang, catalogue(lang)]));
  const say = (lang, key) => {
    const text = catalogues[lang][key];
    if (typeof text !== "string" || !text)
      throw new Error(`${catalogueOf(lang)}: no ${key} (the Connectors page)`);
    return text;
  };
  const built = registry.order.flatMap((id) => {
    const domain = INTEGRATIONS.find((i) => i.id === id);
    if (!domain) throw new Error(`${CONNECTORS}: ${id} is not in ${INTEGRATIONS_SOURCE}`);
    return domain.soon ? [] : [{ domain, extra: registry.byId[id] }];
  });
  for (const i of INTEGRATIONS)
    if (!i.soon && !registry.order.includes(i.id))
      throw new Error(`${INTEGRATIONS_SOURCE}: ${i.id} is not on the console's Connectors page`);
  const items = built.map(({ domain, extra }) => {
    if (!extra?.name || !extra.description || !extra.capabilities || !extra.access || !extra.danger)
      throw new Error(`${CONNECTORS}: ${domain.id} lacks a name, words or disconnect words`);
    // An article without its own translation shows the English one, so the English file is enough.
    const guide = CONNECTOR_GUIDES[domain.id] ?? null;
    if (guide && !existsSync(join(root, `apps/academorix/docs/src/content/docs/${guide}.mdx`)))
      throw new Error(`CONNECTOR_GUIDES: ${guide} is no article`);
    return {
      id: domain.id,
      name: extra.name,
      category: domain.category,
      unlocks: [...domain.unlocks],
      guide,
      words: Object.fromEntries(
        LANGS.map((lang) => [
          lang,
          {
            description: say(lang, extra.description),
            does: extra.capabilities.map((key) => say(lang, key)),
            access: extra.access.map((key) => say(lang, key)),
            stops: say(lang, `${extra.danger}.dangerStops`),
            keeps: say(lang, `${extra.danger}.dangerKeeps`),
          },
        ]),
      ),
    };
  });
  // The page-wide words sit at the connectors' own key prefix (`console.settings.connectors.`).
  const base = registry.prefix.replace(/\.$/, "");
  return {
    items,
    // The page's headings, the console's own: "Connectors", "What it does", "What it can access",
    // "What stops", "What is kept" and the note that keys and secrets are write-only.
    labels: Object.fromEntries(
      LANGS.map((lang) => [
        lang,
        {
          title: say(lang, `${base}.title`),
          does: say(lang, `${base}.whatItDoes`),
          access: say(lang, `${base}.access`),
          stops: say(lang, `${base}.dangerStopsTitle`),
          keeps: say(lang, `${base}.dangerKeepsTitle`),
          secretsTitle: say(lang, `${base}.secretsTitle`),
          secretsNote: say(lang, `${base}.secretsNote`),
        },
      ]),
    ),
  };
}

// --- the facts file -------------------------------------------------------------------------------------

export function facts() {
  // The samples name the first event a webhook can carry.
  const [eventType] = eventTypes();
  if (!eventType) throw new Error(`${WEBHOOK_DOMAIN}: WEBHOOK_EVENTS is empty`);
  const ops = operations(eventType);
  const objects = OBJECTS.map((o) => {
    const node = ops
      .filter((op) => op.group === o.group)
      .map((op) => findNamed(op.response, o.schema))
      .find(Boolean);
    if (!node) throw new Error(`${o.schema}: no response in the ${o.group} group names it`);
    return { ...o, shape: node, example: example(node, "", eventType) };
  });
  return {
    $comment:
      "Generated by apps/academorix/docs/scripts/developers-gen.mjs from the action and event catalogues, apps/e2e/src/__tests__/api/inventory.json and the code they are generated from. Do not edit: run pnpm --filter @academorix/docs developers:gen.",
    base: defaultDataRegion().apiOrigin.production,
    keyPrefix: literal(constant(KEY_LOOKUP, "API_KEY_PREFIX")),
    keyGroups: API_KEY_GROUPS.map((g) => g.id),
    groups: GROUPS.map((g) => g.id),
    operations: ops,
    objects,
    events: webhookEvents(),
    webhooks: webhookRules(),
    mcp: mcpServer(),
    connectors: connectors(),
  };
}

// --- the samples ------------------------------------------------------------------------------------------

const shellVar = (name) => `$${kebab(name).replace(/-/g, "_").toUpperCase()}`;

/** The call's URL with each path parameter as a shell variable (`$KEY_ID`). */
const urlOf = (base, path, v = shellVar) =>
  `${base}${path.replace(/:([A-Za-z]+)/g, (_, name) => v(name))}`;

/** The body a sample sends: the required fields, or all of them when none is required. */
function sampleBody(op, eventType) {
  const body = op.params.filter((p) => p.in === "body");
  const chosen = body.some((p) => p.required) ? body.filter((p) => p.required) : body;
  if (chosen.length === 0) return null;
  return Object.fromEntries(
    chosen.map((p) => [p.name, example({ ...p, nullable: false }, p.name, eventType)]),
  );
}

export function curlSample(base, op, eventType) {
  const body = sampleBody(op, eventType);
  const lines = [
    `curl${op.method === "GET" ? "" : ` -X ${op.method}`} "${urlOf(base, op.path)}"`,
    `  -H "Authorization: Bearer $ACADEMORIX_KEY"`,
  ];
  if (op.idempotencyKey) lines.push(`  -H "Idempotency-Key: $(uuidgen)"`);
  if (body) {
    lines.push(`  -H "Content-Type: application/json"`);
    lines.push(`  -d '${JSON.stringify(body)}'`);
  }
  return lines.join(" \\\n");
}

export function jsSample(base, op, eventType) {
  const body = sampleBody(op, eventType);
  const url = urlOf(base, op.path, (name) => `\${${name}}`);
  const quote = url.includes("${") ? "`" : '"';
  const headers = [`    Authorization: \`Bearer \${process.env.ACADEMORIX_KEY}\`,`];
  if (op.idempotencyKey) headers.push(`    "Idempotency-Key": crypto.randomUUID(),`);
  if (body) headers.push(`    "Content-Type": "application/json",`);
  return [
    `const res = await fetch(${quote}${url}${quote}, {`,
    ...(op.method === "GET" ? [] : [`  method: "${op.method}",`]),
    "  headers: {",
    ...headers,
    "  },",
    ...(body ? [`  body: JSON.stringify(${JSON.stringify(body)}),`] : []),
    "});",
    "const data = await res.json();",
  ].join("\n");
}

const pretty = (value) => JSON.stringify(value, null, 2);

/** The event the samples name: the first in the webhooks service's list (as facts() uses). */
const sampleEvent = (f) => f.events[0]?.type;

// --- the pages ----------------------------------------------------------------------------------------------

/** One page's frontmatter, in the order frontmatter v2 writes it. */
function frontmatter({ path, title, description, section, appliesTo, sources, permission }) {
  const list = (items) => `[${items.join(", ")}]`;
  return [
    "---",
    `title: ${JSON.stringify(title)}`,
    `description: ${JSON.stringify(description)}`,
    "product: developers",
    `section: ${section}`,
    "status: none",
    `appliesTo: ${list(appliesTo)}`,
    `updated: "${DEV_PAGE_UPDATED[path] ?? DEV_UPDATED}"`,
    "sources:",
    ...publicSources(path, sources).map((file) => `  - ${JSON.stringify(file)}`),
    `permission: ${permission ?? "none"}`,
    "shots: []",
    "review: pending",
    "assistant: false",
    "---",
    "",
  ].join("\n");
}

const fence = (lang, code) => ["```" + lang, code, "```"].join("\n");

const tabs = (items) =>
  [
    `<Tabs items={${JSON.stringify(items.map((i) => i.label))}}>`,
    ...items.flatMap((i) => [
      `<Tab value=${JSON.stringify(i.label)}>`,
      "",
      fence(i.lang, i.code),
      "",
      "</Tab>",
    ]),
    "</Tabs>",
  ].join("\n");

const fileOf = (source) => source.replace(/:\d+$/, "");

function operationPage(f, op) {
  return {
    path: `${op.group}/${op.slug}`,
    section: op.group,
    appliesTo: ["console"],
    sources: [INVENTORY, fileOf(op.source)],
    permission: op.needs,
    body: [
      "<ApiColumns>",
      "<ApiMain>",
      `<Endpoint method="${op.method}" path="${op.path}"${op.needs ? ` needs="${op.needs}"` : ""} />`,
      `<ApiParams operation="${op.key}" />`,
      `<ApiResponses operation="${op.key}" />`,
      "</ApiMain>",
      "<ApiSample>",
      "",
      '<ApiSampleLabel kind="request" />',
      "",
      tabs([
        { label: "curl", lang: "bash", code: curlSample(f.base, op, sampleEvent(f)) },
        { label: "JavaScript", lang: "js", code: jsSample(f.base, op, sampleEvent(f)) },
      ]),
      "",
      '<ApiResponse status="200 OK">',
      "",
      fence("json", pretty(op.example ?? {})),
      "",
      "</ApiResponse>",
      "</ApiSample>",
      `<SectionFeedback section="${op.slug}" />`,
      "</ApiColumns>",
    ],
  };
}

function objectPage(o) {
  return {
    path: `${o.group}/${o.slug}`,
    section: o.group,
    appliesTo: ["console"],
    sources: [INVENTORY],
    permission: null,
    body: [
      "<ApiColumns>",
      "<ApiMain>",
      `<ApiObject name="${o.name}" />`,
      "</ApiMain>",
      "<ApiSample>",
      "",
      `<ApiSampleLabel kind="object" name="${o.name}" />`,
      "",
      tabs([{ label: "JSON", lang: "json", code: pretty(o.example) }]),
      "",
      "</ApiSample>",
      `<SectionFeedback section="${o.slug}" />`,
      "</ApiColumns>",
    ],
  };
}

/** The receiver's check, in Node and Python: the same HMAC as `sign` in the webhooks domain. */
export function verifySamples(rules) {
  const [id, timestamp, signature] = rules.headers;
  const node = [
    'import { createHmac } from "node:crypto";',
    "",
    `export function isFromAcademorix(secret, headers, body) {`,
    `  const id = headers["${id}"];`,
    `  const ts = headers["${timestamp}"];`,
    `  const key = Buffer.from(secret.replace("${rules.secretPrefix}", ""), "base64");`,
    `  const mac = createHmac("sha256", key).update(\`\${id}.\${ts}.\${body}\`).digest("base64");`,
    `  return headers["${signature}"].split(" ").includes(\`v1,\${mac}\`);`,
    "}",
  ].join("\n");
  const python = [
    "import base64, hashlib, hmac",
    "",
    "def is_from_academorix(secret, headers, body):",
    `    key = base64.b64decode(secret.removeprefix("${rules.secretPrefix}"))`,
    `    signed = f"{headers['${id}']}.{headers['${timestamp}']}.{body}".encode()`,
    "    mac = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()",
    `    return f"v1,{mac}" in headers["${signature}"].split(" ")`,
  ].join("\n");
  return { node, python };
}

function eventPage(f, e) {
  const { node, python } = verifySamples(f.webhooks);
  const [id, timestamp, signature] = f.webhooks.headers;
  const headers = [
    `${id}: ${e.example.id}`,
    `${timestamp}: ${Date.parse(EXAMPLE_TIME) / 1000}`,
    `${signature}: v1,<base64>`,
  ].join("\n");
  return {
    path: `events/${e.slug}`,
    section: "events",
    appliesTo: ["console"],
    sources: [WEBHOOK_DOMAIN, WEBHOOK_DISPATCH, ...(e.source ? [e.source] : [])],
    permission: null,
    body: [
      "<ApiColumns>",
      "<ApiMain>",
      `<EventDetails event="${e.type}" />`,
      "</ApiMain>",
      "<ApiSample>",
      "",
      '<ApiSampleLabel kind="example" />',
      "",
      tabs([
        { label: "Body", lang: "json", code: pretty(e.example) },
        { label: "Headers", lang: "http", code: headers },
      ]),
      "",
      '<ApiSampleLabel kind="verify" />',
      "",
      tabs([
        { label: "Node.js", lang: "js", code: node },
        { label: "Python", lang: "python", code: python },
      ]),
      "",
      "</ApiSample>",
      `<SectionFeedback section="${e.slug}" />`,
      "</ApiColumns>",
    ],
  };
}

function introPage(f) {
  const first = f.operations.find((op) => op.method === "GET" && op.params.length === 0);
  if (!first) throw new Error("no GET call without parameters for the first request");
  return {
    path: "get-started/introduction",
    section: "get-started",
    appliesTo: ["console"],
    sources: [INVENTORY, KEY_LOOKUP, "packages/academorix/iam/src/core/access/api-keys.ts"],
    permission: null,
    body: [
      "<ApiColumns>",
      "<ApiMain>",
      "<ApiIntro />",
      "</ApiMain>",
      "<ApiSample>",
      "",
      '<ApiSampleLabel kind="first" />',
      "",
      tabs([
        { label: "curl", lang: "bash", code: curlSample(f.base, first, sampleEvent(f)) },
        { label: "JavaScript", lang: "js", code: jsSample(f.base, first, sampleEvent(f)) },
      ]),
      "",
      '<ApiResponse status="200 OK">',
      "",
      fence("json", pretty(first.example ?? {})),
      "",
      "</ApiResponse>",
      "</ApiSample>",
      '<SectionFeedback section="introduction" />',
      "</ApiColumns>",
    ],
  };
}

function mcpPage(f) {
  const config = {
    mcpServers: {
      academorix: { url: `${f.base}${f.mcp.path}`, headers: { [f.mcp.header]: "$TOKEN" } },
    },
  };
  return {
    path: "mcp/mcp-server",
    section: "mcp",
    appliesTo: ["app", "console"],
    sources: [MCP, MCP_PROTOCOL, MCP_CONNECTOR, AI_PERMISSIONS],
    permission: null,
    body: [
      "<ApiColumns>",
      "<ApiMain>",
      "<McpServer />",
      "</ApiMain>",
      "<ApiSample>",
      "",
      '<ApiSampleLabel kind="server" />',
      "",
      tabs([{ label: "JSON", lang: "json", code: pretty(config) }]),
      "",
      "</ApiSample>",
      '<SectionFeedback section="mcp-server" />',
      "</ApiColumns>",
    ],
  };
}

/** The Connectors page (ACA-2703): the apps an academy connects, in the console's own words. */
function connectorsPage() {
  return {
    path: "get-started/connectors",
    section: "get-started",
    appliesTo: ["console"],
    sources: [INTEGRATIONS_SOURCE, CONNECTORS, ...LANGS.map(catalogueOf)],
    permission: null,
    body: ["<DevConnectors />"],
  };
}

function changelogPage() {
  return {
    path: "changelog/api-changes",
    section: "changelog",
    appliesTo: ["console"],
    sources: ["apps/academorix/docs/src/functions/developers-changelog.ts"],
    permission: null,
    body: ["<DevChangelog />"],
  };
}

/**
 * A file as oxfmt leaves it (the repository's own formatter and config), so `format:check` and the
 * commit hook never change a generated page; a `*.generated.json` is outside oxfmt's reach.
 */
function formatted(path, text) {
  if (path.endsWith(".generated.json")) return text;
  const r = spawnSync(
    join(root, "node_modules/.bin/oxfmt"),
    ["-c", ".oxfmtrc.jsonc", "--stdin-filepath", path],
    {
      cwd: root,
      input: text,
      encoding: "utf8",
    },
  );
  if (r.status !== 0) throw new Error(`oxfmt failed on ${path}: ${r.stderr || r.stdout}`);
  return r.stdout;
}

/** Every file the generator owns, path → text (formatted). */
export function outputs() {
  return new Map([...rawOutputs()].map(([path, text]) => [path, formatted(path, text)]));
}

/**
 * The introduction's parts, listed under it in the sidebar as links to its headings (the HelpApiIntro
 * board's Get started group): Fumadocs' `[words](url)` entries, the words the headings use.
 */
export const INTRO_PARTS = [
  { id: "authentication", word: "auth" },
  { id: "pagination", word: "pagination" },
  { id: "errors", word: "errors" },
];

function introLinks(lang) {
  return INTRO_PARTS.map(
    ({ id, word }) =>
      `[${DEV_COPY[lang].intro[word]}](/${lang}/developers/get-started/introduction#${id})`,
  );
}

function rawOutputs() {
  const f = facts();
  const pages = [
    introPage(f),
    connectorsPage(),
    ...f.operations.map((op) => operationPage(f, op)),
    ...f.objects.map(objectPage),
    ...f.events.map((e) => eventPage(f, e)),
    mcpPage(f),
    changelogPage(),
  ];
  const files = new Map();
  files.set(
    "apps/academorix/docs/src/functions/developers.generated.json",
    `${JSON.stringify(f, null, 2)}\n`,
  );
  files.set(
    "apps/academorix/docs/public/developers/openapi-v1.json",
    `${JSON.stringify(openapi(f), null, 2)}\n`,
  );
  const content = "apps/academorix/docs/src/content/docs/developers";
  for (const lang of LANGS) {
    const copy = DEV_COPY[lang];
    const suffix = lang === "en" ? "" : `.${lang}`;
    for (const page of pages) {
      const words = copy.pages[page.path];
      if (!words) throw new Error(`lib/developers-copy.ts: no ${lang} title for ${page.path}`);
      files.set(
        `${content}/${page.path}${suffix}.mdx`,
        `${frontmatter({ ...page, ...words })}\n${page.body.join("\n")}\n`,
      );
    }
    files.set(
      `${content}/meta${suffix}.json`,
      `${JSON.stringify({ title: copy.product, root: true, pages: DEV_SECTIONS }, null, 2)}\n`,
    );
    for (const section of DEV_SECTIONS) {
      const names = pages.filter((p) => p.section === section).map((p) => p.path.split("/")[1]);
      // Get started: the introduction, its headings as links right under it, then its other pages.
      const listed =
        section === "get-started" ? [names[0], ...introLinks(lang), ...names.slice(1)] : names;
      files.set(
        `${content}/${section}/meta${suffix}.json`,
        `${JSON.stringify({ title: copy.sections[section], pages: listed }, null, 2)}\n`,
      );
    }
  }
  for (const path of DEV_PAGES)
    if (!pages.some((p) => p.path === path))
      throw new Error(`lib/developers-copy.ts: ${path} has words but no page`);
  return files;
}

// --- OpenAPI 3.1 -------------------------------------------------------------------------------------------

function toSchema(node) {
  const base = (() => {
    switch (node.type) {
      case "object": {
        const out = { type: "object" };
        if (node.properties) {
          out.properties = Object.fromEntries(node.properties.map((p) => [p.name, toSchema(p)]));
          const required = node.properties.filter((p) => p.required).map((p) => p.name);
          if (required.length) out.required = required;
        }
        if (node.additional) out.additionalProperties = toSchema(node.additional);
        return out;
      }
      case "array":
        return { type: "array", items: toSchema(node.items ?? { type: "unknown" }) };
      case "unknown":
        return {};
      default:
        return { type: node.type, ...(node.enum ? { enum: node.enum } : {}) };
    }
  })();
  return node.nullable ? { anyOf: [base, { type: "null" }] } : base;
}

function openapi(f) {
  const paths = {};
  for (const op of f.operations) {
    const path = op.path.replace(/:([A-Za-z]+)/g, "{$1}");
    const parameters = [
      ...op.params
        .filter((p) => p.in === "path" || p.in === "query")
        .map((p) => ({
          name: p.name,
          in: p.in,
          required: p.in === "path" || p.required,
          schema: toSchema(p),
        })),
      ...(op.idempotencyKey
        ? [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string" } }]
        : []),
    ];
    const body = op.params.filter((p) => p.in === "body");
    paths[path] ??= {};
    paths[path][op.method.toLowerCase()] = {
      operationId: op.key,
      ...(op.needs ? { "x-academorix-permission": op.needs } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(body.length
        ? {
            requestBody: {
              required: body.some((p) => p.required),
              content: {
                "application/json": {
                  schema: toSchema({ type: "object", properties: body }),
                },
              },
            },
          }
        : {}),
      responses: {
        200: {
          description: "OK",
          content: { "application/json": { schema: op.response ? toSchema(op.response) : {} } },
        },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: { title: "Academorix API", version: "v1" },
    servers: [{ url: f.base }],
    components: {
      securitySchemes: { apiKey: { type: "http", scheme: "bearer" } },
    },
    security: [{ apiKey: [] }],
    paths,
  };
}

// --- write or check ---------------------------------------------------------------------------------------

function ownedOnDisk() {
  const dir = join(root, "apps/academorix/docs/src/content/docs/developers");
  if (!existsSync(dir)) return [];
  const list = (d) =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? list(join(d, e.name)) : [relative(root, join(d, e.name))],
    );
  return list(dir);
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const files = outputs();
  const stray = ownedOnDisk().filter((p) => !files.has(p));
  if (process.argv.includes("--check")) {
    const stale = [...files].filter(([path, text]) => {
      const abs = join(root, path);
      return !existsSync(abs) || readFileSync(abs, "utf8") !== text;
    });
    if (stale.length || stray.length) {
      for (const [path] of stale) console.error(`${path} is stale`);
      for (const path of stray) console.error(`${path} is not generated`);
      console.error("run pnpm --filter @academorix/docs developers:gen");
      process.exit(1);
    }
    console.log(`developer pages current (${files.size} files)`);
  } else {
    for (const path of stray) rmSync(join(root, path));
    for (const [path, text] of files) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    console.log(`wrote ${files.size} files`);
  }
}
