import { EmptyState } from "@/components/platform/empty-state";
import { useCan } from "@academorix/tenancy";

import { useT } from "@/components/i18n/i18n";

import { StaffTransferInboxPanel } from "./staff-transfer-inbox";

/*
 * People → Staff transfers (`/people/staff-transfers`, row 2.13, ACA-448): the approvals inbox
 * as its own page. The route gate opens it for `structure.edit` (the transfer permission, the
 * `staff-transfers` console area); the page asks the tenancy snapshot again at the active scope
 * and shows why when the person can't decide moves there. The inbox itself lists only what the
 * server says the caller may act on.
 */
export function StaffTransfersView() {
  const t = useT();
  const canMove = useCan("structure.edit");
  if (!canMove)
    return (
      <EmptyState
        title={t("console.staff.inbox.noAccess")}
        why={t("console.staff.inbox.noAccessWhy")}
      />
    );
  return <StaffTransferInboxPanel />;
}
