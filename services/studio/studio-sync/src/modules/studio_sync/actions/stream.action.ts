import { randomUUID } from "node:crypto";

import {
  parseDocClientMessage,
  type AiAwareWire,
  type CursorWire,
  type ViewWire,
} from "@academorix/collaboration";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { framesWhile, lifetime } from "#lib/realtime/lifetime";
import { safeSend } from "#lib/realtime/relay";
import {
  ConnectionGuard,
  guardOptionsFor,
  serveGuarded,
} from "../../../../../../platform/service-kit/realtime/sync-socket";
import { hub } from "../listeners/fanout.listener";
import type { DocOutFrame } from "../services/hub.service";
import { gate } from "../functions/gate.function";
import { callerName } from "../functions/caller-name";

interface SyncHandshake {
  boardId: string;
}

/** Inbound frame (flat; narrowed by `parseDocClientMessage`). */
interface DocInFrame {
  t: string;
  sv?: string;
  update?: string;
  cursor?: CursorWire | null;
  selection?: string[];
  /** aware: the Member's AI part (ADR 0039). */
  ai?: AiAwareWire | null;
  /** aware: the step and viewport the Member has in view (Follow). */
  view?: ViewWire | null;
}

/**
 * One Live Board connection: Yjs sync + awareness for `boardId`. Admission and the edit right
 * come from studio as the signed-in Member; another tenant's board is `not_found` (5.3).
 *
 * ACA-2769: the connection ends after 30 minutes (the client reconnects, the authHandler reads the
 * credential again), and identity is asked before admission, before each frame (every write
 * batch) and while quiet on each expiry, at most every 60 s, whether the credential still stands
 * (lib/realtime/sync-socket.ts). Revoked: the frame is not applied, `error` `signed_out`, closed.
 * The 30 minutes count from the open, not from the admission (main hotfix #1134): an admission
 * still pending at the cap closes the socket, and a late admission then hands out no frame.
 */
export const studioSync = api.streamInOut<SyncHandshake, DocInFrame, DocOutFrame>(
  { expose: true, sensitive: true, auth: true, path: "/studio/sync/:boardId" },
  async (handshake, stream) => {
    const a = tenantCaller();
    const close = () => {
      safeSend(() => stream.close());
    };
    // Started at the open, before admission (main #1134); ended in the outer finally, so a refused
    // or failed admission leaves no timer.
    const life = lifetime(close);
    try {
      await gate.requireModule("studio", a.tenantID);
      const openedAt = Date.now();
      // Asked as the Member (the stream's AuthData rides along); the open time only narrows it.
      // Under support access no outage grace: an operator's socket fails closed (ACA-2769 g2).
      const guard = new ConnectionGuard(
        async () => {
          const r = await identity.connectionLive({ openedAt });
          return r.verdict;
        },
        Date.now,
        guardOptionsFor(a),
      );
      const conn = {
        key: randomUUID(),
        tenantId: a.tenantID,
        userId: a.userID,
        name: await callerName(a),
        send: (m: DocOutFrame) => {
          safeSend(() => stream.send(m));
        },
      };
      // A credential that ended between the handshake and now is never admitted.
      const refused = await guard.verify();
      if (refused) {
        conn.send({ t: "error", code: refused });
        close();
        return;
      }
      if (!(await hub.open(conn, handshake.boardId))) {
        close();
        return;
      }
      try {
        await serveGuarded(
          // framesWhile: no frame after the cap counted from the open (the guard's own timer
          // starts at admission, later).
          {
            frames: framesWhile(stream, life),
            refuse: (code) => conn.send({ t: "error", code }),
            close,
          },
          guard,
          async (frame) => {
            const m = parseDocClientMessage(frame);
            if (m) await hub.handle(conn, handshake.boardId, m);
          },
        );
      } catch {
        // dropped connection
      } finally {
        await hub.close(conn, handshake.boardId);
      }
    } finally {
      life.end();
    }
  },
);
