import { warn } from "encore.dev/log";
import { iam } from "~encore/clients";

import { authAs } from "../../../../../../lib/synthetic-auth";
import { accountNotice, type AccountNoticeV1 } from "../../../infra/topics";

/*
 * Tell an academy's owners or billing managers about an account event (notification gaps audit,
 * 2026-11-11): trial ended, first failed subscription payment, and an Academorix operator's trial
 * extension / plan change / credit / go-live. Recipients are resolved here, inside the tenant,
 * from iam's permission holders: never from a request. Best effort: a lookup or publish failure
 * is logged (class only) and never fails the action that caused it, which has already committed.
 *
 *   billing   holders of `settings.billing.manage`
 *   owners    holders of `settings.ownership.transfer` (the owners)
 *   admins    holders of `settings.tenant.edit` (owners and admins: who can act on a requirement)
 */
const PERMISSION = {
  billing: "settings.billing.manage",
  owners: "settings.ownership.transfer",
  admins: "settings.tenant.edit",
} as const;

export type AccountNoticeInput = Omit<
  AccountNoticeV1,
  "version" | "tenantId" | "recipientUserIds" | "occurredAt"
>;

export async function publishAccountNotice(
  tenantId: string,
  notice: AccountNoticeInput,
): Promise<void> {
  try {
    const { holders } = await iam.permissionHolders(
      { permission: PERMISSION[notice.audience] },
      { authData: authAs({ tenantID: tenantId, name: "Account notices" }) },
    );
    const recipientUserIds = [...new Set(holders.map((h) => h.userId))];
    if (recipientUserIds.length === 0) return;
    await accountNotice.publish({
      version: 1,
      tenantId,
      recipientUserIds,
      occurredAt: new Date().toISOString(),
      ...notice,
    });
  } catch (e) {
    warn("tenancy: account notice not published", {
      error: e instanceof Error ? e.constructor.name : "error",
    });
  }
}
