import { PageState } from "@/components/platform/page-states";
import { isApiError, type WearableSessionDetail } from "@academorix/api";
import { useEptsTimeline, useFetchEpts, useQuoteEpts } from "@academorix/api/react";
import { formatMoney, type Id, type ProviderTier } from "@academorix/domain";
import { CircleInfo, TriangleExclamation } from "@gravity-ui/icons";
import { Spinner } from "@heroui/react";
import { useEffect, useRef } from "react";

import { useT } from "@/components/i18n/i18n";

import { DrawerFacts, DrawerSection, OverlaySheet, ResourceDrawer } from "../drawer";
import { formatDate, formatTime } from "../format";
import { notify } from "@/components/platform/notify";
import { MetricKpi } from "../analytics/metric-kpi";
import { PhasesTimeline, SpeedBands } from "./charts";
import { useUnitFormat } from "./use-units";

/*
 * EPTS — Footbar's paid per-match timeline. The flow: the session drawer's one primary
 * action opens a cost confirmation (sm) → a fresh quote (price + confirmation token) →
 * confirm → fetchEpts with that token → Footbar answers "preparing" (503 + Retry-After)
 * → useEptsTimeline polls until "ready" → aggregates render here. The raw stream is
 * never stored; only the aggregates below.
 */

export const TIER_LABEL: Record<ProviderTier, string> = {
  discovery: "Discovery",
  starter: "Starter",
  traction: "Traction",
};

const errorMessage = (e: unknown, fallback: string) => (isApiError(e) ? e.message : fallback);

/** The EPTS block inside the session drawer: state of the timeline, or why it can't be fetched. */
export function EptsSection({ session }: { session: WearableSessionDetail }) {
  const { formatSpeed } = useUnitFormat();
  const q = useEptsTimeline(session.id);
  const tl = q.data ?? null;
  const t = useT();

  return (
    <DrawerSection title={t("console.development.footbar.epts.title")}>
      <PageState
        error={q.error}
        isPending={q.isPending}
        label={t("console.development.footbar.epts.loading")}
        onRetry={() => void q.refetch()}
        rows={2}
      >
        {!tl ? (
          <p className="type-small text-muted">
            {session.canFetchEpts
              ? t("console.development.footbar.epts.notFetched")
              : (session.eptsBlockedReason ?? t("console.development.footbar.epts.unavailable"))}
          </p>
        ) : tl.status === "preparing" ? (
          <div
            aria-live="polite"
            className="flex items-center gap-3 rounded-surface border border-separator bg-surface p-3 type-small"
            role="status"
          >
            <Spinner size="sm" />
            <span>
              {t("console.development.footbar.epts.preparing")}
              <span className="block text-muted">
                {t("console.development.footbar.epts.checkingAgain", {
                  seconds: tl.retryAfterS ?? 3,
                  name: tl.requestedBy,
                  time: formatTime(tl.requestedAt),
                })}
              </span>
            </span>
          </div>
        ) : tl.summary ? (
          <div className="space-y-5">
            <p className="type-small text-muted tabular-nums">
              {t("console.development.footbar.epts.fetchedBy", {
                name: tl.requestedBy,
                date: formatDate(tl.requestedAt),
                cost: formatMoney(tl.cost),
              })}
            </p>
            <DrawerFacts
              items={[
                {
                  label: t("console.development.footbar.epts.topSpeed"),
                  value: (
                    <span className="tabular-nums">{formatSpeed(tl.summary.maxSpeedMps)}</span>
                  ),
                },
                {
                  label: t("console.development.footbar.epts.highAcc"),
                  value: <span className="tabular-nums">{tl.summary.highAccCount}</span>,
                },
                {
                  label: t("console.development.footbar.epts.highDec"),
                  value: <span className="tabular-nums">{tl.summary.highDecCount}</span>,
                },
                {
                  label: t("console.development.footbar.epts.shots"),
                  value: <span className="tabular-nums">{tl.summary.shots.length}</span>,
                },
              ]}
            />
            <div className="space-y-2">
              <h4 className="type-small font-semibold">
                {t("console.development.footbar.epts.speedBands")}
              </h4>
              <SpeedBands bands={tl.summary.speedBands} />
            </div>
            <div className="space-y-2">
              <h4 className="type-small font-semibold">
                {t("console.development.footbar.epts.gamePhases")}
              </h4>
              <PhasesTimeline
                endsAt={session.endsAt}
                phases={tl.summary.phases}
                shots={tl.summary.shots}
                startsAt={session.startsAt}
              />
            </div>
            {tl.summary.shots.length ? (
              <div className="space-y-2">
                <h4 className="type-small font-semibold">
                  {t("console.development.footbar.epts.shots")}
                </h4>
                <ol className="grid grid-cols-2 gap-x-6 gap-y-1 type-data tabular-nums sm:grid-cols-3">
                  {tl.summary.shots.map((s, i) => (
                    <li key={`${s.at}-${i}`} className="flex justify-between gap-3">
                      <span className="text-muted">
                        {Math.round((Date.parse(s.at) - Date.parse(session.startsAt)) / 60_000)}′
                      </span>
                      <span className="font-medium">{formatSpeed(s.speedMps)}</span>
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="type-small text-muted">
            {t("console.development.footbar.epts.noAggregates")}
          </p>
        )}
      </PageState>
    </DrawerSection>
  );
}

/**
 * Cost confirmation (sm). A fresh quote every time it opens; confirming passes the
 * quote's token to fetchEpts (the server refuses a fetch without one).
 */
export function EptsCostDrawer({
  sessionId,
  sessionTitle,
  isOpen,
  onOpenChange,
}: {
  sessionId: Id<"wearableSession">;
  sessionTitle: string;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const quote = useQuoteEpts();
  const fetchEpts = useFetchEpts();
  // One idempotency key per confirmation, reused on a retry of the same intent.
  const intent = useRef<string | null>(null);
  const { mutate: requestQuote, reset: resetQuote } = quote;

  useEffect(() => {
    if (!isOpen) return;
    intent.current = null;
    resetQuote();
    requestQuote(sessionId);
  }, [isOpen, sessionId, requestQuote, resetQuote]);

  const q = quote.data;
  const price = q ? formatMoney(q.price) : null;

  const confirm = async () => {
    if (!q) return;
    intent.current ??= crypto.randomUUID();
    try {
      await fetchEpts.mutateAsync({
        wearableSessionId: sessionId,
        confirmationToken: q.confirmationToken,
        idempotencyKey: intent.current,
      });
      notify.success(t("console.development.footbar.epts.requested"));
      onOpenChange(false);
    } catch (e) {
      notify.danger(errorMessage(e, t("console.development.footbar.epts.requestFailed")));
    }
  };

  return (
    <OverlaySheet
      ariaLabel={t("console.development.footbar.epts.confirmCost")}
      isOpen={isOpen}
      size="sm"
      onOpenChange={onOpenChange}
    >
      <ResourceDrawer
        primary={{
          label: price
            ? t("console.development.footbar.epts.fetchFor", { price })
            : t("console.development.footbar.epts.fetch"),
          onPress: () => void confirm(),
          isDisabled: !q,
          isPending: fetchEpts.isPending,
        }}
        subtitle={sessionTitle}
        title={t("console.development.footbar.epts.fetchTitle")}
      >
        <PageState
          error={quote.error}
          isPending={!q}
          label={t("console.development.footbar.epts.gettingPrice")}
          onRetry={() => requestQuote(sessionId)}
          rows={2}
        >
          {q ? (
            <div className="space-y-4">
              {/* The paid fetch's cost on the KPI primitive (E23); the amount stays formatMoney. */}
              <MetricKpi
                detail={
                  q.units > 1
                    ? t("console.development.footbar.epts.priceUnits", { price, units: q.units })
                    : t("console.development.footbar.epts.price", { price })
                }
                display={price}
                label={t("console.development.footbar.epts.cost")}
                value={q.price.amountMinor}
              />
              {q.alreadyFetched ? (
                <p className="flex items-start gap-2 type-small text-warning" role="alert">
                  <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
                  <span>
                    <strong>{t("console.development.footbar.epts.alreadyFetched")}</strong>{" "}
                    {t("console.development.footbar.epts.billsAgain")}
                  </span>
                </p>
              ) : null}
              <DrawerFacts
                items={[
                  { label: t("console.development.footbar.epts.tier"), value: TIER_LABEL[q.tier] },
                  {
                    label: t("console.development.footbar.epts.validUntil"),
                    value: <span className="tabular-nums">{formatTime(q.expiresAt)}</span>,
                  },
                ]}
              />
              <p className="type-small flex items-start gap-2 text-muted">
                <CircleInfo aria-hidden className="mt-0.5 size-4 shrink-0" />
                {t("console.development.footbar.epts.prepareNote")}
              </p>
            </div>
          ) : null}
        </PageState>
      </ResourceDrawer>
    </OverlaySheet>
  );
}
