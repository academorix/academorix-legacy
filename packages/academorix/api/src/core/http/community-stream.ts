import { Reconnector, type SocketOpener } from "@academorix/collaboration";

/*
 * The community stream `/community/stream` (`api.streamOut`, services/academorix/comms/community/src/modules/realtime/actions/stream.action.ts):
 * `hello` on connect, then a `post`, `comment`, `reaction` or `live` frame (the kind, the post or
 * live session it concerns, the time — ids only, never a body, a name or an emoji) for each
 * committed change to an item the caller may see, and `ping` as a keep-alive. The tenant and user
 * are the session's; the client sends nothing, and a frame only says "refetch": the reads
 * themselves are the checked ones.
 *
 * One connection shared by every subscriber: opened on the first, closed after the last,
 * reconnecting with the shared backoff. `live(true)` on every connect and to a subscriber that
 * joins an open socket (frames sent while it wasn't listening were missed — refetch),
 * `live(false)` when it drops (fall back to polling).
 */

export interface CommunityEvent {
  /** `post`: a post or story was published, edited, held or removed. */
  kind: "post" | "comment" | "reaction" | "live";
  /** The post or live session the change concerns (a comment names the item it sits on). */
  targetType: "post" | "live";
  targetId: string;
}

export interface CommunityListener {
  event(e: CommunityEvent): void;
  live(open: boolean): void;
}

export interface CommunityFeed {
  subscribe(listener: CommunityListener): () => void;
  /** The socket is open right now. */
  isLive(): boolean;
  /** Drop the connection and every listener (sign-out). */
  close(): void;
}

/** A notice frame, or null for `hello` / `ping` / anything malformed. */
export function parseCommunityFrame(data: unknown): CommunityEvent | null {
  if (typeof data !== "object" || data === null) return null;
  const f = data as Record<string, unknown>;
  if (f.t !== "post" && f.t !== "comment" && f.t !== "reaction" && f.t !== "live") return null;
  if (f.targetType !== "post" && f.targetType !== "live") return null;
  if (typeof f.targetId !== "string" || !f.targetId) return null;
  return { kind: f.t, targetType: f.targetType, targetId: f.targetId };
}

export function createCommunityFeed(open: SocketOpener, path = "/community/stream"): CommunityFeed {
  const listeners = new Set<CommunityListener>();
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
            const e = parseCommunityFrame(data);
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
