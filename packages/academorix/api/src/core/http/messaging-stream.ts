import { Reconnector, type SocketOpener } from "@academorix/collaboration";

/*
 * The messaging stream `/messaging/stream` (`api.streamOut`, services/academorix/comms/messaging/src/modules/messaging/actions/stream.action.ts):
 * `hello` on connect, then a `message`, `read`, `delivered` or `update` frame (thread id,
 * message id — ids only) for each committed write in a thread the caller is a member of
 * (`delivered` goes to the senders whose messages reached a device), and `ping` as a keep-alive. The
 * tenant and user are the session's; the client sends nothing.
 *
 * One connection shared by every subscriber: opened on the first, closed after the last,
 * reconnecting with the shared backoff. `live(true)` on every connect and to a subscriber that
 * joins an open socket (frames sent while it wasn't listening were missed — refetch),
 * `live(false)` when it drops (fall back to polling).
 */

export interface MessagingEvent {
  /**
   * `update`: a reaction, an edit or a link preview on an existing message. `delivered`: a
   * member's device received the caller's messages in the thread.
   */
  kind: "message" | "read" | "delivered" | "update";
  threadId: string;
  messageId?: string;
}

export interface MessagingListener {
  event(e: MessagingEvent): void;
  live(open: boolean): void;
}

export interface MessagingFeed {
  subscribe(listener: MessagingListener): () => void;
  /** The socket is open right now. */
  isLive(): boolean;
  /** Drop the connection and every listener (sign-out). */
  close(): void;
}

/** A thread frame, or null for `hello` / `ping` / anything malformed. */
export function parseMessagingFrame(data: unknown): MessagingEvent | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  if (f.t !== "message" && f.t !== "read" && f.t !== "delivered" && f.t !== "update") return null;
  if (typeof f.threadId !== "string" || !f.threadId) return null;
  return {
    kind: f.t,
    threadId: f.threadId,
    ...(typeof f.messageId === "string" ? { messageId: f.messageId } : {}),
  };
}

export function createMessagingFeed(open: SocketOpener, path = "/messaging/stream"): MessagingFeed {
  const listeners = new Set<MessagingListener>();
  let conn: Reconnector | null = null;
  let live = false;
  const setLive = (v: boolean) => {
    live = v;
    for (const l of listeners) l.live(v);
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (live) listener.live(true); // joining an open socket
      if (!conn) {
        conn = new Reconnector(open, path, {
          open: () => setLive(true),
          message: (data) => {
            const e = parseMessagingFrame(data);
            if (e) for (const l of listeners) l.event(e);
          },
          down: () => setLive(false),
        });
        conn.start();
      }
      return () => {
        listeners.delete(listener);
        if (!listeners.size && conn) {
          conn.stop();
          conn = null;
          live = false;
        }
      };
    },
    isLive: () => live,
    close() {
      listeners.clear();
      conn?.stop();
      conn = null;
      live = false;
    },
  };
}
