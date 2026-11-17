// Academorix file contract:
// Purpose: stream, part of this unit.
// Boundary: what stream declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { randomUUID } from "node:crypto";

import { parsePresenceClientMessage } from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./src/modules/presence/listeners/fanout.listener";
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
 * mobile); the tenant is AuthData's — a frame never names one.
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
    try {
      for await (const frame of stream) {
        const m = parsePresenceClientMessage(frame);
        if (m) await hub.handle(id, m);
      }
    } catch {
      // dropped connection
    } finally {
      await hub.close(id);
    }
  },
);
