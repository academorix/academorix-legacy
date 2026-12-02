import {
  useOperatorGrants,
  useOperatorLeads,
  useOperatorPayments,
  useOperatorSubscriptions,
  useOperatorTenants,
  useRequirementQueue,
  useVerificationReviewQueue,
} from "@academorix/api/react";
import { Sidebar } from "@heroui-pro/react/sidebar";

import { useI18n } from "@/components/i18n/i18n";
import type { NavBadge } from "@/functions/nav.function";
import {
  railCountText,
  railCounts,
  type RailCountKind,
  type RailCounts,
} from "@/functions/rail-counts";
import { requirementBoard } from "@/functions/requirements.function";

/*
 * The rail counts (board OpsRail: Leads 4, Support 2, Requirement reviews 6). The same reads the
 * three pages make, with the same parameters, so the rail and the page share one cached answer and
 * always agree: the leads list, the support grants (refreshed every 30 s) and the requirement
 * board's five reads (`lib/requirements.ts`). A read this operator may not make (the identity
 * queue without `verification_review`) or one that failed counts as missing, exactly as on the
 * page; until a read is in there is no count (`lib/rail-counts.ts`).
 */

/** The three counts, each null until known. */
export function useRailCounts(): RailCounts {
  const leads = useOperatorLeads();
  const grants = useOperatorGrants();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const queue = useVerificationReviewQueue({ limit: 100 });
  const docs = useRequirementQueue({ limit: 100 });
  const payments = useOperatorPayments();

  // The page's own rule: the board waits for every read (a forbidden or failed one settles as
  // missing: null), and needs the academies and subscriptions to name its rows.
  const cases = queue.isPending ? undefined : queue.isError ? null : queue.data.items;
  const documents = docs.isPending ? undefined : docs.isError ? null : docs.data.items;
  const due = payments.isPending ? undefined : payments.isError ? null : payments.data.payments;
  const requirements =
    cases !== undefined && documents !== undefined && due !== undefined && tenants.data && subs.data
      ? requirementBoard({
          tenants: tenants.data,
          subscriptions: subs.data.subscriptions,
          cases,
          documents,
          payments: due,
          now: Math.max(
            tenants.dataUpdatedAt,
            subs.dataUpdatedAt,
            queue.dataUpdatedAt,
            docs.dataUpdatedAt,
            payments.dataUpdatedAt,
          ),
        }).counts.queue
      : null;

  return railCounts({
    leads: leads.data ?? null,
    grants: grants.data ?? null,
    grantsReadAt: grants.dataUpdatedAt,
    requirements,
  });
}

const COUNT_LABEL = {
  leads: "ops.shell.count.leads",
  support: "ops.shell.count.support",
  requirements: "ops.shell.count.requirements",
} as const satisfies Record<RailCountKind, string>;

/**
 * The count beside a rail item: the theme's "for you" pill (roles.css `[data-count]`) on the
 * library's menu chip, named in words for assistive tech. Nothing for Website approvals (its
 * group draws its own) or while the count is unknown or zero.
 */
export function RailCount({ badge, counts }: { badge?: NavBadge; counts: RailCounts }) {
  const { t, format } = useI18n();
  if (!badge || badge === "approvals") return null;
  const n = counts[badge];
  const text = railCountText(n, (x) => format.number(x));
  if (text === null || n === null) return null;
  return (
    <Sidebar.MenuChip
      aria-label={t(COUNT_LABEL[badge], { count: format.number(n) })}
      data-count="for-you"
    >
      <span className="tabular-nums">{text}</span>
    </Sidebar.MenuChip>
  );
}

/** The words a collapsed rail reads after an item's name (its count, or nothing). */
export function useRailCountWords(counts: RailCounts) {
  const { t, format } = useI18n();
  return (badge?: NavBadge): string | null => {
    if (!badge || badge === "approvals") return null;
    const n = counts[badge];
    if (railCountText(n, (x) => format.number(x)) === null || n === null) return null;
    return t(COUNT_LABEL[badge], { count: format.number(n) });
  };
}
