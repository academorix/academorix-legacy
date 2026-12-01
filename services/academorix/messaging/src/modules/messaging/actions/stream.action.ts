import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";

import { hub } from "../listeners/fanout.listener";
import { gatedCaller } from "../functions/gate.function";
import type { MessagingFrame } from "../functions/hub.function";

/** Keep-alive; a failed send is also how a dropped client is noticed (no inbound half). */
const PING_MS = 25_000;
/**
 * A connection ends after this long so grants are re-read from AuthData on reconnect: a
 * revoked membership stops the notices within this window. The client reconnects and refetches.
 */
const MAX_LIFETIME_MS = 30 * 60_000;

/**
 * The messaging stream: `hello`, then a `message`, `read`, `update` or `delivered` frame (ids
 * only) for each committed write in the caller's tenant where the caller is a thread member, and `ping`
 * every 25 s. Auth is the session (cookie on the console's same-site WebSocket, bearer on
 * mobile); the tenant and user are AuthData's — the client sends nothing.
 */
export const stream = api.streamOut<MessagingFrame>(
  { expose: true, sensitive: true, auth: true, path: "/messaging/stream" },
  async (stream) => {
    const a = await gatedCaller();
    const id = randomUUID();
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (finish = resolve));
    let open = true;
    const stop = () => {
      if (!open) return;
      open = false;
      finish();
    };
    const send = (frame: MessagingFrame) => {
      if (!open) return;
      try {
        const r = stream.send(frame) as Promise<unknown> | undefined;
        if (r && typeof r.catch === "function") r.catch(stop);
      } catch {
        stop();
      }
    };
    // Ping as a minimal frame (the client ignores unknown frame types)
    const ping = setInterval(() => send({ t: "ping", threadId: "", at: "" }), PING_MS);
    const lifetime = setTimeout(stop, MAX_LIFETIME_MS);
    try {
      await hub.open({
        id,
        viewer: { tenantID: a.tenantID, userID: a.userID },
        send,
      });
      send({ t: "hello", threadId: "", at: "" });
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
