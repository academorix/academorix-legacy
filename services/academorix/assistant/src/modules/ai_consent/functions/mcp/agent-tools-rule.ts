import type { JsonSchemaObject } from "./catalogue";

/*
 * How the chat agent's tools are shown to an outside assistant (ACA-2725, agent-tools.ts). Pure.
 *
 * Record handles. In chat a record comes back as a per-question handle (`r1`, `r2` …) and the
 * server keeps the handle → record map in the question's state (agent/handles.ts). An MCP client
 * has no question: every call stands alone. So each record a tool returns gets a sealed handle
 * (`h_` and 16 random characters), stored server-side for an hour under the grant that saw it
 * (handles.ts); a later call that names it is translated back to a fresh `rN` map before the chat
 * tool runs. The id never leaves the server, a made-up or another grant's handle resolves to
 * nothing, and no two calls share a mutable map (no race can point one handle at two records).
 */

/** A sealed handle as an outside assistant sees it. */
export const HANDLE_TOKEN = /^h_[A-Za-z0-9_-]{16}$/;
/** The chat's handle pattern (`@academorix/domain` RecordHandle). */
export const CHAT_HANDLE_PATTERN = "^r\\d{1,3}$";
/** At most this many handles in one call's arguments. */
export const MAX_INPUT_HANDLES = 50;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Every distinct sealed handle in a value, at any depth, in first-seen order. */
export function handleTokensIn(value: unknown): string[] {
  const out: string[] = [];
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      if (HANDLE_TOKEN.test(v) && !out.includes(v)) out.push(v);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (isRecord(v)) Object.values(v).forEach(walk);
  };
  walk(value);
  return out;
}

/** A copy of `value` with every string that is exactly a key of `map` replaced by its value. */
export function replaceStrings(value: unknown, map: ReadonlyMap<string, string>): unknown {
  if (typeof value === "string") return map.get(value) ?? value;
  if (Array.isArray(value)) return value.map((v) => replaceStrings(v, map));
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = replaceStrings(v, map);
    return out;
  }
  return value;
}

const HANDLE_DESCRIPTION = "A record's handle (h_…) from an earlier result.";

/** A copy of a JSON Schema where every chat handle field takes a sealed handle instead. */
function sealHandleFields(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(sealHandleFields);
  if (!isRecord(node)) return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node)) out[k] = sealHandleFields(v);
  if (out.pattern === CHAT_HANDLE_PATTERN) {
    out.pattern = HANDLE_TOKEN.source;
    out.description = HANDLE_DESCRIPTION;
  }
  return out;
}

/**
 * The MCP input schema for a chat tool from its JSON Schema (zod's `toJSONSchema`): an object,
 * handle fields sealed, `additionalProperties: false`, and a write's `confirmationToken`. Anything
 * that isn't an object schema becomes an empty object (the tool's own zod check still runs).
 */
export function mcpInputSchema(json: unknown, write: boolean): JsonSchemaObject {
  const sealed = sealHandleFields(json);
  const props = isRecord(sealed) && isRecord(sealed.properties) ? sealed.properties : {};
  const required =
    isRecord(sealed) && Array.isArray(sealed.required)
      ? sealed.required.filter((x): x is string => typeof x === "string")
      : [];
  const properties: Record<string, unknown> = { ...props };
  if (write)
    properties.confirmationToken = {
      type: "string",
      description: "The token from the preview, once the person approved it in Academorix.",
    };
  return {
    type: "object",
    properties,
    ...(required.length ? { required } : {}),
    additionalProperties: false,
  };
}

/** "my_schedule" -> "My schedule". */
export function toolTitle(name: string): string {
  const words = name.split("_").filter(Boolean).join(" ");
  return words ? `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}` : name;
}

/** What every adapted write adds to its description (threat SA: a typed yes approves nothing). */
export const WRITE_APPROVAL_NOTE =
  "The first call returns a preview and a confirmationToken; show the preview to the person. They approve it in Academorix, never in this chat (a yes typed here approves nothing); once they have, call again with the same arguments and the token.";

/** An adapted tool's description: the chat's, the handle note, and for a write the approval note. */
export function mcpDescription(chat: string, write: boolean): string {
  const handles = /\bhandle/.test(chat)
    ? " Records are named by the handle (h_…) an earlier result gave them."
    : "";
  return `${chat}${handles}${write ? ` ${WRITE_APPROVAL_NOTE}` : ""}`;
}

/** structuredContent is a JSON object: an object result as it is, anything else under `result`. */
export const structured = (v: unknown): Record<string, unknown> =>
  isRecord(v) ? v : { result: v };
