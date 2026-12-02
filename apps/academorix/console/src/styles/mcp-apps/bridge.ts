import {
  MCP_APPS_PROTOCOL_VERSION,
  mcpCardOfMeta,
  type McpCard,
} from "@academorix/domain/ai-mcp-cards";

/*
 * The card's side of MCP Apps (ACA-2727, apps/academorix/docs/src/internal/standards/ui.md "Cards inside outside assistants"):
 * JSON-RPC 2.0 over postMessage with the host (Claude, ChatGPT …) that framed the card. Pure apart
 * from the port the caller hands in.
 *
 *   card → host   ui/initialize (its protocol version and name), then ui/notifications/initialized;
 *                 ui/notifications/size-changed whenever the card's size changes
 *   host → card   the initialize answer and ui/notifications/host-context-changed (theme, locale,
 *                 time zone); ui/notifications/tool-result (the one result the card draws);
 *                 ui/notifications/tool-cancelled; ping and ui/resource-teardown (answered {})
 *
 * The card reads ONLY the card model the server put in that result's `_meta` (checked strictly by
 * `mcpCardOfMeta`); it never reads the tool's arguments (`tool-input` is ignored), never calls a
 * tool, never opens a link and never fetches. A message that isn't from the parent frame is
 * ignored. What the card sends is its own protocol traffic and its size, nothing of the result.
 */

export interface HostContext {
  theme: "light" | "dark" | null;
  locale: string | null;
  timeZone: string | null;
}

export const EMPTY_CONTEXT: HostContext = { theme: null, locale: null, timeZone: null };

/** What the card shows: waiting for the result, the card, or nothing (no card model). */
export type CardState = { phase: "waiting" } | { phase: "card"; card: McpCard } | { phase: "none" };

/** The frame the card talks through (the browser's parent window; tests pass their own). */
export interface BridgePort {
  post(message: unknown): void;
  /** Calls the handler for every message; `fromHost` is true only for the parent frame's. */
  listen(handler: (message: unknown, fromHost: boolean) => void): () => void;
}

export interface BridgeHandlers {
  onContext(context: HostContext): void;
  onState(state: CardState): void;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const shortText = (v: unknown, max: number): string | null =>
  typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null;

/** The parts of a host context the card uses, merged over what it knew. */
export function mergeHostContext(known: HostContext, v: unknown): HostContext {
  if (!isRecord(v)) return known;
  const theme = v.theme === "light" || v.theme === "dark" ? v.theme : undefined;
  const locale = shortText(v.locale, 35);
  const timeZone = shortText(v.timeZone, 64);
  return {
    theme: theme ?? known.theme,
    locale: locale ?? known.locale,
    timeZone: timeZone ?? known.timeZone,
  };
}

/** The state a tool result puts the card in: its card model, or none. */
export function stateOfResult(params: unknown): CardState {
  const card = isRecord(params) ? mcpCardOfMeta(params._meta) : null;
  return card ? { phase: "card", card } : { phase: "none" };
}

export const APP_INFO = { name: "academorix-card", version: "1.0.0" } as const;

type RpcId = string | number;
const isRpcId = (v: unknown): v is RpcId =>
  typeof v === "string" || (typeof v === "number" && Number.isFinite(v));

/** Starts the conversation with the host; returns stop and the size reporter. */
export function startBridge(
  port: BridgePort,
  handlers: BridgeHandlers,
): { reportSize(width: number, height: number): void; stop(): void } {
  let context = EMPTY_CONTEXT;
  let nextId = 1;
  const initId = nextId++;
  let lastSize = "";
  const answer = (id: RpcId, result: unknown) => port.post({ jsonrpc: "2.0", id, result });

  const stop = port.listen((m, fromHost) => {
    if (!fromHost || !isRecord(m) || m.jsonrpc !== "2.0") return;
    if (m.id === initId && m.method === undefined) {
      if (isRecord(m.result)) {
        context = mergeHostContext(context, m.result.hostContext);
        handlers.onContext(context);
      }
      port.post({ jsonrpc: "2.0", method: "ui/notifications/initialized", params: {} });
      return;
    }
    if (typeof m.method !== "string") return;
    switch (m.method) {
      case "ui/notifications/tool-result":
        handlers.onState(stateOfResult(m.params));
        return;
      case "ui/notifications/tool-cancelled":
        handlers.onState({ phase: "none" });
        return;
      case "ui/notifications/host-context-changed":
        context = mergeHostContext(context, m.params);
        handlers.onContext(context);
        return;
      case "ping":
      case "ui/resource-teardown":
        if (isRpcId(m.id)) answer(m.id, {});
        return;
      default:
        if (isRpcId(m.id))
          port.post({
            jsonrpc: "2.0",
            id: m.id,
            error: { code: -32601, message: "Method not found" },
          });
    }
  });

  port.post({
    jsonrpc: "2.0",
    id: initId,
    method: "ui/initialize",
    params: {
      protocolVersion: MCP_APPS_PROTOCOL_VERSION,
      appInfo: APP_INFO,
      appCapabilities: { availableDisplayModes: ["inline"] },
    },
  });

  return {
    reportSize(width, height) {
      const w = Math.ceil(width);
      const h = Math.ceil(height);
      const key = `${w}x${h}`;
      if (key === lastSize || !w || !h) return;
      lastSize = key;
      port.post({
        jsonrpc: "2.0",
        method: "ui/notifications/size-changed",
        params: { width: w, height: h },
      });
    },
    stop,
  };
}
