import { withTenant } from "@academorix/db";
import { isLiveTicket, liveTicketUsable } from "@academorix/domain";
import { api, type Header } from "encore.dev/api";

import { guard } from "../../../../../../platform/service-kit/errors";
import { LiveViewRow, VenueCameraRow } from "../../../database/entities/entities";
import { camerasNow, decideNow, endView, liveViewOn } from "./live-view-shared";
import type { RecorderLiveCheckWire } from "./live-view-wire";
import { getOrm } from "../../../database/orm";
import { recorderOf } from "./recorder-device";
import { keyHash } from "./recorder-rules";
import { gate } from "../../facilities/functions/gate.function";

/*
 * The coach live view, the recorder's side (ACA-2833, ADR 0081). When a coach's player connects to the recorder on
 * the venue's network it shows a one-time ticket; before serving a byte the recorder asks here, over outbound HTTPS
 * with its own credential (`X-Recorder-Credential`). The server looks the ticket up by its SHA-256 under the
 * recorder's own academy, checks it names one of that recorder's cameras, is unused and inside its minute and the
 * view's grant, uses it up, and decides the camera again (switches, session, recording switch, consent gate). Every
 * refusal is the same answer. The recorder learns a camera id and an end time: never who is watching.
 */

const NO: RecorderLiveCheckWire = {
  allowed: false,
  cameraId: null,
  viewId: null,
  validUntil: null,
};

export interface RecorderLiveCheckRequest {
  credential?: Header<"X-Recorder-Credential">;
  ticket: string;
}

export const recorderLiveCheck = api(
  {
    expose: true,
    auth: false,
    method: "POST",
    path: "/facilities/recorder/live-check",
    sensitive: true,
  },
  async (req: RecorderLiveCheckRequest): Promise<RecorderLiveCheckWire> =>
    guard(async () => {
      const { tenantId, rec, auth } = await recorderOf(req.credential);
      await gate.requireModuleForAcademy("facilities", tenantId);
      if (!isLiveTicket(req.ticket)) return NO;
      const now = Date.now();
      const orm = await getOrm();
      const found = await withTenant(orm, { tenantID: tenantId }, async (em) => {
        const view = await em.findOne(LiveViewRow, {
          ticketHash: keyHash(req.ticket),
          recorderId: rec.id,
        });
        if (!view) return null;
        const camera = await em.findOne(VenueCameraRow, {
          id: view.cameraId,
          recorderId: rec.id,
          removedAt: null,
        });
        return camera ? { view, camera } : null;
      });
      if (!found) return NO;
      const { view, camera } = found;
      const usable = liveTicketUsable(
        {
          expiresAt: view.ticketExpiresAt ? view.ticketExpiresAt.toISOString() : "",
          usedAt: view.ticketUsedAt ? view.ticketUsedAt.toISOString() : null,
          viewValidUntil: view.validUntil.toISOString(),
          viewEnded: view.endedAt !== null && view.endedAt !== undefined,
        },
        now,
      );
      if (!usable || !view.wayVenue) return NO;
      // Use the ticket up first (one connection), whatever the decision below says.
      const used = await withTenant(orm, { tenantID: tenantId }, (em) =>
        em.nativeUpdate(
          LiveViewRow,
          { id: view.id, ticketUsedAt: null, endedAt: null },
          { ticketUsedAt: new Date(now), updatedAt: new Date(now) },
        ),
      );
      if (!used) return NO;
      const on = await liveViewOn(auth);
      const [c] = await camerasNow(auth, [camera], now);
      const d = c ? await decideNow(auth, c, on, now) : null;
      if (!d || !d.open || d.sessionId !== view.eventId) {
        await endView(
          view,
          d && !d.open ? d.hold : "no_session",
          { kind: "server" },
          new Date(now),
        );
        return NO;
      }
      return {
        allowed: true,
        cameraId: camera.id,
        viewId: view.id,
        validUntil: view.validUntil.toISOString(),
      };
    }),
);
