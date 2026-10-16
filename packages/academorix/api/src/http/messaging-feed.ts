import { Reconnector, type SocketOpener } from "@academorix/collaboration";

/*
 * The messaging feed: one `api.streamOut` (`/messaging/stream`) shared by every subscriber.
 * The server sends `hello` on connect, `message` per committed send or read mark in the
 * caller's threads (ids only), and `ping` as a keep-alive. The tenant and user are the
 * session's; the client sends nothing.
 *
 * Opened on the first subscriber, closed after the last; reconnects with the shared backoff
 * (1 s, 2 s, 4 s … 30 s). Every connect after the first is reported as `reconnected`, because
 * messages made while the socket was down were missed.
 */

export interface MessageFrame {
  kind: "message" | "read";
  threadId: string;
  messageId?: string;
  at: string;
}

export interface MessageFeedListener {
  /** A new message in a thread or a read mark. */
  frame(f: MessageFrame): void;
  /** The feed came back after a drop (or a server-side rotation): refetch what is on screen. */
  reconnected(): void;
}

export interface MessageFeed {
  subscribe(listener: MessageFeedListener): () => void;
  /** Drop the connection and every listener (sign-out). */
  close(): void;
}

/** A `message` or `read` frame, or null for `hello` / `ping` / anything malformed. */
export function parseMessageFrame(data: unknown): MessageFrame | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  if (f.t !== "message" && f.t !== "read") return null;
  if (typeof f.threadId !== "string" || !f.threadId) return null;
  if (typeof f.at !== "string") return null;
  const kind = f.t as "message" | "read";
  return {
    kind,
    threadId: f.threadId,
    messageId: typeof f.messageId === "string" ? f.messageId : undefined,
    at: f.at,
  };
}

export function createMessageFeed(open: SocketOpener, path = "/messaging/stream"): MessageFeed {
  const listeners = new Set<MessageFeedListener>();
  let conn: Reconnector | null = null;
  let opened = false;

  const start = () => {
    opened = false;
    conn = new Reconnector(open, path, {
      open: () => {
        if (opened) for (const l of listeners) l.reconnected();
        opened = true;
      },
      message: (data) => {
        const frame = parseMessageFrame(data);
        if (frame) for (const l of listeners) l.frame(frame);
      },
      down: () => undefined,
    });
    conn.start();
  };

  return {
    subscribe(listener) {
      listeners.add(listener);
      if (!conn) start();
      return () => {
        listeners.delete(listener);
        if (!listeners.size && conn) {
          conn.stop();
          conn = null;
        }
      };
    },
    close() {
      listeners.clear();
      conn?.stop();
      conn = null;
    },
  };
}
