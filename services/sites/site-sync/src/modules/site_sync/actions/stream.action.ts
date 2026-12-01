import { randomUUID } from "node:crypto";

import { parseDocClientMessage, type CursorWire } from "@academorix/collaboration";
import { api } from "encore.dev/api";
import { identity } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { safeSend } from "#lib/realtime/relay";
import {
  ConnectionGuard,
  guardOptionsFor,
  serveGuarded,
} from "../../../../../../platform/service-kit/realtime/sync-socket";
import { hub } from "../listeners/fanout.listener";
import type { SiteOutFrame } from "../services/hub.service";
import { callerName } from "../functions/caller-name";

/** Inbound frame (flat; narrowed by `parseDocClientMessage`). */
interface SiteInFrame {
  t: string;
  sv?: string;
  update?: string;
  cursor?: CursorWire | null;
  selection?: string[];
}

/**
 * The website's shared live draft (plan sites-builder-2026-11-12 §18): Yjs sync and the selected
 * section for the caller's own academy. No parameter: the tenant is AuthData's, never a frame's.
 * Admission and the minute-by-minute re-admission are marketing's, called as the member; a member
 * who is not admitted (no `site.content.edit`, `sites.builder` or `sites.coedit` off) gets
 * `not_found` and the stream closes.
 *
 * ACA-2769: the connection ends after 30 minutes (the client reconnects, the authHandler reads the
 * credential again), and identity is asked before admission, before each frame (every write
 * batch) and while quiet on each expiry, at most every 60 s, whether the credential still stands
 * (lib/realtime/sync-socket.ts). Revoked: the frame is not applied, `error` `signed_out`, closed.
 */
export const websiteSync = api.streamInOut<SiteInFrame, SiteOutFrame>(
  { expose: true, sensitive: true, auth: true, path: "/website/sync" },
  async (stream) => {
    const a = tenantCaller();
    const openedAt = Date.now();
    // Asked as the member (the stream's AuthData rides along); the open time only narrows it.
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
      send: (m: SiteOutFrame) => {
        safeSend(() => stream.send(m));
      },
      close: () => {
        safeSend(() => stream.close());
      },
    };
    // A credential that ended between the handshake and now is never admitted.
    const refused = await guard.verify();
    if (refused) {
      conn.send({ t: "error", code: refused });
      conn.close();
      return;
    }
    if (!(await hub.open(conn))) {
      safeSend(() => stream.close());
      return;
    }
    try {
      await serveGuarded(
        {
          frames: stream,
          refuse: (code) => conn.send({ t: "error", code }),
          close: conn.close,
        },
        guard,
        async (frame) => {
          const m = parseDocClientMessage(frame);
          if (m) await hub.handle(conn, m);
        },
      );
    } catch {
      // dropped connection
    } finally {
      await hub.close(conn);
    }
  },
);
