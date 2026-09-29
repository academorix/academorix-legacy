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

import {
  ResourcePageHeader,
  ResourceTable,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import { ALL } from "../filters";
import {
  categoryLabel,
  channelLabel,
  DeliveryStatusChip,
  deliveryStatusLabel,
  formatStamp,
  relativeTime,
} from "./labels";

/**
 * /notifications/log — every delivery per message and channel (queued / sent / delivered /
 * failed / bounced) with its attempts, filterable server-side; failed rows can be retried
 * (bounced ones can't — the address or device is bad).
 */
export function DeliveryLogView() {
  const [status, setStatus] = useState<string>(ALL);
  const [channel, setChannel] = useState<string>(ALL);
  const [category, setCategory] = useState<string>(ALL);
  const q = useAdminDeliveryLog({
    limit: 100,
    ...(status !== ALL ? { status: status as DeliveryStatus } : {}),
    ...(channel !== ALL ? { channel: channel as NotificationChannel } : {}),
    ...(category !== ALL ? { category: category as NotificationCategory } : {}),
  });
  const retry = useRetryDelivery();
  const canRetry = useCan({ resource: "deliveries", action: "retry" });

  const resource = useResource<DeliveryLogRow>({
    noun: "delivery",
    plural: "deliveries",
    module: "M10",
    list: { ...q, data: q.data?.items },
  });

  const columns = useMemo<ResourceColumn<DeliveryLogRow>[]>(
    () => [
      {
        id: "title",
        header: "Notification",
        isPrimary: true,
        minWidth: 240,
        value: (r) => r.title,
        cell: (r) => (
          <span className="min-w-0">
            <span className="block truncate font-medium">{r.title}</span>
            <span className="type-small block text-muted">{categoryLabel(r.category)}</span>
          </span>
        ),
        sortable: true,
      },
      {
        id: "recipient",
        header: "Recipient",
        value: (r) => r.recipientName,
        sortable: true,
        card: "subtitle",
      },
      {
        id: "channel",
        header: "Channel",
        value: (r) => channelLabel(r.channel),
        sortable: true,
        card: "field",
      },
      {
        id: "status",
        header: "Status",
        value: (r) => deliveryStatusLabel(r.status),
        cell: (r) => <DeliveryStatusChip status={r.status} />,
        sortable: true,
        card: "status",
      },
      {
        id: "attempts",
        header: "Attempts",
        align: "end",
        // Each attempt starts from `queued`; one still waiting (deferred, digest, retry) isn't an attempt yet.
        value: (r) =>
          r.attempts.filter((a, i) => a.status === "queued" && i < r.attempts.length - 1).length,
      },
      {
        id: "error",
        header: "Last error",
        value: (r) => r.lastError ?? "",
        cell: (r) =>
          r.lastError ? <span className="text-sm text-muted">{r.lastError}</span> : "—",
      },
      {
        id: "next",
        header: "Next attempt",
        value: (r) => r.nextRetryAt ?? "",
        cell: (r) =>
          r.nextRetryAt ? <time dateTime={r.nextRetryAt}>{formatStamp(r.nextRetryAt)}</time> : "—",
        defaultHidden: true,
      },
      {
        id: "createdAt",
        header: "Created",
        value: (r) => r.createdAt,
        cell: (r) => (
          <time dateTime={r.createdAt} title={formatStamp(r.createdAt)}>
            {relativeTime(r.createdAt)}
          </time>
        ),
        sortable: true,
        card: "field",
      },
    ],
    [],
  );

  const totals = q.data?.totals;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={q.data ? q.data.items.length : null}
        description="Every notification, per recipient and channel. Failed deliveries retry automatically with backoff; you can retry one now."
        module="M10"
        status="live"
        title="Delivery log"
      >
        {totals ? (
          <dl className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {DELIVERY_STATUSES.map((s) => (
              <div key={s} className="flex items-center gap-2">
                <dt className="text-muted">{deliveryStatusLabel(s)}</dt>
                <dd className="type-data font-semibold tabular-nums">{totals[s]}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </ResourcePageHeader>
      <ResourceTable
        ariaLabel="Delivery log"
        columns={columns}
        csvFilename="delivery-log"
        empty={{
          title: "Nothing sent yet",
          description: "Deliveries appear here as notifications go out.",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "Any status",
            options: DELIVERY_STATUSES.map((s) => ({ id: s, label: deliveryStatusLabel(s) })),
            value: status,
            onChange: setStatus,
          },
          {
            id: "channel",
            label: "Channel",
            allLabel: "Any channel",
            options: NOTIFICATION_CHANNELS.map((c) => ({ id: c, label: channelLabel(c) })),
            value: channel,
            onChange: setChannel,
          },
          {
            id: "category",
            label: "Category",
            allLabel: "Any category",
            options: NOTIFICATION_CATEGORIES.map((c) => ({ id: c, label: categoryLabel(c) })),
            value: category,
            onChange: setCategory,
          },
        ]}
        getRowId={(r) => r.id}
        initialSort={{ column: "createdAt", direction: "descending" }}
        resource={resource}
        rowActions={[
          {
            id: "retry",
            label: "Retry now",
            icon: <ArrowRotateRight aria-hidden className="size-4" />,
            // The server refuses bounced / delivered / exhausted rows with the reason.
            onAction: canRetry.data?.can
              ? (r) =>
                  runWithToast(() => retry.mutateAsync({ deliveryId: r.id }), "Delivery re-queued")
              : undefined,
            availableIn: "M10",
          },
        ]}
        search={(r) => `${r.title} ${r.recipientName} ${r.lastError ?? ""}`}
        searchPlaceholder="Search recipient or title"
        selectable={false}
      />
    </div>
  );
}
