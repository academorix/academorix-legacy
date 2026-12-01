import { randomUUID } from "node:crypto";

import { parsePresenceClientMessage } from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { framesWhile, lifetime } from "../../lib/realtime/lifetime";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./fanout";
import type { PresenceOutFrame } from "./hub";

/** Inbound frame (flat; narrowed by `parsePresenceClientMessage`). */
interface PresenceInFrame {
  t: string;
  room?: string;
  state?: string;
}

/**
 * The one presence stream (3.1): join / leave Rooms, heartbeat, viewing / editing in; Presence
 * Events out; `agent` shows the Member's own AI in a joined board Room (ADR 0039). Auth is the session (cookie on the console's same-site WebSocket, bearer on
 * mobile); the tenant is AuthData's — a frame never names one. The socket closes after
 * `MAX_LIFETIME_MS` (30 min, as live / messaging) so the caller is re-read from AuthData on
 * reconnect: a removed member stops seeing who views a record within the window (ACA-2769).
 */
export const presence = api.streamInOut<PresenceInFrame, PresenceOutFrame>(
  { expose: true, auth: true, path: "/presence" },
  async (stream) => {
    const a = tenantCaller();
    const id = randomUUID();
    hub.open({
      id,
      tenantId: a.tenantID,
      userId: a.userID,
      name: a.displayName,
      send: (m) => {
        safeSend(() => stream.send(m));
      },
    });
    // Started after the synchronous open (a throw there leaves no timer), before any frame.
    const life = lifetime(() => safeSend(() => stream.close()));
    try {
      for await (const frame of framesWhile(stream, life)) {
        const m = parsePresenceClientMessage(frame);
        if (m) await hub.handle(id, m);
      }
    } catch {
      // dropped connection
    } finally {
      life.end();
      await hub.close(id);
    }
  },
);
