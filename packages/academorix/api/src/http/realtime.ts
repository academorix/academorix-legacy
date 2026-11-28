import {
  PresenceSession,
  type LiveDocSession,
  type OpenSocket,
  type SocketHandlers,
  type SocketOpener,
} from "@academorix/collaboration";

import { createAssistantChat, type AssistantChat } from "./assistant-chat";
import { createChangeFeed, type ChangeFeed } from "./live-changes";
import { createCommunityFeed, type CommunityFeed } from "./community-stream";
import { createMessagingFeed, type MessagingFeed } from "./messaging-stream";

/*
 * `createRealtime` — spec 047's streams over the same Encore API origin as `createHttpClient`
 * (no second vendor, no Worker in the path): `/presence`, `/studio/sync/:boardId` and
 * `/website/sync`, all `api.streamInOut` (a WebSocket after the handshake).
 *
 * Credentials ride the handshake the way the HTTP client sends them: the console's HttpOnly
 * session cookie goes with a same-site WebSocket by itself; the mobile app's bearer travels as
 * the `Authorization` header (React Native's WebSocket accepts headers). The active scope is
 * not sent — presence Rooms are tenant-wide and admission is the owner's read check.
 */

export type RealtimeAuth = { kind: "cookie" } | { kind: "bearer"; token(): Promise<string | null> };

/** The WebSocket constructor (React Native's takes a third `{ headers }` argument). */
type WebSocketCtor = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => WebSocket;

export interface RealtimeOptions {
  /** The Encore API origin, e.g. `http://localhost:4000`. */
  baseURL: string;
  auth: RealtimeAuth;
  WebSocket?: WebSocketCtor;
}

export interface Realtime {
  /** The app's one presence connection (opened on the first Room join). */
  presence(): PresenceSession;
  /** A Live Board connection; the caller closes it. */
  /** Loaded on demand: Yjs (the doc session) stays out of the apps' first load. */
  liveDoc(boardId: string): Promise<LiveDocSession>;
  /**
   * The academy website's shared live draft (`/website/sync`, plan sites-builder §18, behind
   * `sites.coedit`): the caller's own academy, so no id. Loaded on demand; the caller closes it.
   */
  siteDoc(): Promise<LiveDocSession>;
  /** The live-tables feed `/live/changes` (`api.streamOut`, `live-changes.ts`). */
  changes(): ChangeFeed;
  /** The messaging stream `/messaging/stream` (`messaging-stream.ts`). */
  messaging(): MessagingFeed;
  /** The community stream `/community/stream` (`community-stream.ts`). */
  community(): CommunityFeed;
  /** The Assistant chat `/assistant/chat` (one socket per question, `assistant-chat.ts`). */
  assistantChat(): AssistantChat;
  /** Close everything (sign-out, tenant switch). */
  close(): void;
}

export function wsUrl(baseURL: string, path: string): string {
  const u = new URL(path, baseURL.replace(/\/$/, "") + "/");
  u.protocol = u.protocol === "https:" ? "wss:" : "ws:";
  return u.toString();
}

export function webSocketOpener(opts: RealtimeOptions): SocketOpener {
  const WS = opts.WebSocket ?? (globalThis.WebSocket as unknown as WebSocketCtor | undefined);
  return (path: string, h: SocketHandlers): OpenSocket => {
    let ws: WebSocket | null = null;
    let closed = false;
    const queue: string[] = [];
    const fail = () => {
      if (closed) return;
      closed = true;
      h.onClose({ final: false });
    };
    const connect = async () => {
      if (!WS) return fail();
      let headers: Record<string, string> | undefined;
      if (opts.auth.kind === "bearer") {
        const token = await opts.auth.token().catch(() => null);
        if (!token) {
          closed = true;
          return h.onClose({ final: true });
        }
        headers = { Authorization: `Bearer ${token}` };
      }
      if (closed) return;
      try {
        ws = headers
          ? new WS(wsUrl(opts.baseURL, path), undefined, { headers })
          : new WS(wsUrl(opts.baseURL, path));
      } catch {
        return fail();
      }
      ws.addEventListener("open", () => {
        for (const m of queue.splice(0)) ws?.send(m);
        h.onOpen();
      });
      ws.addEventListener("message", (e: MessageEvent) => {
        try {
          h.onMessage(JSON.parse(String(e.data)));
        } catch {
          // not a frame of ours
        }
      });
      ws.addEventListener("close", fail);
      ws.addEventListener("error", () => ws?.close());
    };
    void connect();
    return {
      send(message: object) {
        const data = JSON.stringify(message);
        if (ws && ws.readyState === 1) ws.send(data);
        else queue.push(data);
      },
      close() {
        closed = true;
        ws?.close();
      },
    };
  };
}

export function createRealtime(opts: RealtimeOptions): Realtime {
  const open = webSocketOpener(opts);
  let presence: PresenceSession | null = null;
  let feed: ChangeFeed | null = null;
  let messaging: MessagingFeed | null = null;
  let community: CommunityFeed | null = null;
  const docs = new Set<LiveDocSession>();
  const track = (s: LiveDocSession): LiveDocSession => {
    docs.add(s);
    const close = s.close.bind(s);
    s.close = () => {
      docs.delete(s);
      close();
    };
    return s;
  };
  return {
    presence: () => (presence ??= new PresenceSession(open, "/presence")),
    changes: () => (feed ??= createChangeFeed(open)),
    messaging: () => (messaging ??= createMessagingFeed(open)),
    community: () => (community ??= createCommunityFeed(open)),
    assistantChat: () => createAssistantChat(open),
    async liveDoc(boardId: string) {
      const { LiveDocSession } = await import("@academorix/collaboration/doc-session");
      return track(new LiveDocSession(open, `/studio/sync/${encodeURIComponent(boardId)}`));
    },
    async siteDoc() {
      const { LiveDocSession } = await import("@academorix/collaboration/doc-session");
      return track(new LiveDocSession(open, "/website/sync"));
    },
    close() {
      presence?.close();
      presence = null;
      feed?.close();
      feed = null;
      messaging?.close();
      messaging = null;
      community?.close();
      community = null;
      for (const d of docs) d.close();
    },
  };
}
