import { Reconnector, type SocketOpener } from "@academorix/collaboration";

/*
 * The live-tables feed: one `api.streamOut` (`/live/changes`) shared by every subscriber in the
 * app. The server sends `hello` on connect, `change` per committed write the caller may hear
 * about (resource, public id, op — ids only), and `ping` as a keep-alive. The tenant and grants
 * are the session's; the client sends nothing.
 *
 * Opened on the first subscriber, closed after the last; reconnects with the shared backoff
 * (1 s, 2 s, 4 s … 30 s). Every connect after the first is reported as `reconnected`, because
 * changes made while the socket was down were missed.
 */

export type LiveChangeOp = "create" | "update" | "delete" | "archive";

export interface LiveChange {
  resource: string;
  id: string;
  op: LiveChangeOp;
  at: string;
}

export interface LiveChangeListener {
  change(c: LiveChange): void;
  /** The feed came back after a drop (or a server-side rotation): refetch what is on screen. */
  reconnected(): void;
}

export interface ChangeFeed {
  subscribe(listener: LiveChangeListener): () => void;
  /** Drop the connection and every listener (sign-out). */
  close(): void;
}

const OPS: ReadonlySet<string> = new Set(["create", "update", "delete", "archive"]);

/** A `change` frame, or null for `hello` / `ping` / anything malformed. */
export function parseLiveFrame(data: unknown): LiveChange | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  if (f.t !== "change") return null;
  if (typeof f.resource !== "string" || !f.resource) return null;
  if (typeof f.id !== "string" || typeof f.op !== "string" || !OPS.has(f.op)) return null;
  return {
    resource: f.resource,
    id: f.id,
    op: f.op as LiveChangeOp,
    at: typeof f.at === "string" ? f.at : "",
  };
}

export function createChangeFeed(open: SocketOpener, path = "/live/changes"): ChangeFeed {
  const listeners = new Set<LiveChangeListener>();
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
        const c = parseLiveFrame(data);
        if (c) for (const l of listeners) l.change(c);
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
