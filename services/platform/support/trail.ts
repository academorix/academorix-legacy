import { newPublicId, withGlobal } from "@academorix/db";

import type { AuthData } from "../../lib/auth-data";
import { OperatorTenantLogRow } from "./entities";
import { getOrm } from "./orm";

/**
 * One operator-trail row (`operator_tenant_log`); `tenantId` null = a platform-wide action
 * (ACA-505). The academy page's trail and the Operator trail screen read these rows. Its own
 * module so `operator.ts` and `operator-console.ts` both write it without importing each other.
 */
export async function logOperatorAction(
  a: AuthData,
  tenantId: string | null,
  action: string,
  body: string,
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
      createdAt: new Date(),
    });
    await em.flush();
  });
}
