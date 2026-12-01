import { randomUUID } from "node:crypto";

import {
  parseDocClientMessage,
  type AiAwareWire,
  type CursorWire,
} from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { framesWhile, lifetime } from "../../lib/realtime/lifetime";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./fanout";
import type { DocOutFrame } from "./hub";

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
}

/**
 * One Live Board connection: Yjs sync + awareness for `boardId`. Admission and the edit right
 * come from studio as the signed-in Member; another tenant's board is `not_found` (5.3). The
 * socket closes after `MAX_LIFETIME_MS` (30 min, as live / messaging) so the caller is re-read
 * from AuthData on reconnect (ACA-2769).
 */
export const studioSync = api.streamInOut<SyncHandshake, DocInFrame, DocOutFrame>(
  { expose: true, auth: true, path: "/studio/sync/:boardId" },
  async (handshake, stream) => {
    const a = tenantCaller();
    const life = lifetime(() => safeSend(() => stream.close()));
    const conn = {
      key: randomUUID(),
      tenantId: a.tenantID,
      userId: a.userID,
      name: a.displayName,
      send: (m: DocOutFrame) => {
        safeSend(() => stream.send(m));
      },
    };
    try {
      if (!(await hub.open(conn, handshake.boardId))) {
        safeSend(() => stream.close());
        return;
      }
      try {
        for await (const frame of framesWhile(stream, life)) {
          const m = parseDocClientMessage(frame);
          if (m) await hub.handle(conn, handshake.boardId, m);
        }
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
