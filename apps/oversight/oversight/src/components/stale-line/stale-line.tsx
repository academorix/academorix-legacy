import type { LiveSurface } from "@academorix/oversight-api";
import { ArrowRotateRight, CircleExclamation, CloudSlash } from "@gravity-ui/icons";
import { EmptyState } from "@heroui-pro/react/empty-state";
import { Button } from "@heroui/react";

import { useFmt } from "@/functions/format.function";
import { useT } from "@/components/i18n/i18n";
import { useLiveSurface } from "@/functions/live-context.function";
import { staleKindOf, type StaleKind } from "@/functions/network.function";
import { useTick } from "@/hooks/use-tick";

/*
 * What a data view says when what it shows may be old (apps/academorix/docs/src/internal/standards/ui.md 5g.7, "Refreshing" and
 * "Offline"): one line above the rows, with the time they are from and "Refresh". The rows stay on
 * screen (never a skeleton again). The reasons, from `lib/network.ts`:
 *
 *   paused   there is no network, the read waits: it runs again by itself when the connection returns
 *   failed   the last refresh failed: these are the last rows the server answered
 *   old      older than the surface says they may be (the live status's `staleAfterSeconds`, or the
 *            server saying the surface is delayed or offline)
 *
 * A view with no rows has no stale line: it shows a skeleton, an error or `OfflineState`.
 */

export interface StaleQuery {
  data: unknown;
  /** `fetchStatus` of the read: `paused` while there is no network. */
  fetchStatus?: "fetching" | "paused" | "idle";
  isRefetchError?: boolean;
  /** When the rows were last answered (ms since the epoch). */
  dataUpdatedAt?: number;
  refetch: () => unknown;
}

export function StaleLine({
  kind,
  at,
  onRefresh,
}: {
  kind: StaleKind;
  /** When the rows are from (ms since the epoch); `0` or less when not known. */
  at: number;
  onRefresh: () => void;
}) {
  const t = useT();
  const { time } = useFmt();
  const Icon = kind === "paused" ? CloudSlash : CircleExclamation;
  return (
    <div
      className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted"
      data-stale={kind}
      role="status"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-warning" />
      <span>
        {at > 0
          ? t(`oversight.state.stale.${kind}`, { time: time(new Date(at).toISOString()) })
          : t(`oversight.state.stale.${kind}.unknown`)}
      </span>
      <Button size="sm" variant="secondary" onPress={onRefresh}>
        <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        {t("oversight.state.stale.refresh")}
      </Button>
    </div>
  );
}

/**
 * The stale line of a read that has rows, or nothing. `surface` ties it to the live feed (the shell's
 * one status): a surface the server says is delayed or offline, or whose figures are older than it
 * allows, reads "old" with the time its figures are from. `staleAfterSeconds` does the same for a
 * view that has no surface, from when the rows were last answered.
 */
export function QueryStale({
  query,
  surface,
  staleAfterSeconds,
}: {
  query: StaleQuery;
  surface?: LiveSurface;
  staleAfterSeconds?: number;
}) {
  const fresh = useLiveSurface(surface ?? null);
  // Rows go old on screen without a new answer: a clock that ticks while an age is being watched.
  const nowMs = useTick(staleAfterSeconds !== undefined, 15_000);
  const updatedAt = query.dataUpdatedAt ?? 0;
  const own = staleKindOf({
    hasData: query.data !== undefined,
    paused: query.fetchStatus === "paused",
    refreshFailed: query.isRefetchError === true,
    updatedAt,
    staleAfterSeconds,
    nowMs,
  });
  const kind: StaleKind | null = own ?? (query.data !== undefined && fresh?.stale ? "old" : null);
  if (!kind) return null;
  const at = own === null && fresh ? Date.parse(fresh.asOf) : updatedAt;
  return (
    <StaleLine at={Number.isNaN(at) ? 0 : at} kind={kind} onRefresh={() => void query.refetch()} />
  );
}

/** A read with nothing to show whose request waits for the network: it loads by itself on return. */
export function OfflineState({ onRetry }: { onRetry?: () => void }) {
  const t = useT();
  return (
    <EmptyState data-testid="offline-state" role="status">
      <EmptyState.Header>
        <EmptyState.Media variant="icon">
          <CloudSlash aria-hidden className="size-5" />
        </EmptyState.Media>
        <EmptyState.Title>{t("oversight.state.offline.title")}</EmptyState.Title>
        <EmptyState.Description>{t("oversight.state.offline.body")}</EmptyState.Description>
      </EmptyState.Header>
      {onRetry ? (
        <EmptyState.Content>
          <Button size="sm" variant="secondary" onPress={onRetry}>
            <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
            {t("oversight.state.error.retry")}
          </Button>
        </EmptyState.Content>
      ) : null}
    </EmptyState>
  );
}
