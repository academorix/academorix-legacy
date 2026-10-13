import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { hub } from "./fanout";
import { staffPaths, type LiveFrame } from "./filter";

/** Keep-alive; a failed send is also how a dropped client is noticed (no inbound half). */
const PING_MS = 25_000;
/**
 * A connection ends after this long so grants are re-read from AuthData on reconnect: a
 * revoked grant stops the notices within this window. The client reconnects and refetches.
 */
const MAX_LIFETIME_MS = 30 * 60_000;

/**
 * The one change stream: `hello`, then a `change` frame (resource, id, op, at) for each
 * committed write in the caller's tenant inside the caller's granted paths, and `ping` every
 * 25 s. Auth is the session (cookie on the console's same-site WebSocket, bearer on mobile);
 * the tenant and grants are AuthData's — the client sends nothing.
 */
export const changes = api.streamOut<LiveFrame>(
  { expose: true, auth: true, path: "/live/changes" },
  async (stream) => {
    const a = tenantCaller();
    const id = randomUUID();
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (finish = resolve));
    let open = true;
    const stop = () => {
      if (!open) return;
      open = false;
      finish();
    };
    const send = (frame: LiveFrame) => {
      if (!open) return;
      try {
        const r = stream.send(frame) as Promise<unknown> | undefined;
        if (r && typeof r.catch === "function") r.catch(stop);
      } catch {
        stop();
      }
    };
    const ping = setInterval(() => send({ t: "ping" }), PING_MS);
    const lifetime = setTimeout(stop, MAX_LIFETIME_MS);
    try {
      await hub.open({
        id,
        // Staff grants only, and only paths AuthData also lists as granted (active grants).
        viewer: {
          tenantID: a.tenantID,
          grantedPaths: staffPaths(a.grants).filter((p) => a.grantedPaths.includes(p)),
        },
        send,
      });
      send({ t: "hello" });
      await done;
    } finally {
      clearInterval(ping);
      clearTimeout(lifetime);
      hub.close(id);
      try {
        await stream.close();
      } catch {
        // already closed by the client
      }
    }
  },
);
