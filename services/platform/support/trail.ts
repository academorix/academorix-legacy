import { newPublicId, withGlobal } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { OperatorTenantLogRow } from "./entities";
import { getOrm } from "./orm";

/** What an action changed, for the "Change history" view (key filter, before / after). */
export interface TrailChange {
  /** A flag key, a setting key, `release.<platform>`, `platform.status`, `roster` … */
  key: string;
  /** JSON values; the owning service masks a sensitive key before it gets here. */
  before?: unknown;
  after?: unknown;
}

/**
 * One operator-trail row (`operator_tenant_log`); `tenantId` null = a platform-wide action
 * (ACA-505). The academy page's trail and the Change history screen read these rows. Its own
 * module so `operator.ts` and `operator-console.ts` both write it without importing each other.
 */
export async function logOperatorAction(
  a: Pick<AuthData, "userID" | "displayName">,
  tenantId: string | null,
  action: string,
  body: string,
  change?: TrailChange,
): Promise<void> {
  await withGlobal(await getOrm(), async (em) => {
    em.create(OperatorTenantLogRow, {
      id: newPublicId("event") as never,
      tenantId: tenantId as never,
      operatorUserId: a.userID as never,
      operatorName: a.displayName,
      kind: "action",
      action,
      body,
      subjectKey: change?.key ?? null,
      before: change && change.before !== undefined ? (change.before as never) : null,
      after: change && change.after !== undefined ? (change.after as never) : null,
      createdAt: new Date(),
    });
    await em.flush();
  });
}
