import Link from "fumadocs-core/link";
import type { ReactNode } from "react";

import { CHROME, fill, formatDay } from "@/src/functions/chrome-copy";
import { CHANGELOG_AREAS, DEV_CHANGELOG } from "@/src/functions/developers-changelog";
import {
  DEV_COPY,
  DEV_SIGNATURE_VALUE,
  DEV_UPDATED,
  isDevPage,
  type DevCopy,
} from "@/src/functions/developers-copy";
import {
  DEV,
  devEvent,
  devObject,
  devOperation,
  devPagePath,
  eventPath,
  flatten,
  objectPath,
  objectsIn,
  OPENAPI_PATH,
  operationPath,
  orList,
  shapeSummary,
  typeLine,
  type DevField,
  type FlatField,
} from "@/src/functions/developers";
import { langPath, type Lang } from "@/src/functions/i18n.function";
import { absoluteUrl } from "@/src/functions/site.function";
import { SHELL } from "@/src/functions/shell-copy";
import { STATUS_WORDS } from "@/src/functions/status-words";

import { MethodTag, type Method } from "./api-parts";
import { isMethod } from "./method-tag";
import { CopyButton } from "./copy-button";
import { ChangelogList } from "./dev-changelog";
import { LineIcon } from "./line-icons";
import { Callout, Step, Steps } from "../parts/parts";
import { StatusBadge, UpdatedBadge } from "./status-badge";

/**
 * The developer pages' parts (ACA-2680 item 4; the HelpApiIntro, HelpApiEndpoint, HelpApiObject,
 * HelpDevelopersApi and HelpMcp boards, and HelpPhoneApiEndpoint on a phone). Each draws one thing
 * from lib/developers.generated.json in the reader's language: the generated MDX pages
 * (scripts/developers-gen.mjs) name an operation, an object or an event, never a field. A field the
 * catalogue has but the copy does not describe shows its name and type with no line, and
 * scripts/developers.test.mjs fails on it.
 */

/** The left column of an API page (MDX `<ApiMain>`), beside the Night panel. */
export function ApiMain({ children }: { children: ReactNode }) {
  return <div className="help-api-main">{children}</div>;
}

/** Which label a sample takes (the boards' `.v-lbl`). */
export type SampleKind = keyof DevCopy["ref"]["sample"];

/**
 * A label over a part of the Night panel (MDX `<ApiSampleLabel kind name>`): "Request", "Check the
 * signature"; an object's ("The ApiKey object") names it in mono.
 */
export function ApiSampleLabel({
  lang,
  kind,
  name,
}: {
  lang: Lang;
  kind: SampleKind;
  /** The object a `kind="object"` label names. */
  name?: string;
}) {
  const words = DEV_COPY[lang].ref.sample[kind];
  return (
    <div className="help-api-label">
      <span>{name ? withSlot(words, "name", <code dir="ltr">{name}</code>) : words}</span>
    </div>
  );
}

/** A row of the fields card: the name in mono, the type under it, then the line. */
interface Row {
  id: string;
  name: string;
  type: string;
  text?: ReactNode;
}

/** The fields card (the boards' `.v-fields`): a description list on the surface, one row each. */
function Fields({ rows }: { rows: readonly Row[] }) {
  return (
    <dl className="help-fields not-prose">
      {rows.map((row) => (
        <div className="help-field" key={row.id}>
          <dt>
            <code className="help-field-name" dir="ltr">
              {row.name}
            </code>
            <span className="help-field-type" dir="ltr">
              {row.type}
            </span>
          </dt>
          <dd className="help-field-text">{row.text}</dd>
        </div>
      ))}
    </dl>
  );
}

const typeWords = (copy: DevCopy) => ({
  optional: copy.ref.optional,
  orNull: copy.ref.orNull,
  or: copy.ref.or,
});

/** Rows for flattened fields, each line from `lines` by its dotted path. */
function fieldRows(
  fields: readonly FlatField[],
  lines: Readonly<Record<string, string>>,
  copy: DevCopy,
): Row[] {
  return fields.map(({ path, field }) => ({
    id: path,
    name: path,
    type: typeLine(field, typeWords(copy)),
    text: lines[path],
  }));
}

/** The key groups a permissions map takes, as codes (from the iam catalogue). */
function KeyGroups({ lang }: { lang: Lang }) {
  return (
    <span className="help-dev-groups">
      <span>{DEV_COPY[lang].intro.groups}:</span>
      {DEV.keyGroups.map((g) => (
        <code className="help-key" key={g}>
          {g}
        </code>
      ))}
    </span>
  );
}

const PARAM_PLACES: readonly { place: string; label: "pathParams" | "query" | "body" }[] = [
  { place: "path", label: "pathParams" },
  { place: "query", label: "query" },
  { place: "body", label: "body" },
];

/** The error answers every call can give: the HTTP status and the API's error code. */
const ERROR_ROWS: readonly { status: string; code: keyof DevCopy["intro"]["errorCodes"] }[] = [
  { status: "400", code: "invalid_argument" },
  { status: "401", code: "unauthenticated" },
  { status: "403", code: "permission_denied" },
  { status: "404", code: "not_found" },
];

/**
 * An operation's parameters (MDX `<ApiParams operation>`): its path, query and body fields, then the
 * request headers (the Idempotency-Key of a write), each a fields card under its heading.
 */
export function ApiParams({ lang, operation }: { lang: Lang; operation: string }) {
  const op = devOperation(operation);
  if (!op) return null;
  const copy = DEV_COPY[lang];
  const lines = copy.params[op.key] ?? {};
  return (
    <>
      {PARAM_PLACES.map(({ place, label }) => {
        const fields = op.params.filter((p) => p.in === place);
        if (fields.length === 0) return null;
        return (
          <section key={place}>
            <h2>{copy.ref[label]}</h2>
            <Fields
              rows={fields.map((field: DevField) => ({
                id: field.name,
                name: field.name,
                type: typeLine(field, typeWords(copy)),
                text:
                  field.name === "permissions" && field.additional ? (
                    <>
                      {lines[field.name]} <KeyGroups lang={lang} />
                    </>
                  ) : (
                    lines[field.name]
                  ),
              }))}
            />
          </section>
        );
      })}
      {op.idempotencyKey ? (
        <section>
          <h2>{copy.ref.headers}</h2>
          <Fields
            rows={[
              {
                id: "Idempotency-Key",
                name: "Idempotency-Key",
                type: "string",
                text: copy.ref.idempotencyKey,
              },
            ]}
          />
        </section>
      ) : null}
    </>
  );
}

/**
 * An operation's responses (MDX `<ApiResponses operation>`): 200 with the shape it returns and a link
 * to each object it holds; 401 for any call (every public call needs a key); 403 when it needs a
 * permission; 404 when its path names a record.
 */
export function ApiResponses({ lang, operation }: { lang: Lang; operation: string }) {
  const op = devOperation(operation);
  if (!op) return null;
  const copy = DEV_COPY[lang];
  const rows: Row[] = [
    {
      id: "200",
      name: "200",
      type: "OK",
      text: (
        <>
          {withSlot(copy.ref.returns, "shape", <code dir="ltr">{shapeSummary(op.response)}</code>)}{" "}
          {objectsIn(op.response).map((o) => (
            <Link className="help-dev-link" href={langPath(objectPath(o), lang)} key={o.name}>
              {fill(copy.ref.objectLink, { name: o.name })}
            </Link>
          ))}
        </>
      ),
    },
    { id: "401", name: "401", type: "unauthenticated", text: copy.ref.status.unauthenticated },
  ];
  if (op.needs)
    rows.push({
      id: "403",
      name: "403",
      type: "permission_denied",
      text: withSlot(
        copy.ref.status.permission_denied,
        "permission",
        <code className="help-key">{op.needs}</code>,
      ),
    });
  if (op.params.some((p) => p.in === "path"))
    rows.push({ id: "404", name: "404", type: "not_found", text: copy.ref.status.not_found });
  return (
    <section>
      <h2>{copy.ref.responses}</h2>
      <Fields rows={rows} />
    </section>
  );
}

/** An object's fields (MDX `<ApiObject name>`), nested fields after their parent. */
export function ApiObject({ lang, name }: { lang: Lang; name: string }) {
  const object = devObject(name);
  if (!object) return null;
  const copy = DEV_COPY[lang];
  return (
    <Fields
      rows={fieldRows(
        flatten(object.shape.properties ?? []),
        copy.objects[object.name] ?? {},
        copy,
      )}
    />
  );
}

/** Words with one `{name}` slot filled by a node (a code word, a key). */
function withSlot(template: string, slot: string, node: ReactNode): ReactNode {
  const [before, after] = template.split(`{${slot}}`);
  return (
    <>
      {before}
      {node}
      {after}
    </>
  );
}

/** Words with several `{name}` slots, each filled by a code word. */
function withCodes(template: string, codes: Readonly<Record<string, string>>): ReactNode {
  const parts = template.split(/(\{\w+\})/g);
  return (
    <>
      {parts.map((part, i) => {
        const key = /^\{(\w+)\}$/.exec(part)?.[1];
        const code = key ? codes[key] : undefined;
        return code !== undefined ? (
          <code dir="ltr" key={i}>
            {code}
          </code>
        ) : (
          part
        );
      })}
    </>
  );
}

/**
 * A webhook event (MDX `<EventDetails event>`; the HelpDevelopersApi board): the endpoint bar (POST to
 * the academy's own address), the signing headers, the body with every field the code sends, the
 * answer it expects and the no-personal-data note.
 */
export function EventDetails({ lang, event }: { lang: Lang; event: string }) {
  const e = devEvent(event);
  if (!e) return null;
  const copy = DEV_COPY[lang];
  const rules = DEV.webhooks;
  return (
    <>
      <div className="help-endpoint not-prose">
        <MethodTag method="POST" />
        <code className="help-endpoint-path" dir="ltr">
          {copy.events.endpoint}
        </code>
        <span className="help-endpoint-needs">{copy.events.endpointNote}</span>
      </div>
      <section>
        <h2>{copy.ref.headers}</h2>
        <Fields
          rows={rules.headers.map((h) => ({
            id: h,
            name: h,
            type: h === rules.headers[1] ? "integer" : "string",
            text: withCodes(copy.events.headers[h] ?? "", { signature: DEV_SIGNATURE_VALUE }),
          }))}
        />
      </section>
      <section>
        <h2>{copy.ref.body}</h2>
        <Fields rows={fieldRows(flatten(e.body.properties ?? []), copy.events.fields, copy)} />
      </section>
      <section>
        <h2>{copy.events.response}</h2>
        <p>
          {withCodes(copy.events.responseText, {
            timeout: String(rules.timeoutSeconds),
            attempts: String(rules.maxAttempts),
            min: rules.minBackoff ?? "",
            max: rules.maxBackoff ?? "",
          })}
        </p>
        <p>
          {withCodes(copy.events.checkText, {
            tolerance: String(rules.toleranceSeconds ?? ""),
            id: rules.headers[0] ?? "",
          })}
        </p>
        <Callout kind="note" lang={lang} title={copy.events.noPii}>
          <p>{copy.events.noPiiText}</p>
        </Callout>
      </section>
    </>
  );
}

/** The OpenAPI and SDK cards (HelpApiIntro's side cards). */
function SideCards({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang];
  return (
    <div className="help-dev-cards not-prose">
      <section className="help-dev-card">
        <h3 className="help-dev-card-title">{copy.intro.openapi}</h3>
        <p className="help-dev-card-text">{copy.intro.openapiText}</p>
        <a className="help-button" download href={OPENAPI_PATH}>
          {copy.intro.download}
        </a>
      </section>
      <section className="help-dev-card">
        <h3 className="help-dev-card-title">
          {copy.intro.sdk}
          <InvitationBadge lang={lang} />
        </h3>
        <p className="help-dev-card-text">{copy.intro.sdkText}</p>
      </section>
    </div>
  );
}

/** "By invitation": the badge of anything academies can't use today (the status badge's look). */
export function InvitationBadge({ lang }: { lang: Lang }) {
  return (
    <span className="help-badge" data-size="sm" data-tone="inv">
      <LineIcon name="lock" />
      {DEV_COPY[lang].home.invitation}
    </span>
  );
}

/**
 * The API reference's introduction (MDX `<ApiIntro>`; the HelpApiIntro board): the base URL, how a
 * key authenticates (its prefix, scope and permission groups from the code), which lists page, the
 * Idempotency-Key, the error shape, then the OpenAPI file and the SDK (by invitation).
 */
export function ApiIntro({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang];
  const intro = copy.intro;
  const create = devOperation("identity.createApiKey");
  const levels =
    create?.params.find((p) => p.name === "permissions")?.additional?.enum?.map(String) ?? [];
  const paged = DEV.operations.filter((op) => op.paginated);
  return (
    <>
      <h2 id="base-url">{intro.baseUrl}</h2>
      <div className="help-endpoint not-prose">
        <code className="help-endpoint-path" dir="ltr">
          {DEV.base}
        </code>
        <span className="help-endpoint-needs">{intro.baseNote}</span>
      </div>
      <h2 id="authentication">{intro.auth}</h2>
      <p>{intro.authLede}</p>
      <Fields
        rows={[
          {
            id: "authorization",
            name: intro.authorization,
            type: intro.authorizationType,
            text: fill(intro.authorizationText, { prefix: DEV.keyPrefix }),
          },
          { id: "scope", name: intro.scope, type: intro.scopeType, text: intro.scopeText },
          {
            id: "permissions",
            name: intro.permissions,
            type: fill(intro.permissionsType, { levels: orList(levels, copy.ref.or) }),
            text: (
              <>
                {intro.permissionsText} <KeyGroups lang={lang} />
              </>
            ),
          },
        ]}
      />
      <h2 id="pagination">{intro.pagination}</h2>
      <p>
        {withCodes(intro.paginationText, { limit: "limit", cursor: "cursor", next: "nextCursor" })}
      </p>
      <p>{intro.paginated}</p>
      <ul>
        {paged.map((op) => (
          <li key={op.key}>
            <Link href={langPath(operationPath(op), lang)}>
              {pageTitle(lang, op.group, op.slug)}
            </Link>
          </li>
        ))}
      </ul>
      <h2 id="writes">{intro.writes}</h2>
      <p>{withCodes(intro.writesText, { header: "Idempotency-Key" })}</p>
      <h2 id="errors">{intro.errors}</h2>
      <p>{intro.errorsText}</p>
      <Fields
        rows={ERROR_ROWS.map(({ status, code }) => ({
          id: code,
          name: status,
          type: code,
          text: intro.errorCodes[code],
        }))}
      />
      <Callout kind="note" lang={lang} title={intro.keyCallout}>
        <p>{intro.keyCalloutText}</p>
      </Callout>
      <SideCards lang={lang} />
    </>
  );
}

/** A prompt to copy (the boards' `.v-prompt`), with its Copy button. */
function Prompt({ lang, text }: { lang: Lang; text: string }) {
  const copy = DEV_COPY[lang].mcp;
  return (
    <p className="help-prompt">
      <span dir="auto">{text}</span>
      <CopyButton
        copied={copy.copied}
        failed={CHROME[lang].rail.copyFailed}
        label={copy.copy}
        value={text}
        variant="icon"
      />
    </p>
  );
}

/** "Works with" and the clients' names. */
function WorksWith({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang].mcp;
  return (
    <p className="help-dev-try not-prose">
      <span>{copy.worksWith}</span>
      {["Claude", "ChatGPT", "Cursor", copy.anyClient].map((name) => (
        <span className="help-pill" key={name}>
          {name}
        </span>
      ))}
    </p>
  );
}

/**
 * The MCP server (MDX `<McpServer>`; the HelpMcp board): how a family connects an assistant (three
 * steps with the address and header from the code), the tools with what each needs (its connector
 * scope), the two notes and a question to try.
 */
export function McpServer({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang].mcp;
  const mcp = DEV.mcp;
  const needs = SHELL[lang].developers.needs;
  const codes = { url: `${DEV.base}${mcp.path}`, header: mcp.header, days: String(mcp.grantDays) };
  return (
    <>
      <WorksWith lang={lang} />
      <h2 id="connect">{copy.connect}</h2>
      <Steps lang={lang}>
        {copy.steps.map((step) => (
          <Step key={step.title} title={step.title}>
            <p>
              {withCodes(step.text.replace("{days}", codes.days), {
                url: codes.url,
                header: codes.header,
              })}
            </p>
          </Step>
        ))}
      </Steps>
      <h2 id="tools">{copy.tools}</h2>
      <div className="help-dev-tools not-prose" role="table" aria-label={copy.tools}>
        <div className="help-dev-tool help-dev-tool-head" role="row">
          <span role="columnheader">{copy.tool}</span>
          <span role="columnheader">{copy.does}</span>
          <span role="columnheader">{needs}</span>
        </div>
        {mcp.tools.map((tool) => (
          <div className="help-dev-tool" key={tool.name} role="row">
            <span role="cell">
              <code className="help-field-name" dir="ltr">
                {tool.name}
              </code>
              <span className="help-dev-mode">
                <LineIcon name={tool.mode === "read" ? "list" : "check"} />
                {tool.mode === "read" ? copy.modes.read : copy.modes.confirm}
              </span>
            </span>
            <span className="help-field-text" role="cell">
              {copy.toolText[tool.name]}
            </span>
            <span className="help-dev-needs" role="cell">
              <span className="help-dev-needs-row">
                <span className="help-dev-needs-word">{needs}</span>
                <code className="help-key">{tool.needs}</code>
              </span>
              <span className="help-dev-grant">
                {copy.grant}
                <code dir="ltr">{tool.grant}</code>
              </span>
            </span>
          </div>
        ))}
      </div>
      <Callout kind="note" lang={lang} title={copy.signIn}>
        <p>{copy.signInText}</p>
      </Callout>
      <Callout kind="warning" lang={lang} title={copy.paying}>
        <p>{copy.payingText}</p>
      </Callout>
      <section className="help-dev-card help-dev-agent not-prose">
        <h3 className="help-dev-card-title">{copy.tryIt}</h3>
        <p className="help-dev-card-text">{copy.tryLede}</p>
        <Prompt lang={lang} text={copy.tryPrompt} />
      </section>
    </>
  );
}

/** One changelog entry, ready to draw (the words and the reference resolved on the server). */
export interface ChangelogRow {
  id: string;
  day: string;
  area: string;
  areaLabel: string;
  text: string;
  /** An operation: its method, path and page; else a place in the app. */
  method?: Method;
  path?: string;
  href?: string;
  place?: readonly string[];
}

/** The changelog's entries in `lang`, newest first, each reference read from the catalogue. */
export function changelogRows(lang: Lang): ChangelogRow[] {
  const copy = DEV_COPY[lang].changelog;
  return DEV_CHANGELOG.map((entry) => {
    const base = {
      id: entry.id,
      day: entry.day,
      area: entry.area,
      areaLabel: copy.areas[entry.area],
      text: copy.entries[entry.id] ?? "",
    };
    if (entry.ref.kind === "place") return { ...base, place: copy.place };
    const op = devOperation(entry.ref.key);
    if (op && isMethod(op.method))
      return { ...base, method: op.method, path: op.path, href: langPath(operationPath(op), lang) };
    if (entry.ref.key === DEV.mcp.key && isMethod(DEV.mcp.method))
      return {
        ...base,
        method: DEV.mcp.method,
        path: DEV.mcp.path,
        href: langPath(devPagePath("mcp", "mcp-server"), lang),
      };
    return base;
  });
}

/** A developer page's title in `lang` (the copy's), or its slug when the copy has none. */
export function pageTitle(lang: Lang, section: string, page: string): string {
  const path = `${section}/${page}`;
  return isDevPage(path) ? DEV_COPY[lang].pages[path].title : page;
}

/** The changelog page (MDX `<DevChangelog>`; the HelpChangelog board). */
export function DevChangelog({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang].changelog;
  const rows = changelogRows(lang);
  return (
    <ChangelogList
      areas={CHANGELOG_AREAS.map((id) => ({ id, label: copy.areas[id] }))}
      labels={{
        all: copy.all,
        filter: copy.filter,
        beta: STATUS_WORDS[lang].beta,
        days: Object.fromEntries(rows.map((r) => [r.day, formatDay(r.day, lang)])),
      }}
      rows={rows}
    />
  );
}

/**
 * The Connectors page (MDX `<DevConnectors>`; ACA-2703): the apps an academy can connect today, in
 * the console's order and its own words (lib/developers.generated.json, read from the console's
 * Connectors registry and the catalogue): for each, what it does, what it can access, what stops and
 * what is kept on disconnecting, and the Help Centre article that sets it up, where there is one.
 * Drawn as an ordinary article (headings, lists, a note), the Help Centre's own style.
 */
export function DevConnectors({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang].connectors;
  const labels = DEV.connectors.labels[lang];
  return (
    <>
      <p>{copy.lede}</p>
      <p>{copy.soon}</p>
      <Callout kind="note" lang={lang} title={labels.secretsTitle}>
        {labels.secretsNote}
      </Callout>
      {DEV.connectors.items.map((connector) => {
        const words = connector.words[lang];
        return (
          <section aria-labelledby={`connector-${connector.id}`} key={connector.id}>
            <h2 id={`connector-${connector.id}`}>{connector.name}</h2>
            <p>{words.description}</p>
            <h3>{labels.does}</h3>
            <ul>
              {words.does.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <h3>{labels.access}</h3>
            <ul>
              {words.access.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <h3>{labels.stops}</h3>
            <p>{words.stops}</p>
            <h3>{labels.keeps}</h3>
            <p>{words.keeps}</p>
            {connector.guide ? (
              <p>
                <Link className="help-dev-link" href={langPath(`/${connector.guide}`, lang)}>
                  {fill(copy.guide, { name: connector.name })}
                  <LineIcon name="next" />
                </Link>
              </p>
            ) : null}
          </section>
        );
      })}
    </>
  );
}

/** A block of the Developers home: its tile, its badge, its words and where it leads. */
interface HomeBlock {
  id: keyof DevCopy["home"]["blocks"];
  icon: "lock" | "send" | "chat" | "list";
  href: string;
  invitation: boolean;
  extra?: readonly string[];
}

/**
 * The Developers home (the HelpDevelopers board; the `/developers` folder page): Beta and the day the
 * pages changed, the title, the two actions, the set-up prompt for a coding agent, the four blocks
 * (API keys, webhooks, MCP, and the SDK by invitation), the newest changes and what the pages cover.
 * Every address, event, key prefix and header is read from the generated catalogue.
 */
export function DevelopersHome({ lang }: { lang: Lang }) {
  const copy = DEV_COPY[lang];
  const home = copy.home;
  const intro = devPagePath("get-started", "introduction");
  const firstEvent = DEV.events[0];
  const blocks: readonly HomeBlock[] = [
    {
      id: "keys",
      icon: "lock",
      href: `${langPath(intro, lang)}#authentication`,
      invitation: false,
    },
    {
      id: "webhooks",
      icon: "send",
      href: langPath(firstEvent ? eventPath(firstEvent) : intro, lang),
      invitation: false,
      extra: DEV.events.map((e) => e.type),
    },
    {
      id: "mcp",
      icon: "chat",
      href: langPath(devPagePath("mcp", "mcp-server"), lang),
      invitation: false,
    },
    { id: "sdk", icon: "list", href: langPath(intro, lang), invitation: true },
  ];
  const prompt = fill(home.agentPrompt, {
    intro: absoluteUrl(`${langPath(intro, lang)}.md`),
    event: firstEvent?.type ?? "",
  });
  const latest = changelogRows(lang).slice(0, 4);
  return (
    <div className="help-dev-home not-prose">
      <header className="help-dev-hero">
        <div className="help-badges">
          <StatusBadge kind="beta" lang={lang} />
          <UpdatedBadge day={DEV_UPDATED} lang={lang} />
        </div>
        <h1 className="help-display-title">{home.title}</h1>
        <p className="help-lede">{home.lede}</p>
        <div className="help-dev-actions">
          <Link className="help-cta" href={langPath(intro, lang)}>
            {home.read}
          </Link>
          <a className="help-button" download href={OPENAPI_PATH}>
            {home.download}
          </a>
        </div>
      </header>
      <section aria-labelledby="dev-agent" className="help-dev-card help-dev-agent">
        <h2 className="help-dev-card-title" id="dev-agent">
          {home.agent}
        </h2>
        <p className="help-dev-card-text">{home.agentLede}</p>
        <Prompt lang={lang} text={prompt} />
        <WorksWith lang={lang} />
      </section>
      <ul className="help-dev-blocks">
        {blocks.map((block) => {
          const words = home.blocks[block.id];
          return (
            <li className="help-dev-card help-dev-block" key={block.id}>
              <span className="help-dev-block-top">
                <span aria-hidden className="help-pic">
                  <LineIcon name={block.icon} />
                </span>
                {block.invitation ? (
                  <InvitationBadge lang={lang} />
                ) : (
                  <StatusBadge kind="beta" lang={lang} small />
                )}
              </span>
              <h3 className="help-dev-card-title">{words.title}</h3>
              <p className="help-dev-card-text">
                {words.text}
                {block.extra ? (
                  <>
                    {" "}
                    {block.extra.map((code, i) => (
                      <span key={code}>
                        <code dir="ltr">{code}</code>
                        {i < (block.extra?.length ?? 0) - 1 ? " " : ""}
                      </span>
                    ))}
                  </>
                ) : null}
              </p>
              <Link className="help-dev-link" href={block.href}>
                {words.link}
                <LineIcon name="next" />
              </Link>
            </li>
          );
        })}
      </ul>
      <div className="help-dev-two">
        <section aria-labelledby="dev-changes">
          <div className="help-dev-sec-head">
            <h2 id="dev-changes">{home.changelog}</h2>
            <Link
              className="help-dev-link"
              href={langPath(devPagePath("changelog", "api-changes"), lang)}
            >
              {home.allChanges}
              <LineIcon name="next" />
            </Link>
          </div>
          <ul className="help-dev-card help-dev-latest">
            {latest.map((row) => (
              <li key={row.id}>
                <time className="help-dev-when-sm" dateTime={row.day}>
                  {formatDay(row.day, lang)}
                </time>
                <span className="help-dev-latest-text">
                  <span className="help-chip">{row.areaLabel}</span>
                  {row.text}
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section aria-labelledby="dev-cover">
          <div className="help-dev-sec-head">
            <h2 id="dev-cover">{home.cover}</h2>
          </div>
          <div className="help-dev-card">
            <p className="help-dev-card-text">{home.coverText}</p>
            <dl className="help-dev-kv">
              <div>
                <dt>{home.base}</dt>
                <dd>
                  <code className="help-key">{DEV.base}</code>
                </dd>
              </div>
              <div>
                <dt>{home.authLabel}</dt>
                <dd>
                  <code className="help-key">{`Bearer ${DEV.keyPrefix}…`}</code>
                </dd>
              </div>
              <div>
                <dt>{home.writesNeed}</dt>
                <dd>
                  <code className="help-key">Idempotency-Key</code>
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </div>
  );
}
