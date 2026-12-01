import { randomUUID } from "node:crypto";

import { parseDocClientMessage, type CursorWire } from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { framesWhile, lifetime } from "../../lib/realtime/lifetime";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./fanout";
import type { SiteOutFrame } from "./hub";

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
 * `not_found` and the stream closes. The socket closes after `MAX_LIFETIME_MS` (30 min, as
 * live / messaging) so the caller is re-read from AuthData on reconnect (ACA-2769).
 */
export const websiteSync = api.streamInOut<SiteInFrame, SiteOutFrame>(
  { expose: true, auth: true, path: "/website/sync" },
  async (stream) => {
    const a = tenantCaller();
    const life = lifetime(() => safeSend(() => stream.close()));
    const conn = {
      key: randomUUID(),
      tenantId: a.tenantID,
      userId: a.userID,
      name: a.displayName,
      send: (m: SiteOutFrame) => {
        safeSend(() => stream.send(m));
      },
      close: () => {
        safeSend(() => stream.close());
      },
    };
    try {
      if (!(await hub.open(conn))) {
        safeSend(() => stream.close());
        return;
      }
      try {
        for await (const frame of framesWhile(stream, life)) {
          const m = parseDocClientMessage(frame);
          if (m) await hub.handle(conn, m);
        }
      } catch {
        // dropped connection
      } finally {
        await hub.close(conn);
      }
    } finally {
      life.end();
    }
  },
);
