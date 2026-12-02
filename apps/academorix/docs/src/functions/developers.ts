import facts from "./developers.generated.json" with { type: "json" };

/**
 * What the developer pages read (ACA-2680 item 4): lib/developers.generated.json, written by
 * scripts/developers-gen.mjs from the generated API catalogue, and the small helpers that turn its
 * shapes into what a page shows. Nothing here is typed by hand: an endpoint, a field or an example
 * that is not in the catalogue can't reach a page.
 *
 * Plain TypeScript a Node test can run as it is.
 */

/** A field or a body as the inventory describes it (the generator's `shape`). */
export interface DevShape {
  type: string;
  enum?: readonly (string | number)[];
  nullable?: boolean;
  /** The shape's name in the API (`ApiKeyView`), when it has one. */
  ref?: string;
  items?: DevShape;
  properties?: readonly DevField[];
  additional?: DevShape;
}

export interface DevField extends DevShape {
  name: string;
  required: boolean;
  /** Where a request field goes: `path`, `query` or `body`. */
  in?: string;
}

export interface DevOperation {
  key: string;
  group: string;
  slug: string;
  method: string;
  path: string;
  write: boolean;
  permission: readonly string[];
  /** The iam permission key the call needs (the endpoint bar's "Needs"). */
  needs: string | null;
  risk: string | null;
  idempotency: string;
  idempotencyKey: boolean;
  actors: readonly string[];
  tool: string | null;
  source: string;
  params: readonly DevField[];
  response: DevShape | null;
  example: unknown;
  paginated: boolean;
}

export interface DevObject {
  slug: string;
  group: string;
  name: string;
  schema: string;
  shape: DevShape;
  example: unknown;
}

export interface DevEvent {
  type: string;
  group: string;
  slug: string;
  topic: string | null;
  service: string;
  payload: string | null;
  delivery: string | null;
  source: string;
  body: DevShape;
  example: unknown;
}

export interface DevMcpTool {
  name: string;
  mode: string;
  /** The permission the server checks before the tool runs (`billing.read`). */
  needs: string;
  /** The connector scope a person grants the assistant in Connected apps. */
  grant: string;
  inputs: readonly string[];
}

/** The page's languages (the generator writes en, ar and ru). */
type DevLang = "en" | "ar" | "ru";

/** One connector on the Connectors page, in the console's words (ACA-2703). */
export interface DevConnector {
  id: string;
  /** The product's name, never translated. */
  name: string;
  category: string;
  /** What connecting it unlocks (packages/academorix/domain/src/core/integrations.ts). */
  unlocks: readonly string[];
  /** The Help Centre article that sets it up (`pay/taking-payments/…`), or null. */
  guide: string | null;
  words: Record<
    DevLang,
    {
      description: string;
      does: readonly string[];
      access: readonly string[];
      stops: string;
      keeps: string;
    }
  >;
}

/** The Connectors page's headings and note, the console's own words. */
export interface DevConnectorLabels {
  title: string;
  does: string;
  access: string;
  stops: string;
  keeps: string;
  secretsTitle: string;
  secretsNote: string;
}

export interface DevFacts {
  base: string;
  keyPrefix: string;
  keyGroups: readonly string[];
  groups: readonly string[];
  operations: readonly DevOperation[];
  objects: readonly DevObject[];
  events: readonly DevEvent[];
  webhooks: {
    headers: readonly string[];
    timeoutSeconds: number;
    maxAttempts: number;
    minBackoff: string | null;
    maxBackoff: string | null;
    toleranceSeconds: number | null;
    secretPrefix: string;
  };
  mcp: {
    key: string;
    method: string;
    path: string;
    header: string;
    protocol: string;
    grantDays: number;
    source: string;
    tools: readonly DevMcpTool[];
  };
  connectors: {
    items: readonly DevConnector[];
    labels: Record<DevLang, DevConnectorLabels>;
  };
}

export const DEV: DevFacts = facts;

/** The Developers tab's address and its pages' (`/developers/<section>/<page>`). */
export const DEV_ROOT = "/developers";

export const devPagePath = (section: string, page: string) => `${DEV_ROOT}/${section}/${page}`;

/** The OpenAPI file the generator writes into public/. */
export const OPENAPI_PATH = "/developers/openapi-v1.json";

export function devOperation(key: string): DevOperation | undefined {
  return DEV.operations.find((op) => op.key === key);
}

export function devObject(name: string): DevObject | undefined {
  return DEV.objects.find((o) => o.name === name);
}

export function devEvent(type: string): DevEvent | undefined {
  return DEV.events.find((e) => e.type === type);
}

/** The object page a named response shape has (`ApiKeyView` → the ApiKey object), if any. */
export function objectFor(schema: string | undefined): DevObject | undefined {
  return schema ? DEV.objects.find((o) => o.schema === schema) : undefined;
}

/** A field with its dotted path, nested fields after their parent (`data.counts.present`). */
export interface FlatField {
  path: string;
  field: DevField;
}

export function flatten(fields: readonly DevField[], prefix = ""): FlatField[] {
  return fields.flatMap((field) => {
    const path = prefix ? `${prefix}.${field.name}` : field.name;
    const children = field.type === "object" && field.properties ? field.properties : [];
    return [{ path, field }, ...flatten(children, path)];
  });
}

/** The words a type line uses, in the reader's language. */
export interface TypeWords {
  optional: string;
  orNull: string;
  or: string;
}

/** A list of values joined the way the language writes it: `"a", "b" or "c"`. */
export function orList(values: readonly string[], or: string): string {
  if (values.length <= 1) return values.join("");
  return `${values.slice(0, -1).join(", ")} ${or} ${values[values.length - 1]}`;
}

/** The bare type of a shape: `string`, `"full" or "read"`, `ApiKey[]`, `object`. */
function bareType(node: DevShape, words: TypeWords): string {
  if (node.enum?.length)
    return orList(
      node.enum.map((v) => JSON.stringify(v)),
      words.or,
    );
  if (node.type === "array" && node.items) {
    const item = objectFor(node.items.ref)?.name ?? bareType(node.items, words);
    return `${item}[]`;
  }
  if (node.type === "object") return objectFor(node.ref)?.name ?? "object";
  return node.type;
}

/** A field's type line as the boards write it: `string, optional`, `object or null`. */
export function typeLine(field: DevShape & { required?: boolean }, words: TypeWords): string {
  const bare = bareType(field, words);
  const typed = field.nullable ? words.orNull.replace("{type}", bare) : bare;
  return field.required === false ? `${typed}, ${words.optional}` : typed;
}

/** A response's shape in one line: `{ items: WebhookDelivery[], nextCursor }`. */
export function shapeSummary(node: DevShape | null): string {
  if (!node) return "{}";
  const named = objectFor(node.ref);
  if (named) return named.name;
  if (node.type === "array" && node.items) return `${shapeSummary(node.items)}[]`;
  if (node.type !== "object" || !node.properties) return node.type;
  const parts = node.properties.map((p) => {
    const inner = shapeSummary(p);
    return inner === p.type ? p.name : `${p.name}: ${inner}`;
  });
  return `{ ${parts.join(", ")} }`;
}

/** The objects a response holds (for its link to the object's page). */
export function objectsIn(node: DevShape | null | undefined): DevObject[] {
  if (!node) return [];
  const own = objectFor(node.ref);
  const nested = [...(node.properties ?? []), node.items, node.additional].flatMap((child) =>
    child ? objectsIn(child) : [],
  );
  return [...(own ? [own] : []), ...nested].filter(
    (o, i, all) => all.findIndex((x) => x.name === o.name) === i,
  );
}

/** The developer page of an operation, an object or an event. */
export const operationPath = (op: DevOperation) => devPagePath(op.group, op.slug);
export const objectPath = (o: DevObject) => devPagePath(o.group, o.slug);
export const eventPath = (e: DevEvent) => devPagePath("events", e.slug);

/** The page of a sidebar entry, `developers/<section>/<page>`, and its method, for the tree's tag. */
export function pageMethod(key: string): string | undefined {
  return DEV.operations.find((op) => `developers/${op.group}/${op.slug}` === key)?.method;
}
