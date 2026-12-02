import { randomBytes } from "node:crypto";

import { StructKeyspace, expireInHours } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../../platform/service-kit/cache-cluster";
import {
  Handles,
  type HandleKind,
  type HandleRecord,
} from "../../../chat/functions/handles.function";
import { handleTokensIn, MAX_INPUT_HANDLES, replaceStrings } from "./agent-tools-rule";

/*
 * Sealed record handles for outside assistants (agent-tools-rule.ts explains why). Each handle is
 * its own cache entry, keyed by the academy and the OAuth grant that was shown it, for an hour:
 * another grant (another app, another person, another academy) can't resolve it, and nothing is
 * kept once it expires. The entry holds what the chat's handle map holds (kind, id, label and the
 * server-only facts actions use); it never reaches the client.
 */

export interface McpHandleKey {
  tenant: string;
  grant: string;
  handle: string;
}

export interface McpHandleRecord {
  kind: string;
  id: string;
  label: string;
  sub: string | null;
  at: string | null;
  /** Server-only facts (canonical JSON), never sent to a client. */
  data: string | null;
}

export const mcpHandles = new StructKeyspace<McpHandleKey, McpHandleRecord>(cluster, {
  keyPattern: "assistant/mcp-handle/:tenant/:grant/:handle",
  defaultExpiry: expireInHours(1),
});

/** Whose handles these are: the academy and the grant, both from the token, never from input. */
export interface HandleOwner {
  tenant: string;
  grant: string;
}

const HANDLE_KINDS: readonly HandleKind[] = [
  "team",
  "athlete",
  "session",
  "invoice",
  "booking",
  "board",
  "goal",
  "fixture",
];
const isHandleKind = (k: string): k is HandleKind => HANDLE_KINDS.some((x) => x === k);

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function toStored(r: HandleRecord): McpHandleRecord {
  return {
    kind: r.kind,
    id: r.id,
    label: r.label,
    sub: r.sub ?? null,
    at: r.at ?? null,
    data: r.data ? JSON.stringify(r.data) : null,
  };
}

function fromStored(s: McpHandleRecord): HandleRecord | null {
  if (!isHandleKind(s.kind)) return null;
  let data: Record<string, unknown> | undefined;
  if (s.data) {
    try {
      const v: unknown = JSON.parse(s.data);
      if (isRecord(v)) data = v;
    } catch {
      data = undefined;
    }
  }
  return {
    kind: s.kind,
    id: s.id,
    label: s.label,
    sub: s.sub,
    at: s.at,
    ...(data ? { data } : {}),
  };
}

/** The arguments with every sealed handle replaced by a `rN` of a fresh map, or why not. */
export type ResolvedInput =
  | { ok: true; input: unknown; handles: Handles; sealed: Map<string, string> }
  | { ok: false; reason: "unknown_handle" | "too_many_handles" };

/**
 * Translates an outside assistant's arguments for a chat tool. `sealed` maps each `rN` back to the
 * sealed handle the client sent, so the same record keeps its handle in the answer.
 */
export async function resolveHandles(owner: HandleOwner, args: unknown): Promise<ResolvedInput> {
  const tokens = handleTokensIn(args);
  if (tokens.length > MAX_INPUT_HANDLES) return { ok: false, reason: "too_many_handles" };
  const entries: [string, HandleRecord][] = [];
  const toChat = new Map<string, string>();
  const sealed = new Map<string, string>();
  for (const token of tokens) {
    const stored = await mcpHandles
      .get({ tenant: owner.tenant, grant: owner.grant, handle: token })
      .catch(() => undefined);
    const r = stored ? fromStored(stored) : null;
    if (!r) return { ok: false, reason: "unknown_handle" };
    const h = `r${entries.length + 1}`;
    entries.push([h, r]);
    toChat.set(token, h);
    sealed.set(h, token);
  }
  return { ok: true, input: replaceStrings(args, toChat), handles: new Handles(entries), sealed };
}

/**
 * The tool's answer with every `rN` replaced by a sealed handle: the client's own for a record it
 * named, a new one (stored for an hour under this grant) for a record it hasn't seen.
 */
export async function sealHandles(
  owner: HandleOwner,
  handles: Handles,
  sealed: Map<string, string>,
  value: unknown,
): Promise<unknown> {
  const map = new Map(sealed);
  for (const [h, r] of handles.entries()) {
    if (map.has(h)) continue;
    const token = `h_${randomBytes(12).toString("base64url")}`;
    await mcpHandles.set({ tenant: owner.tenant, grant: owner.grant, handle: token }, toStored(r));
    map.set(h, token);
  }
  return replaceStrings(value, map);
}
