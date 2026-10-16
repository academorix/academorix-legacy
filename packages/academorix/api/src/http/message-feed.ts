import { Reconnector, type SocketOpener } from "@academorix/collaboration";

/*
 * The inbox feed: the caller's own `api.streamOut` (`/messages/stream`, services/comms/messaging).
 * The server sends `hello` on connect, `message` per change to one of the caller's threads (a new
 * message, a read mark or a hide on another device — thread id only, never a body or a name) and
 * `ping` as a keep-alive. A nudge says "refetch"; what the caller may read is the API's answer.
 *
 * Opened on the first subscriber, closed after the last; reconnects with the shared backoff
 * (1 s, 2 s, 4 s … 30 s). Every connect after the first is reported as `reconnected`, because
 * messages that arrived while the socket was down were missed.
 */

export interface MessageNudge {
  threadId: string;
}

export interface MessageFeedListener {
  message(n: MessageNudge): void;
  /** The feed came back after a drop (or a server-side rotation): refetch what is on screen. */
  reconnected(): void;
}

export interface MessageFeed {
  subscribe(listener: MessageFeedListener): () => void;
  /** Drop the connection and every listener (sign-out). */
  close(): void;
}

/** A `message` frame, or null for `hello` / `ping` / anything malformed. */
export function parseMessageFrame(data: unknown): MessageNudge | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  if (f.t !== "message") return null;
  if (typeof f.threadId !== "string" || !f.threadId) return null;
  return { threadId: f.threadId };
}

export function createMessageFeed(open: SocketOpener, path = "/messages/stream"): MessageFeed {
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
        const n = parseMessageFrame(data);
        if (n) for (const l of listeners) l.message(n);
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
