import { randomUUID } from "node:crypto";

import {
  parseDocClientMessage,
  type AiAwareWire,
  type CursorWire,
  type ViewWire,
} from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./fanout";
import type { DocOutFrame } from "./hub";
import { gate } from "./gate";
import { callerName } from "./caller-name";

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
 */
export const studioSync = api.streamInOut<SyncHandshake, DocInFrame, DocOutFrame>(
  { expose: true, sensitive: true, auth: true, path: "/studio/sync/:boardId" },
  async (handshake, stream) => {
    const a = tenantCaller();
    await gate.requireModule("studio", a.tenantID);
    const conn = {
      key: randomUUID(),
      tenantId: a.tenantID,
      userId: a.userID,
      name: await callerName(a),
      send: (m: DocOutFrame) => {
        safeSend(() => stream.send(m));
      },
    };
    if (!(await hub.open(conn, handshake.boardId))) {
      safeSend(() => stream.close());
      return;
    }
    try {
      for await (const frame of stream) {
        const m = parseDocClientMessage(frame);
        if (m) await hub.handle(conn, handshake.boardId, m);
      }
    } catch {
      // dropped connection
    } finally {
      await hub.close(conn, handshake.boardId);
    }
  },
);
