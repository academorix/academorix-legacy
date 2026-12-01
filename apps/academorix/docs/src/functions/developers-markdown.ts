import { fill, formatDay } from "./chrome-copy.ts";
import { DEV_CHANGELOG } from "./developers-changelog.ts";
import {
  DEV_COPY,
  DEV_PAGES,
  DEV_SECTIONS,
  DEV_SIGNATURE_VALUE,
  isDevPage,
  type DevCopy,
} from "./developers-copy.ts";
import {
  DEV,
  devEvent,
  devObject,
  devOperation,
  devPagePath,
  flatten,
  objectPath,
  objectsIn,
  OPENAPI_PATH,
  operationPath,
  orList,
  shapeSummary,
  typeLine,
  type FlatField,
} from "./developers.ts";
import { langPath, type Lang } from "./i18n.function";
import { permissionFact } from "./products.ts";
import { SHELL } from "./shell-copy.ts";
import { STATUS_WORDS } from "./status-words.ts";

/**
 * A developer page as Markdown ("View as Markdown", and what the Developers home tells a coding
 * agent to read): the generated MDX names an operation, an object or an event (`<ApiParams
 * operation="…" />`), and the page draws it from the catalogue. Kept as written, the Markdown would
 * hold only those tags, so here each part becomes the same facts in Markdown: the endpoint and what
 * it needs, the parameters, responses, object fields, event headers and body, the introduction's
 * authentication, pagination, writes and errors, the MCP tools and the changelog, in the reader's
 * language and from the same sources as components/developer-parts.tsx. The code panel's tabs
 * become labelled code blocks; the layout parts go.
 *
 * scripts/developers.test.mjs fails when a developer page's Markdown keeps any part's tag, or leaves
 * out a field, parameter, header or tool the page shows.
 */

/** An `Api…`, `Event…`, `Mcp…` or `Dev…` part's tag: none may reach a developer page's Markdown. */
export const UNRENDERED_PART = /<\/?(?:Api|Event|Mcp|Dev)[A-Za-z]*\b/;

/** A JSX tag alone on its line, as Fumadocs' processed Markdown keeps it: closing, name, attributes. */
const TAG = /^<(\/?)([A-Z][A-Za-z]*)\b([^>]*?)\/?>$/;

/** A code fence's opening or closing line. */
const FENCE = /^\s*(```|~~~)/;

const code = (value: string) => `\`${value}\``;

/** A developer page's Markdown address in `lang`. */
const mdPath = (path: string, lang: Lang) => `${langPath(path, lang)}.md`;

/** Words with `{name}` slots, each filled by a code word. */
function withCodes(template: string, codes: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => {
    const value: string | undefined = codes[key];
    return value === undefined ? whole : code(value);
  });
}

/** One row of a fields list: the name in code, its type, then its line. */
interface Row {
  name: string;
  type: string;
  text?: string;
}

function fieldList(rows: readonly Row[]): string {
  return rows
    .map((row) => `- ${code(row.name)} (${row.type})${row.text ? `: ${row.text}` : ""}`)
    .join("\n");
}

function callout(title: string, text: string): string {
  return `> **${title}**\n>\n> ${text}`;
}

const typeWords = (copy: DevCopy) => ({
  optional: copy.ref.optional,
  orNull: copy.ref.orNull,
  or: copy.ref.or,
});

function fieldRows(
  fields: readonly FlatField[],
  lines: Readonly<Record<string, string>>,
  copy: DevCopy,
): Row[] {
  return fields.map(({ path, field }) => ({
    name: path,
    type: typeLine(field, typeWords(copy)),
    text: lines[path],
  }));
}

/** The key groups a permissions map takes. */
function keyGroups(lang: Lang): string {
  return `${DEV_COPY[lang].intro.groups}: ${DEV.keyGroups.map(code).join(", ")}`;
}

/** A developer page's title in `lang`, or its slug when the copy has none. */
function pageTitle(lang: Lang, section: string, page: string): string {
  const path = `${section}/${page}`;
  return isDevPage(path) ? DEV_COPY[lang].pages[path].title : page;
}

const PARAM_PLACES: readonly { place: string; label: "pathParams" | "query" | "body" }[] = [
  { place: "path", label: "pathParams" },
  { place: "query", label: "query" },
  { place: "body", label: "body" },
];

const ERROR_ROWS: readonly { status: string; code: keyof DevCopy["intro"]["errorCodes"] }[] = [
  { status: "400", code: "invalid_argument" },
  { status: "401", code: "unauthenticated" },
  { status: "403", code: "permission_denied" },
  { status: "404", code: "not_found" },
];

/** The endpoint bar: the method and path, then "Needs" and the permission key. */
function endpoint(lang: Lang, method: string, path: string, needs: string | undefined): string {
  const fact = needs ? permissionFact(needs) : null;
  const bar = code(`${method} ${path}`);
  return fact ? `${bar} · ${SHELL[lang].developers.needs} ${code(fact.key)}` : bar;
}

/** An operation's parameters and request headers (`<ApiParams operation>`). */
function params(lang: Lang, key: string): string {
  const op = devOperation(key);
  if (!op) return "";
  const copy = DEV_COPY[lang];
  const lines: Readonly<Record<string, string>> = copy.params[op.key] ?? {};
  const out: string[] = [];
  for (const { place, label } of PARAM_PLACES) {
    const fields = op.params.filter((p) => p.in === place);
    if (fields.length === 0) continue;
    out.push(
      `## ${copy.ref[label]}`,
      fieldList(
        fields.map((field) => ({
          name: field.name,
          type: typeLine(field, typeWords(copy)),
          text:
            field.name === "permissions" && field.additional
              ? `${lines[field.name] ?? ""} ${keyGroups(lang)}`.trim()
              : lines[field.name],
        })),
      ),
    );
  }
  if (op.idempotencyKey)
    out.push(
      `## ${copy.ref.headers}`,
      fieldList([{ name: "Idempotency-Key", type: "string", text: copy.ref.idempotencyKey }]),
    );
  return out.join("\n\n");
}

/** An operation's responses (`<ApiResponses operation>`): 200, 401, then 403 and 404 when they apply. */
function responses(lang: Lang, key: string): string {
  const op = devOperation(key);
  if (!op) return "";
  const copy = DEV_COPY[lang];
  const links = objectsIn(op.response).map(
    (o) => `[${fill(copy.ref.objectLink, { name: o.name })}](${mdPath(objectPath(o), lang)})`,
  );
  const rows: Row[] = [
    {
      name: "200",
      type: "OK",
      text: [withCodes(copy.ref.returns, { shape: shapeSummary(op.response) }), ...links].join(" "),
    },
    { name: "401", type: "unauthenticated", text: copy.ref.status.unauthenticated },
  ];
  if (op.needs)
    rows.push({
      name: "403",
      type: "permission_denied",
      text: withCodes(copy.ref.status.permission_denied, { permission: op.needs }),
    });
  if (op.params.some((p) => p.in === "path"))
    rows.push({ name: "404", type: "not_found", text: copy.ref.status.not_found });
  return `## ${copy.ref.responses}\n\n${fieldList(rows)}`;
}

/** An object's fields (`<ApiObject name>`), nested fields after their parent. */
function object(lang: Lang, name: string): string {
  const found = devObject(name);
  if (!found) return "";
  const copy = DEV_COPY[lang];
  return fieldList(
    fieldRows(flatten(found.shape.properties ?? []), copy.objects[found.name] ?? {}, copy),
  );
}

/** A webhook event (`<EventDetails event>`): where it goes, the signing headers, the body, the answer. */
function event(lang: Lang, type: string): string {
  const e = devEvent(type);
  if (!e) return "";
  const copy = DEV_COPY[lang];
  const rules = DEV.webhooks;
  return [
    `${code(`POST ${copy.events.endpoint}`)} · ${copy.events.endpointNote}`,
    `## ${copy.ref.headers}`,
    fieldList(
      rules.headers.map((h) => ({
        name: h,
        type: h === rules.headers[1] ? "integer" : "string",
        text: withCodes(copy.events.headers[h] ?? "", { signature: DEV_SIGNATURE_VALUE }),
      })),
    ),
    `## ${copy.ref.body}`,
    fieldList(fieldRows(flatten(e.body.properties ?? []), copy.events.fields, copy)),
    `## ${copy.events.response}`,
    withCodes(copy.events.responseText, {
      timeout: String(rules.timeoutSeconds),
      attempts: String(rules.maxAttempts),
      min: rules.minBackoff ?? "",
      max: rules.maxBackoff ?? "",
    }),
    withCodes(copy.events.checkText, {
      tolerance: String(rules.toleranceSeconds ?? ""),
      id: rules.headers[0] ?? "",
    }),
    callout(copy.events.noPii, copy.events.noPiiText),
  ].join("\n\n");
}

/** The introduction (`<ApiIntro>`): base URL, authentication, pagination, writes, errors, OpenAPI, SDK. */
function intro(lang: Lang): string {
  const copy = DEV_COPY[lang];
  const words = copy.intro;
  const create = devOperation("identity.createApiKey");
  const levels =
    create?.params.find((p) => p.name === "permissions")?.additional?.enum?.map(String) ?? [];
  const paged = DEV.operations
    .filter((op) => op.paginated)
    .map((op) => `- [${pageTitle(lang, op.group, op.slug)}](${mdPath(operationPath(op), lang)})`);
  return [
    `## ${words.baseUrl}`,
    `${code(DEV.base)} · ${words.baseNote}`,
    `## ${words.auth}`,
    words.authLede,
    fieldList([
      {
        name: words.authorization,
        type: words.authorizationType,
        text: fill(words.authorizationText, { prefix: DEV.keyPrefix }),
      },
      { name: words.scope, type: words.scopeType, text: words.scopeText },
      {
        name: words.permissions,
        type: fill(words.permissionsType, { levels: orList(levels, copy.ref.or) }),
        text: `${words.permissionsText} ${keyGroups(lang)}`,
      },
    ]),
    `## ${words.pagination}`,
    withCodes(words.paginationText, { limit: "limit", cursor: "cursor", next: "nextCursor" }),
    words.paginated,
    paged.join("\n"),
    `## ${words.writes}`,
    withCodes(words.writesText, { header: "Idempotency-Key" }),
    `## ${words.errors}`,
    words.errorsText,
    fieldList(
      ERROR_ROWS.map((row) => ({
        name: row.status,
        type: row.code,
        text: words.errorCodes[row.code],
      })),
    ),
    callout(words.keyCallout, words.keyCalloutText),
    `### ${words.openapi}`,
    `${words.openapiText} [${words.download}](${OPENAPI_PATH})`,
    `### ${words.sdk} (${copy.home.invitation})`,
    words.sdkText,
    pageIndex(lang),
  ].join("\n\n");
}

/**
 * Every other developer page's Markdown, by section in the sidebar's order: the page has the sidebar
 * for this, the Markdown has only links, so an agent that reads the introduction can find the call,
 * the object or the event it needs.
 */
function pageIndex(lang: Lang): string {
  const copy = DEV_COPY[lang];
  const sections = DEV_SECTIONS.flatMap((section) => {
    const links = DEV_PAGES.filter(
      (page) => page.startsWith(`${section}/`) && page !== "get-started/introduction",
    ).map((page) => {
      const [, slug = ""] = page.split("/");
      return `- [${copy.pages[page].title}](${mdPath(devPagePath(section, slug), lang)})`;
    });
    return links.length > 0 ? [`### ${copy.sections[section]}\n\n${links.join("\n")}`] : [];
  });
  return [`## ${copy.product}`, ...sections].join("\n\n");
}

/** The MCP server (`<McpServer>`): how to connect, the tools with what each needs, the notes. */
function mcpServer(lang: Lang): string {
  const copy = DEV_COPY[lang].mcp;
  const mcp = DEV.mcp;
  const needs = SHELL[lang].developers.needs;
  const url = `${DEV.base}${mcp.path}`;
  const cell = (text: string) => text.replaceAll("|", "\\|");
  const steps = copy.steps.map(
    (step, i) =>
      `${i + 1}. **${step.title}**: ${withCodes(step.text.replace("{days}", String(mcp.grantDays)), { url, header: mcp.header })}`,
  );
  const tools = mcp.tools.map((tool) =>
    [
      `${code(tool.name)} (${tool.mode === "read" ? copy.modes.read : copy.modes.confirm})`,
      cell(copy.toolText[tool.name] ?? ""),
      `${needs} ${code(tool.needs)}; ${copy.grant} ${code(tool.grant)}`,
    ].join(" | "),
  );
  return [
    `${copy.worksWith}: Claude, ChatGPT, Cursor, ${copy.anyClient}`,
    `## ${copy.connect}`,
    steps.join("\n"),
    `## ${copy.tools}`,
    [
      `| ${copy.tool} | ${copy.does} | ${needs} |`,
      "| --- | --- | --- |",
      ...tools.map((t) => `| ${t} |`),
    ].join("\n"),
    callout(copy.signIn, copy.signInText),
    callout(copy.paying, copy.payingText),
    `### ${copy.tryIt}`,
    copy.tryLede,
    `> ${copy.tryPrompt}`,
  ].join("\n\n");
}

/** The changelog (`<DevChangelog>`): the entries by day, newest first, each with what it points at. */
function changelog(lang: Lang): string {
  const copy = DEV_COPY[lang].changelog;
  const beta = STATUS_WORDS[lang].beta;
  const days = [...new Set(DEV_CHANGELOG.map((entry) => entry.day))];
  return days
    .map((day) => {
      const entries = DEV_CHANGELOG.filter((entry) => entry.day === day).map((entry) => {
        const head = `- **${copy.areas[entry.area]}** · ${beta}: ${copy.entries[entry.id] ?? ""}`;
        if (entry.ref.kind === "place") return `${head} (${copy.place.join(" › ")})`;
        const op = devOperation(entry.ref.key);
        if (op)
          return `${head} ([${code(`${op.method} ${op.path}`)}](${mdPath(operationPath(op), lang)}))`;
        if (entry.ref.key === DEV.mcp.key)
          return `${head} ([${code(`${DEV.mcp.method} ${DEV.mcp.path}`)}](${mdPath(devPagePath("mcp", "mcp-server"), lang)}))`;
        return head;
      });
      return `## ${formatDay(day, lang)}\n\n${entries.join("\n")}`;
    })
    .join("\n\n");
}

/**
 * The Connectors page (`<DevConnectors>`): the opening lines, the write-only note, then each
 * connector with what it does, what it can access, what stops and what is kept, and its set-up
 * article's Markdown where there is one.
 */
function connectors(lang: Lang): string {
  const copy = DEV_COPY[lang].connectors;
  const labels = DEV.connectors.labels[lang];
  const list = (lines: readonly string[]) => lines.map((line) => `- ${line}`).join("\n");
  return [
    copy.lede,
    copy.soon,
    callout(labels.secretsTitle, labels.secretsNote),
    ...DEV.connectors.items.map((connector) => {
      const words = connector.words[lang];
      return [
        `## ${connector.name}`,
        words.description,
        `### ${labels.does}`,
        list(words.does),
        `### ${labels.access}`,
        list(words.access),
        `### ${labels.stops}`,
        words.stops,
        `### ${labels.keeps}`,
        words.keeps,
        ...(connector.guide
          ? [
              `[${fill(copy.guide, { name: connector.name })}](${mdPath(`/${connector.guide}`, lang)})`,
            ]
          : []),
      ].join("\n\n");
    }),
  ].join("\n\n");
}

/** The attributes of a tag written `name="value"`. */
function attributes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [, key, value] of source.matchAll(/(\w+)="([^"]*)"/g)) {
    if (key !== undefined && value !== undefined) out[key] = value;
  }
  return out;
}

/** What one part's tag becomes in Markdown; `null` keeps the line as it is. */
function part(lang: Lang, name: string, attrs: Readonly<Record<string, string>>): string | null {
  const copy = DEV_COPY[lang];
  switch (name) {
    case "ApiColumns":
    case "ApiMain":
    case "ApiSample":
    case "Tabs":
    case "SectionFeedback":
      return "";
    case "Tab":
      return attrs.value ? `**${attrs.value}**` : "";
    case "ApiSampleLabel": {
      const label = Object.entries(copy.ref.sample).find(([kind]) => kind === attrs.kind)?.[1];
      return label ? `### ${withCodes(label, { name: attrs.name ?? "" })}` : "";
    }
    case "ApiResponse": {
      const word = SHELL[lang].developers.response;
      return attrs.status ? `**${word} ${attrs.status}**` : `**${word}**`;
    }
    case "Endpoint":
      return endpoint(lang, attrs.method ?? "", attrs.path ?? "", attrs.needs);
    case "ApiParams":
      return params(lang, attrs.operation ?? "");
    case "ApiResponses":
      return responses(lang, attrs.operation ?? "");
    case "ApiObject":
      return object(lang, attrs.name ?? "");
    case "EventDetails":
      return event(lang, attrs.event ?? "");
    case "ApiIntro":
      return intro(lang);
    case "McpServer":
      return mcpServer(lang);
    case "DevChangelog":
      return changelog(lang);
    case "DevConnectors":
      return connectors(lang);
    default:
      return null;
  }
}

/**
 * The processed Markdown of a developer page with every part drawn as Markdown: each part's tag
 * (alone on its line, as Fumadocs keeps it) is replaced; code blocks pass through untouched.
 */
export function developerMarkdown(text: string, lang: Lang): string {
  const out: string[] = [];
  const blank = () => {
    if (out.length > 0 && out[out.length - 1] !== "") out.push("");
  };
  let fenced = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      if (!fenced) blank();
      out.push(line);
      fenced = !fenced;
      if (!fenced) blank();
      continue;
    }
    if (fenced) {
      out.push(line);
      continue;
    }
    const tag = TAG.exec(line.trim());
    if (!tag) {
      if (line.trim() === "") blank();
      else out.push(line);
      continue;
    }
    const [, closing, name = "", rest = ""] = tag;
    const drawn = part(lang, name, attributes(rest));
    if (drawn === null) {
      out.push(line);
      continue;
    }
    // A part's closing tag (`</ApiSample>`, `</Tab>`) has nothing left to draw.
    if (closing || drawn === "") continue;
    blank();
    out.push(drawn);
    blank();
  }
  return out.join("\n").trim();
}
