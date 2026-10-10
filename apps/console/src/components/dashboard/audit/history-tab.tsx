import type { AuditEventView } from "@academorix/api";
import { useRecordHistory } from "@academorix/api/react";
import type { AuditTargetType } from "@academorix/audit";
import { isApiError } from "@academorix/api";
import { useState } from "react";

import { useT } from "@/lib/i18n";

import { ErrorNote, RowsSkeleton } from "../ui";
import { AuditEventDrawer } from "./event-drawer";
import {
  actionLabel,
  ChainBadge,
  changeSummary,
  formatWhen,
  RedactedChip,
  roleLabel,
  targetLabel,
} from "./kit";

/*
 * <HistoryTab targetType id /> — the per-record "who changed what, and when" list, for
 * any drawer or profile. An athlete's history also carries their invoices, medical card,
 * documents and consents; an order's carries its refunds. Rows open the event drawer.
 * Readers without history access get a quiet note, not an error.
 */

export function HistoryTab({
  targetType,
  id,
  title: titleProp,
  limit,
}: {
  targetType: AuditTargetType;
  id: string;
  title?: string;
  /** Show only the newest n (drawer sections); the profile tab shows all. */
  limit?: number;
}) {
  const t = useT();
  const title = titleProp ?? t("console.finance.audit.history.title");
  const q = useRecordHistory(targetType, id);
  const [open, setOpen] = useState<AuditEventView | null>(null);

  if (q.isPending)
    return (
      <RowsSkeleton
        label={t("console.finance.audit.history.loading", { title: title.toLowerCase() })}
        rows={3}
      />
    );
  if (q.isError) {
    if (isApiError(q.error) && q.error.code === "permission_denied")
      return <p className="type-small text-muted">{t("console.finance.audit.history.denied")}</p>;
    return <ErrorNote error={q.error} onRetry={() => void q.refetch()} />;
  }
  const items = limit ? q.data.items.slice(0, limit) : q.data.items;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="type-small text-muted">
          {q.data.items.length === 0
            ? t("console.finance.audit.history.empty")
            : t("console.finance.audit.history.count", { count: q.data.items.length })}
        </span>
        <ChainBadge chain={q.data.chain} />
      </div>
      {items.length ? (
        <ol aria-label={title} className="relative space-y-1 border-s border-separator ps-4">
          {items.map((e) => (
            <li key={e.id} className="relative">
              <span
                aria-hidden
                className="absolute -start-[21px] top-3 size-2.5 rounded-full border-2 border-background bg-accent"
              />
              <button
                className="w-full rounded-md px-2 py-2 text-start hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-focus"
                type="button"
                onClick={() => setOpen(e)}
              >
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold">{actionLabel(e)}</span>
                  {e.target.id !== id ? (
                    <span className="type-small text-muted">{targetLabel(e)}</span>
                  ) : null}
                  <RedactedChip e={e} />
                </span>
                <span className="type-small mt-0.5 block text-muted">
                  {e.actor.name} · {roleLabel(t, e.actor.role)} ·{" "}
                  <time dateTime={e.occurredAt}>{formatWhen(e.occurredAt)}</time>
                </span>
                <span className="type-small mt-0.5 block line-clamp-2">{changeSummary(t, e)}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}
      {limit && q.data.items.length > limit ? (
        <p className="type-small text-muted">
          {t("console.finance.audit.history.latest", { limit })}
        </p>
      ) : null}
      <AuditEventDrawer
        canReveal={q.data.canReveal}
        event={open}
        onOpenChange={(o) => !o && setOpen(null)}
      />
    </div>
  );
}
