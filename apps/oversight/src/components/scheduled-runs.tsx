import type {
  Delivery,
  DeliveryState,
  OfficialRef,
  OversightSession,
  ScheduledRun,
} from "@academorix/oversight-api";
import {
  useReports,
  useReportScheduleOptions,
  useRetryDelivery,
} from "@academorix/oversight-api/react";
import {
  ArrowRotateRight,
  CircleCheck,
  CircleExclamation,
  Clock,
  Envelope,
} from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useEffect, useMemo } from "react";

import { Ltr, OfficialLine } from "@/components/case-kit";
import { Panel, QueryState, ToneChip } from "@/components/kit";
import { SummaryTable, type SummaryColumn } from "@/components/kit-console/summary-table";
import { useCursorList } from "@/components/kit-console/use-cursor-list";
import { useReportWords } from "@/components/report-words";
import { useWriteFail } from "@/components/settings/write-fail";
import {
  canRetry,
  DELIVERY_STATES,
  deliveryCounts,
  deliveryTone,
  hasQueued,
  isBounced,
  reasonKey,
  WAITING_POLL_MS,
} from "@/lib/deliveries";
import { useFmt } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { notify } from "@/lib/notify";

/*
 * The sends of the scheduled reports (spec section 8.3): each run of a schedule with what became of every
 * message, queued, sent, failed (the provider could not take it) or bounced (the address refused it). A failed
 * message can be asked for again (Retry) by an official who may export reports; a bounced one cannot, and the
 * line says the address must be mended first. While a message is queued the list is read again every two
 * seconds, so it settles on screen without a reload. A run lists officials by name (from the schedules the
 * catalogue holds), an academy's contact or an address with its middle hidden: never more.
 */

const ICON: Record<DeliveryState, typeof Clock> = {
  queued: Clock,
  sent: CircleCheck,
  failed: CircleExclamation,
  bounced: CircleExclamation,
};

function Recipient({
  delivery,
  officials,
}: {
  delivery: Delivery;
  officials: ReadonlyMap<string, OfficialRef>;
}) {
  const { t } = useI18n();
  const to = delivery.to;
  if (to.kind === "official") {
    const official = officials.get(to.id);
    return official ? (
      <OfficialLine official={official} />
    ) : (
      <span>{t("oversight.delivery.to.official")}</span>
    );
  }
  if (to.kind === "academy") return <span>{t("oversight.delivery.to.academy")}</span>;
  return <Ltr>{to.masked}</Ltr>;
}

function DeliveryLine({
  delivery,
  officials,
  canExport,
}: {
  delivery: Delivery;
  officials: ReadonlyMap<string, OfficialRef>;
  canExport: boolean;
}) {
  const { t, td } = useI18n();
  const { time } = useFmt();
  const retry = useRetryDelivery();
  const fail = useWriteFail("oversight.delivery.refused.");
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 py-1.5">
      <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <Recipient delivery={delivery} officials={officials} />
        <ToneChip
          icon={ICON[delivery.state]}
          label={t(`oversight.delivery.state.${delivery.state}`)}
          tone={deliveryTone(delivery.state)}
        />
        <span className="text-xs text-muted">
          {delivery.state === "queued"
            ? t("oversight.delivery.line.queued", { time: time(delivery.at) })
            : t("oversight.delivery.line.at", { time: time(delivery.at) })}
          {delivery.attempts > 1
            ? ` · ${t("oversight.delivery.attempts", { count: delivery.attempts })}`
            : ""}
        </span>
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-2">
        {delivery.reason ? (
          <span className="text-xs text-muted">
            {td(
              `oversight.delivery.reason.${reasonKey(delivery.reason)}`,
              t("oversight.delivery.reason.unknown"),
            )}
          </span>
        ) : null}
        {isBounced(delivery) ? (
          <span className="text-xs text-danger">{t("oversight.delivery.bounced.fix")}</span>
        ) : null}
        {canRetry(delivery, canExport) ? (
          <Button
            isPending={retry.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              retry.mutate(
                { id: delivery.id },
                {
                  onSuccess: () => notify.success(t("oversight.delivery.retry.done")),
                  onError: (error) => void fail(error),
                },
              )
            }
          >
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.delivery.retry")}
          </Button>
        ) : null}
      </span>
    </li>
  );
}

function Counts({ deliveries }: { deliveries: readonly Delivery[] }) {
  const { t } = useI18n();
  const counts = deliveryCounts(deliveries);
  return (
    <span className="flex flex-wrap gap-1.5">
      {DELIVERY_STATES.filter((s) => counts[s] > 0).map((s) => (
        <ToneChip
          key={s}
          icon={ICON[s]}
          label={t(`oversight.delivery.count.${s}`, { count: counts[s] })}
          tone={deliveryTone(s)}
        />
      ))}
    </span>
  );
}

export function ScheduledRuns({
  session,
  scheduleId,
}: {
  session: OversightSession;
  /** Only the runs of this schedule; absent: every schedule's. */
  scheduleId?: string;
}) {
  const { t } = useI18n();
  const { date, time } = useFmt();
  const words = useReportWords();
  const catalogue = useReports();
  const {
    state: runs,
    paging,
    first,
  } = useCursorList("reports", "listScheduledRuns", scheduleId ? { scheduleId } : {}, {
    tableId: "report-runs",
    getId: (r) => r.id,
  });
  // The officials who may open reports, and the ones the schedules name: a message to an official
  // (named, or reached through a role) shows their name and face.
  const options = useReportScheduleOptions(session.can.exportReports);
  const officials = useMemo(() => {
    const map = new Map<string, OfficialRef>();
    for (const o of options.data?.recipients ?? []) map.set(o.id, o);
    for (const s of catalogue.data?.scheduled ?? [])
      for (const r of s.recipients) if (r.kind === "official") map.set(r.official.id, r.official);
    return map;
  }, [catalogue.data, options.data]);
  const waiting = hasQueued(runs.data);
  const { refresh } = paging;
  // A message is on its way: ask again until it is settled.
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(refresh, WAITING_POLL_MS);
    return () => window.clearInterval(id);
  }, [waiting, refresh]);

  const columns: SummaryColumn<ScheduledRun>[] = [
    {
      id: "when",
      header: t("oversight.delivery.col.when"),
      cell: (r) => (
        <span className="block space-y-0.5">
          <span className="font-semibold">
            {t("oversight.reports.when", { date: date(r.at), time: time(r.at) })}
          </span>
          <span className="block text-xs font-normal text-muted">
            {t(`oversight.delivery.trigger.${r.trigger}`)}
          </span>
        </span>
      ),
    },
    {
      id: "report",
      header: t("oversight.delivery.col.report"),
      cell: (r) => (
        <span className="block">
          {words.title(r.titleKey)}
          <span className="block text-xs font-normal text-muted">{r.format.toUpperCase()}</span>
        </span>
      ),
    },
    {
      id: "state",
      header: t("oversight.delivery.col.state"),
      cell: (r) => <Counts deliveries={r.deliveries} />,
    },
    {
      id: "messages",
      header: t("oversight.delivery.col.messages"),
      cell: (r) => (
        <ul className="min-w-72 divide-y divide-separator font-normal">
          {r.deliveries.map((d) => (
            <DeliveryLine
              key={d.id}
              canExport={session.can.exportReports}
              delivery={d}
              officials={officials}
            />
          ))}
        </ul>
      ),
    },
  ];

  return (
    <QueryState query={runs} rows={6}>
      {(rows) => (
        <Panel
          aside={
            first ? (
              <span className="text-xs text-muted">
                {t("oversight.delivery.head", { count: first.total })}
              </span>
            ) : null
          }
          title={t("oversight.delivery.title")}
        >
          {rows.length ? (
            <SummaryTable
              caption={t("oversight.delivery.title")}
              columns={columns}
              getRowId={(r) => r.id}
              minWidth={860}
              paging={paging}
              rows={rows}
            />
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted">
              <Envelope aria-hidden className="size-4" />
              {t("oversight.delivery.empty")}
            </p>
          )}
          <p aria-live="polite" className="mt-3 text-xs text-muted" role="status">
            {waiting ? t("oversight.delivery.waiting") : t("oversight.delivery.foot")}
          </p>
        </Panel>
      )}
    </QueryState>
  );
}
