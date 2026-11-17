// Academorix file contract:
// Purpose: Declares the /messaging/stream WebSocket that sends hello, message, read, update and delivered frames (ids only) to a thread's members, with tenant and user from AuthData.
// Boundary: what messaging-stream.query declares and nothing the rest of the messaging module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";

import { tenantCaller } from "../../../../../../lib/authz";
import { hub } from "../services/thread-fanout.service";
import type { MessagingFrame } from "../../../../hub";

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
  { expose: true, auth: true, path: "/messaging/stream" },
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
