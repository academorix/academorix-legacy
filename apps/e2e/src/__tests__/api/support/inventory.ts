import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** One node of the schema tree packages/academorix/cli/src/core/scripts/api/api-inventory.script.mjs writes. */
export interface Schema {
  type?: "string" | "number" | "boolean" | "object" | "array" | "null" | "any" | "void";
  enum?: (string | number | boolean)[];
  nullable?: boolean;
  format?: string;
  items?: Schema;
  properties?: Record<string, Schema & { constraints?: Record<string, string | true> }>;
  required?: string[];
  additionalProperties?: Schema;
  anyOf?: Schema[];
  truncated?: boolean;
  /** Response props only: `header` when the field is an HTTP header, not a body key. */
  in?: "header";
  name?: string;
  constraints?: Record<string, string | true>;
}

export interface Field {
  name: string;
  wireName: string;
  in: "path" | "query" | "header" | "body";
  required: boolean;
  schema: Schema;
}

export interface Endpoint {
  service: string;
  endpoint: string;
  kind: "typed" | "raw" | "streamIn" | "streamOut" | "streamInOut";
  methods: string[];
  path: string;
  auth: boolean;
  expose: boolean;
  raw: boolean;
  tags: string[];
  sensitive?: boolean;
  pathParams: string[];
  idempotencyKey: boolean;
  fields: Field[];
  response: Schema | null;
  source: string;
}

interface InventoryFile {
  total: number;
  byService: Record<string, number>;
  endpoints: Endpoint[];
}

let cached: InventoryFile | undefined;

/** The generated inventory (`pnpm academorix api inventory`). */
export function loadInventory(): InventoryFile {
  cached ??= JSON.parse(
    readFileSync(fileURLToPath(new URL("../inventory.json", import.meta.url)), "utf8"),
  ) as InventoryFile;
  return cached;
}

export const primaryMethod = (e: Endpoint): string => {
  const m = e.methods[0] ?? "GET";
  return m === "*" ? "GET" : m;
};
export const isWrite = (e: Endpoint): boolean =>
  primaryMethod(e) !== "GET" && primaryMethod(e) !== "HEAD";
export const label = (e: Endpoint): string => `${primaryMethod(e)} ${e.path}`;
