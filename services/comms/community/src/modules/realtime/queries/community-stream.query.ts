// Academorix file contract:
// Purpose: Declares the GET /community/stream streaming endpoint that sends ids-only frames to each connection for items its viewer may see.
// Boundary: what community-stream.query declares and nothing the rest of the realtime module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { randomUUID } from "node:crypto";

import { api } from "encore.dev/api";

import { run } from "../../access/services/context.service";
import { hub } from "../listeners/community-fanout.listener";
import type { CommunityFrame } from "../../../../hub";
import { gatedCaller } from "../../access/services/gate.service";

/** Keep-alive; a failed send is also how a dropped client is noticed (no inbound half). */
const PING_MS = 25_000;
/**
 * A connection ends after this long so grants, family links and blocks are re-read on
 * reconnect: a revoked membership stops the notices within this window. The client reconnects
 * and refetches.
 */
const MAX_LIFETIME_MS = 30 * 60_000;

/**
 * The community stream: `hello`, then a `comment`, `reaction`, `live` or `post` frame (ids only:
 * the kind, the post or live session it concerns, the time) for each committed change in the
 * caller's tenant to an item the caller may see, and `ping` every 25 s. Who hears what is
 * decided per connection by `hub.ts` with the same visibility rule as the lists. Auth is the
 * session (cookie on the console's same-site WebSocket, bearer on mobile); the tenant and user
 * are AuthData's — the client sends nothing. A caller who may not use the community (module off,
 * no permission, no family link) is refused here as everywhere else.
 */
export const stream = api.streamOut<CommunityFrame>(
  { expose: true, auth: true, path: "/community/stream" },
  async (stream) => {
    const a = await gatedCaller();
    // The viewer's reach, read once through the same context every community request uses.
    const view = await run(a, async (_em, c) => c.viewer);
    const id = randomUUID();
    let finish: () => void = () => undefined;
    const done = new Promise<void>((resolve) => (finish = resolve));
    let open = true;
    const stop = () => {
      if (!open) return;
      open = false;
      finish();
    };
    const send = (frame: CommunityFrame) => {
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
        viewer: { tenantID: a.tenantID, userID: a.userID, view },
        send,
        // Switched off for the academy: the connection ends; a reconnect is refused (F6).
        end: stop,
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
