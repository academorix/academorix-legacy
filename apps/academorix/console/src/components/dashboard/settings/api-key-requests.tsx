import type { ApiKeyRequestEntry, ApiKeyView } from "@academorix/api";
import { useApiKeyRequests } from "@academorix/api/react";
import { Button } from "@heroui/react";
import { useMemo } from "react";

import {
  ResourceKpis,
  SummaryTable,
  type KpiSpec,
  type SummaryColumn,
} from "@/components/platform";
import { EmptyState } from "@/components/platform/empty-state";
import { useI18n } from "@/components/i18n/i18n";

import { ResourceDrawer } from "../drawer";
import { ErrorNote, RowsSkeleton } from "../ui";
import { requestOutcome } from "./api-key-requests-model";

/*
 * Settings → Users & access → API keys → Requests (ACA-949): one key's requests meter (last 24
 * hours, last 30 days, failed in 30 days) and its request log, newest first, page by page. Each
 * row is the method, the route TEMPLATE (`/people/athletes/:id`: no id, query or body is ever
 * kept), the status as a number and a word, and the time taken. Kept 90 days. Owners / admins
 * only, like the keys (the server checks `settings.tenant.edit`).
 */

type Meter = { last24h: number; last30d: number; failed30d: number };

export function ApiKeyRequestsDrawer({ apiKey }: { apiKey: ApiKeyView }) {
  const { t, format } = useI18n();
  const q = useApiKeyRequests(apiKey.id);
  const pages = q.data?.pages;
  const entries = useMemo(() => pages?.flatMap((p) => p.entries) ?? [], [pages]);
  const meter: readonly Meter[] | null = pages?.[0] ? [pages[0].meter] : null;

  const kpis: readonly KpiSpec<Meter>[] = [
    { id: "d1", label: t("console.settings.apiKeys.meter24h"), value: (r) => r[0]?.last24h ?? 0 },
    { id: "d30", label: t("console.settings.apiKeys.meter30d"), value: (r) => r[0]?.last30d ?? 0 },
    {
      id: "failed",
      label: t("console.settings.apiKeys.meterFailed"),
      value: (r) => r[0]?.failed30d ?? 0,
      warn: "warning",
    },
  ];

  const columns: readonly SummaryColumn<ApiKeyRequestEntry>[] = [
    {
      id: "when",
      header: t("console.settings.apiKeys.col.when"),
      cell: (r) => format.dateTime(r.at),
    },
    {
      id: "request",
      header: t("console.settings.apiKeys.col.request"),
      cell: (r) => (
        <code className="type-small break-all" dir="ltr">
          {r.method} {r.route}
        </code>
      ),
    },
    {
      id: "result",
      header: t("console.settings.apiKeys.col.result"),
      cell: (r) => {
        const o = requestOutcome(r.status);
        return (
          <span className={o === "failed" ? "text-danger" : undefined}>
            <span className="tabular-nums" dir="ltr">
              {r.status}
            </span>{" "}
            · {t(`console.settings.apiKeys.result.${o}`)}
          </span>
        );
      },
    },
    {
      id: "time",
      header: t("console.settings.apiKeys.col.time"),
      align: "end",
      cell: (r) => t("console.settings.apiKeys.latency", { ms: format.number(r.latencyMs) }),
    },
  ];

  return (
    <ResourceDrawer
      hideCancel
      subtitle={t("console.settings.apiKeys.requestsSubtitle")}
      title={t("console.settings.apiKeys.requestsTitle", { name: apiKey.name })}
    >
      <div className="space-y-5">
        <ResourceKpis
          failed={q.isError}
          items={kpis}
          label={t("console.settings.apiKeys.meterLabel")}
          rows={meter}
          onRetry={() => void q.refetch()}
        />
        {q.isError ? (
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        ) : q.isPending ? (
          <RowsSkeleton label={t("console.settings.apiKeys.logLabel")} rows={5} />
        ) : entries.length === 0 ? (
          <EmptyState
            className="py-6"
            title={t("console.settings.apiKeys.noRequests")}
            why={t("console.settings.apiKeys.noRequestsWhy")}
          />
        ) : (
          <SummaryTable
            caption={t("console.settings.apiKeys.logLabel")}
            columns={columns}
            getRowId={(r) => r.id}
            rows={entries}
          />
        )}
        {q.hasNextPage ? (
          <Button
            isPending={q.isFetchingNextPage}
            size="sm"
            variant="secondary"
            onPress={() => void q.fetchNextPage()}
          >
            {t("console.settings.apiKeys.loadMore")}
          </Button>
        ) : null}
      </div>
    </ResourceDrawer>
  );
}
