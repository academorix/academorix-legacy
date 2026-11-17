// Academorix file contract:
// Purpose: stream, part of this unit.
// Boundary: what stream declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { randomUUID } from "node:crypto";

import { parseDocClientMessage, type CursorWire } from "@academorix/collaboration";
import { api } from "encore.dev/api";

import { tenantCaller } from "../../lib/authz";
import { safeSend } from "../../lib/realtime/relay";
import { hub } from "./src/modules/site_sync/listeners/site-fanout.listener";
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
 * `not_found` and the stream closes.
 */
export const websiteSync = api.streamInOut<SiteInFrame, SiteOutFrame>(
  { expose: true, auth: true, path: "/website/sync" },
  async (stream) => {
    const a = tenantCaller();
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
    if (!(await hub.open(conn))) {
      safeSend(() => stream.close());
      return;
    }
    try {
      for await (const frame of stream) {
        const m = parseDocClientMessage(frame);
        if (m) await hub.handle(conn, m);
      }
    } catch {
      // dropped connection
    } finally {
      await hub.close(conn);
    }
  },
);
