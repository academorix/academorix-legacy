import type { DeliveryLogRow } from "@academorix/api";
import { useAdminDeliveryLog, useRetryDelivery } from "@academorix/api/react";
import {
  DELIVERY_STATUSES,
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CHANNELS,
  type DeliveryStatus,
  type NotificationCategory,
  type NotificationChannel,
} from "@academorix/domain";
import { ArrowRotateRight } from "@gravity-ui/icons";
import { useCan } from "@refinedev/core";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router";

import { useT } from "@/components/i18n/i18n";

import { filterToggle, KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  bulkConfirm,
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import { ALL } from "../filters";
import { DeliveryStatusChip, useCategoryOffered, useNotificationLabels } from "./labels";

/**
 * /notifications/log — every delivery per message and channel (queued / sent / delivered /
 * failed / bounced) with its attempts, filterable server-side; failed rows can be retried
 * (bounced ones can't — the address or device is bad). The KPI group is the academy-wide count
 * per status (server totals, not just this page); a tile filters the table to its status.
 * Filtered to one announcement (?announcementId=…), the table and the totals are its sends only.
 */
/** Problem statuses colour their tile (with the word beside it, never colour alone). */
const STATUS_TONE: Partial<Record<DeliveryStatus, "danger" | "warning">> = {
  failed: "danger",
  bounced: "warning",
};

export function DeliveryLogView() {
  const t = useT();
  const labels = useNotificationLabels();
  const offered = useCategoryOffered();
  // A link opens the log already filtered: the announcements list's "N couldn't be sent" sends
  // ?announcementId=<id> (ACA-2134), others ?status=failed&category=announcements. Only known
  // values count; the server checks the announcement id.
  const [params, setParams] = useSearchParams();
  const fromLink = (key: string, allowed: readonly string[]) => {
    const v = params.get(key);
    return v && allowed.includes(v) ? v : ALL;
  };
  const [status, setStatus] = useState<string>(() => fromLink("status", DELIVERY_STATUSES));
  const [channel, setChannel] = useState<string>(ALL);
  const [category, setCategory] = useState<string>(() =>
    fromLink("category", NOTIFICATION_CATEGORIES),
  );
  const [announcementId, setAnnouncementId] = useState<string>(
    () => params.get("announcementId")?.trim() || ALL,
  );
  // Removing the announcement chip shows every send again, and the URL follows.
  const changeAnnouncement = (value: string) => {
    setAnnouncementId(value);
    if (value === ALL && params.has("announcementId")) {
      const next = new URLSearchParams(params);
      next.delete("announcementId");
      setParams(next, { replace: true });
    }
  };
  const q = useAdminDeliveryLog({
    limit: 100,
    ...(announcementId !== ALL ? { announcementId } : {}),
    ...(status !== ALL ? { status: status as DeliveryStatus } : {}),
    ...(channel !== ALL ? { channel: channel as NotificationChannel } : {}),
    ...(category !== ALL ? { category: category as NotificationCategory } : {}),
  });
  // The chip names the announcement by its title (every row of it carries one).
  const announcementTitle =
    q.data?.items.find((r) => r.category === "announcements")?.title ||
    t("console.ops.notifications.log.thisAnnouncement");
  const retry = useRetryDelivery();
  const canRetry = useCan({ resource: "deliveries", action: "retry" });

  const resource = useResource<DeliveryLogRow>({
    noun: "delivery",
    plural: "deliveries",
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const columns = useMemo<ResourceColumn<DeliveryLogRow>[]>(
    () => deliveryColumns(t, labels),
    [t, labels],
  );

  const totals = q.data?.totals;
  const toggle = filterToggle(status, setStatus);

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data ? q.data.items.length : null}
        description={t("console.ops.notifications.log.description")}
        module="M10"
        status="live"
        title={t("console.ops.notifications.deliveryLog")}
      />
      {totals ? (
        <KpiStrip
          label={
            announcementId !== ALL
              ? t("console.ops.notifications.log.kpiLabelAnnouncement")
              : t("console.ops.notifications.log.kpiLabel")
          }
        >
          {DELIVERY_STATUSES.map((s) => (
            <MetricKpi
              key={s}
              label={labels.status(s)}
              tone={totals[s] > 0 ? STATUS_TONE[s] : undefined}
              value={totals[s]}
              {...toggle(s)}
            />
          ))}
        </KpiStrip>
      ) : q.isPending ? (
        <KpiStripSkeleton
          count={DELIVERY_STATUSES.length}
          label={t("console.ops.notifications.log.kpiLabel")}
        />
      ) : null}
      <ResourceTable
        ariaLabel={t("console.ops.notifications.deliveryLog")}
        columns={columns}
        csvFilename="delivery-log"
        empty={{
          title: t("console.ops.notifications.log.emptyTitle"),
          description: t("console.ops.notifications.log.emptyDescription"),
        }}
        filters={[
          {
            id: "status",
            label: t("console.ops.notifications.log.status"),
            allLabel: t("console.ops.notifications.log.anyStatus"),
            options: DELIVERY_STATUSES.map((s) => ({ id: s, label: labels.status(s) })),
            value: status,
            onChange: setStatus,
          },
          {
            id: "channel",
            label: t("console.ops.notifications.log.channel"),
            allLabel: t("console.ops.notifications.log.anyChannel"),
            options: NOTIFICATION_CHANNELS.map((c) => ({ id: c, label: labels.channel(c) })),
            value: channel,
            onChange: setChannel,
          },
          {
            id: "category",
            label: t("console.ops.notifications.log.category"),
            allLabel: t("console.ops.notifications.log.anyCategory"),
            options: NOTIFICATION_CATEGORIES.filter(offered).map((c) => ({
              id: c,
              label: labels.category(c),
            })),
            value: category,
            onChange: setCategory,
          },
          // Only while the log is filtered to one announcement (the server filters; ACA-2134).
          ...(announcementId !== ALL
            ? [
                {
                  id: "announcement",
                  label: t("console.ops.notifications.log.announcement"),
                  allLabel: t("console.ops.notifications.log.anyAnnouncement"),
                  options: [{ id: announcementId, label: announcementTitle }],
                  value: announcementId,
                  onChange: changeAnnouncement,
                },
              ]
            : []),
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "createdAt", direction: "descending" }}
        resource={resource}
        rowActions={
          canRetry.data?.can
            ? [
                {
                  id: "retry",
                  label: t("console.ops.notifications.log.retryNow"),
                  icon: <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />,
                  // The server decides which deliveries can be retried (only `failed` today).
                  isAvailable: (r) => r.canRetry,
                  onAction: (r) =>
                    runWithToast(
                      () => retry.mutateAsync({ deliveryId: r.id }),
                      t("console.ops.notifications.log.requeued"),
                    ),
                },
              ]
            : []
        }
        search={(r) => `${r.title} ${r.recipientName} ${r.lastError ?? ""}`}
        searchPlaceholder={t("console.ops.notifications.log.search")}
        bulkActions={
          canRetry.data?.can
            ? [
                {
                  id: "retry",
                  label: t("console.ops.notifications.log.retryNow"),
                  icon: <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />,
                  confirm: (picked) =>
                    bulkConfirm(
                      t,
                      t("console.ops.notifications.log.retryNow"),
                      picked.filter((r) => r.canRetry).length,
                    ),
                  onAction: (picked) =>
                    runBulk(t, picked, (r) => retry.mutateAsync({ deliveryId: r.id }), {
                      applies: (r) => r.canRetry,
                    }),
                },
              ]
            : []
        }
      />
    </div>
  );
}

/** The delivery log columns. Module-level: its cells are not components defined during render. */
function deliveryColumns(
  t: ReturnType<typeof useT>,
  labels: ReturnType<typeof useNotificationLabels>,
): ResourceColumn<DeliveryLogRow>[] {
  return [
    {
      id: "title",
      header: t("console.ops.notifications.log.notification"),
      isPrimary: true,
      minWidth: 240,
      value: (r) => r.title,
      cell: (r) => (
        <span className="min-w-0">
          <span className="block truncate font-medium">{r.title}</span>
          <span className="type-small block text-muted">{labels.category(r.category)}</span>
        </span>
      ),
      sortable: true,
    },
    {
      id: "recipient",
      header: t("console.ops.notifications.log.recipient"),
      value: (r) => r.recipientName,
      sortable: true,
      card: "subtitle",
    },
    {
      id: "channel",
      header: t("console.ops.notifications.log.channel"),
      value: (r) => labels.channel(r.channel),
      sortable: true,
      card: "field",
    },
    {
      id: "status",
      header: t("console.ops.notifications.log.status"),
      value: (r) => labels.status(r.status),
      cell: (r) => <DeliveryStatusChip status={r.status} />,
      sortable: true,
      card: "status",
    },
    {
      id: "attempts",
      header: t("console.ops.notifications.log.attempts"),
      align: "end",
      // Each attempt starts from `queued`; one still waiting (deferred, digest, retry) isn't an attempt yet.
      value: (r) =>
        r.attempts.filter((a, i) => a.status === "queued" && i < r.attempts.length - 1).length,
    },
    {
      id: "error",
      header: t("console.ops.notifications.log.lastError"),
      value: (r) => r.lastError ?? "",
      cell: (r) =>
        r.lastError ? <span className="type-small text-muted">{r.lastError}</span> : "—",
    },
    {
      id: "next",
      header: t("console.ops.notifications.log.nextAttempt"),
      value: (r) => r.nextRetryAt ?? "",
      cell: (r) =>
        r.nextRetryAt ? <time dateTime={r.nextRetryAt}>{labels.stamp(r.nextRetryAt)}</time> : "—",
      defaultHidden: true,
    },
    {
      id: "createdAt",
      header: t("console.ops.notifications.log.created"),
      value: (r) => r.createdAt,
      cell: (r) => (
        <time dateTime={r.createdAt} title={labels.stamp(r.createdAt)}>
          {labels.relative(r.createdAt)}
        </time>
      ),
      sortable: true,
      card: "field",
    },
  ];
}
