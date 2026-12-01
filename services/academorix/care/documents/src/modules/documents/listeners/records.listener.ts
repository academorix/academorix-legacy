// Academorix file contract:
// Purpose: records listener, part of the documents module.
// Boundary: what records.listener declares and nothing the rest of the documents module owns.
// Runtime: node
// Governing contract: apps/academorix/help/src/internal/standards/member-standard-2026-11.md
import { withTenant } from "@academorix/db";
import { UniqueConstraintViolationException } from "@mikro-orm/postgresql";
import { Subscription } from "encore.dev/pubsub";

import { announce, recordChange } from "#lib/realtime/changes";
import {
  documentChanged,
  type DocumentChangedV1,
} from "../../../../../../academy/people/src/infra/topics";
import { recordChanged } from "../../../../../../../platform/live/src/infra/topics";
import { DocRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { rememberTenant } from "../services/views.service";

/*
 * people's records (read model): the handler of the `documents-records` subscription, written by
 * hand at the end of this file: a subscription in a generated file is not registered in an
 * `encore test` process (it imports only the files a test calls), so its messages were never
 * delivered.
 */

/** The optional record details on the event (absent on older messages: keep what we have). */
function detailsOf(msg: DocumentChangedV1) {
  const x = msg.details;
  if (!x) return {};
  return {
    issuedOn: x.issuedOn,
    uploadedBy: x.uploadedBy as never,
    verifiedBy: (x.verifiedBy ?? null) as never,
    verifiedByName: x.verifiedByName,
    verifiedAt: x.verifiedAt ? new Date(x.verifiedAt) : null,
    numberMasked: x.numberMasked,
    replacedById: (x.replacedById ?? null) as never,
  };
}

/** Handler of `documents-records` (exported for tests: `encore test` doesn't deliver Pub/Sub). */
export async function onDocumentChanged(msg: DocumentChangedV1): Promise<void> {
  let created = false;
  const orm = await getOrm();
  const apply = () =>
    withTenant(orm, { tenantID: msg.tenantId }, async (em) => {
      created = false;
      await rememberTenant(em, msg.tenantId);
      let d = await em.findOne(DocRow, { id: msg.documentId as never });
      if (msg.state === "deleted") {
        if (d) em.remove(d);
        return;
      }
      if (!d) {
        d = em.create(DocRow, {
          id: msg.documentId as never,
          tenantId: msg.tenantId as never,
          scopePath: msg.scopePath,
          athleteId: msg.athleteId as never,
          athleteName: msg.athleteName,
          type: msg.type,
          label: msg.label,
          expiresOn: msg.expiresOn,
          state: msg.state,
          uploadedByName: msg.uploadedByName,
          uploadedAt: new Date(msg.uploadedAt),
          rejection: null,
          fileId: null,
          remindersSent: [],
          updatedAt: new Date(msg.occurredAt),
          ...detailsOf(msg),
        });
        created = true;
      } else {
        // A new expiry date restarts the reminder ladder.
        if (d.expiresOn !== msg.expiresOn) d.remindersSent = [];
        Object.assign(d, {
          scopePath: msg.scopePath,
          athleteName: msg.athleteName,
          type: msg.type,
          label: msg.label,
          expiresOn: msg.expiresOn,
          state: msg.state,
          updatedAt: new Date(msg.occurredAt),
          ...detailsOf(msg),
        });
        if (msg.state !== "rejected") d.rejection = null;
      }
    });
  // Two deliveries for a new document can race on the insert; the loser re-runs as an update.
  await apply().catch((e: unknown) => {
    if (e instanceof UniqueConstraintViolationException) return apply();
    throw e;
  });
  await announce(
    recordChanged.publish(
      recordChange(
        msg.tenantId,
        msg.scopePath,
        "document",
        msg.documentId,
        msg.state === "deleted" ? "delete" : created ? "create" : "update",
      ),
    ),
  );
}

export const _records = new Subscription(documentChanged, "documents-records", {
  handler: onDocumentChanged,
});
