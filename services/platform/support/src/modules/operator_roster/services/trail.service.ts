// Academorix file contract:
// Purpose: Writes rows to the append-only operator trail (operator_tenant_log), loudly or best effort.
// Boundary: what trail.service declares and nothing the rest of the operator_roster module owns.
// Runtime: node
// Governing contract: apps/academorix/docs/src/internal/standards/member-standard-2026-11.md
import { newPublicId, withGlobal } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import { error as logError } from "encore.dev/log";

import type { AuthData } from "#lib/auth-data";
import { callerName } from "../../support/actions/caller-name";
import { OperatorTenantLogRow } from "../../../database/entities/entities";
import type { ActionOrigin } from "../../support/actions/action-origin";
import { getOrm } from "../../../database/orm";

/** What an action changed, for the "Change history" view (key filter, before / after). */
export interface TrailChange {
  /** A flag key, a setting key, `release.<platform>`, `platform.status`, `roster` … */
  key: string;
  /** JSON values; the owning service masks a sensitive key before it gets here. */
  before?: unknown;
  after?: unknown;
}

/**
 * Who acted: the operator's AuthData (their name is fetched per request from identity, ACA-2952:
 * AuthData carries ids only), or a user id with the name the caller already read from a row.
 */
export type TrailActor = Pick<AuthData, "userID"> & { displayName?: string };

/**
 * One operator-trail row (`operator_tenant_log`); `tenantId` null = a platform-wide action
 * (ACA-505). The academy page's trail and the Change history screen read these rows. Its own
 * module so `operator.ts` and `operator-console.ts` both write it without importing each other.
 */
export async function logOperatorAction(
  a: TrailActor,
  tenantId: string | null,
  action: string,
  body: string,
  change?: TrailChange,
  /** ACA-2446: "assistant" when the operator confirmed an Ops assistant card (a mark only). */
  origin: ActionOrigin | null = null,
): Promise<void> {
  const operatorName = a.displayName ?? (await callerName(a));
  await withGlobal(await getOrm(), async (em) => {
    em.create(OperatorTenantLogRow, {
      id: newPublicId("event") as never,
      tenantId: tenantId as never,
      operatorUserId: a.userID as never,
      operatorName,
      kind: "action",
      action,
      body,
      subjectKey: change?.key ?? null,
      before: change && change.before !== undefined ? (change.before as never) : null,
      after: change && change.after !== undefined ? (change.after as never) : null,
      origin,
      createdAt: new Date(),
    });
    await em.flush();
  });
}

/**
 * The same row, for an action whose change is already committed (and recorded elsewhere): a
 * trail failure is logged, never thrown, so the caller doesn't answer 500 for a change that
 * happened.
 */
export async function logOperatorActionQuietly(
  ...args: Parameters<typeof logOperatorAction>
): Promise<void> {
  await logOperatorAction(...args).catch((e: unknown) =>
    logError("support: operator action not in the operator trail", {
      action: args[2],
      operator: args[0].userID,
      error: e instanceof Error ? e.name : "unknown",
    }),
  );
}

/**
 * ACA-2135: a founding offer grant refused because the places are used up goes into the operator
 * trail (`founding_offer.refused`) with the rule and the operator's reason. Any other error is left
 * to its caller. Never throws: the refusal itself is what the operator sees.
 */
export async function trailPlacesRefusal(
  a: TrailActor,
  tenantId: string | null,
  e: unknown,
  reason: string,
): Promise<void> {
  const details = (e as { details?: unknown })?.details;
  if (errorCodeOf(details) !== "tenancy_founding_offer_places_full") return;
  const rule = e instanceof Error ? e.message : "founding offer places used up";
  await logOperatorActionQuietly(
    a,
    tenantId,
    "founding_offer.refused",
    `Refused: ${rule} Reason given: ${reason}`,
  );
}
