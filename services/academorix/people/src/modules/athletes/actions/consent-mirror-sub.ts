import { withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import {
  consentChanged,
  type ConsentChangedV1,
} from "../../../../../../care/safety/src/infra/topics";
import { basisOf, isMirroredKind, mirrorDecision } from "./consent-mirror";
import { publishAthleteUpdated } from "../services/core.service";
import { getOrm } from "../../../database/orm";

/*
 * ACA-2584: the Consent Centre's answers reach people's mirror (`consent-mirror.ts`) through
 * safety's `consent-changed`: a guardian's decision, a paper form staff put on file, a
 * withdrawal, a migrated legacy decision. Redelivery-safe (the announcement with the greater
 * decisions-through and read time wins, never the newer decision time; an identical one writes
 * nothing). What is kept is the answer IN FORCE (`inForce`, with `inForceUntil`), never
 * the raw yes: a lapsed unversioned or legacy photo yes is a no for development (ACA-1883). An
 * event from before these fields carries only `granted`, read as in force with no end.
 */

/** safety's `consent-changed` → the mirror, then the athlete snapshot. Exported for tests. */
export async function onConsentChanged(msg: ConsentChangedV1): Promise<void> {
  if (msg.version !== 1 || !isMirroredKind(msg.kind)) return;
  const kind = msg.kind;
  const changed = await withTenant(await getOrm(), { tenantID: msg.tenantId }, (em) =>
    mirrorDecision(em, msg.tenantId, msg.athleteId, kind, {
      granted: msg.inForce ?? msg.granted,
      inForceUntil: msg.inForceUntil ?? null,
      basis: basisOf(msg.basis ?? "person"),
      decidedAt: msg.occurredAt,
      // D1: ordered by the decisions safety had and when it read them (older events: their time).
      decisionsThrough: msg.decisionsThrough ?? msg.occurredAt,
      resolvedAt: msg.resolvedAt ?? msg.occurredAt,
      byUser: null,
      unattributed: msg.unattributed === true,
      pendingPaper: msg.pendingPaper === true,
    }),
  );
  // A photo answer is part of the snapshot (development's player card, avatars, shares). Only
  // when this delivery changed the mirror: a write people made itself (the guardian through
  // `setConsents`) was published by that request; the owed marker covers a lost publish.
  if (changed) await publishAthleteUpdated(msg.tenantId, msg.athleteId);
}

export const _consentMirror = new Subscription(consentChanged, "people-consent-mirror", {
  handler: onConsentChanged,
});
