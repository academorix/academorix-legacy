import type { OperatorReviewSeedRun } from "@academorix/api";
import { useOperatorHealth } from "@academorix/api/react";
import { KPI } from "@heroui-pro/react/kpi";
import { Button } from "@heroui/react";

import { useI18n } from "@/lib/i18n";
import { Facts, LoadError, Loading, PageHeader, Section } from "@/ui";

/*
 * System health (feedback #62): what is deployed, delivery and background-job failures over
 * 24 hours, the dispatcher backlog and open support requests. Counts only; refreshed each minute.
 */
export function HealthScreen() {
  const { t, format } = useI18n();
  const q = useOperatorHealth();
  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const h = q.data;
  const sum = (l: readonly { count: number }[] | undefined) =>
    l ? l.reduce((n, x) => n + x.count, 0) : null;
  const n = (v: number | null) => (v === null ? "—" : format.number(v));
  const tiles = [
    {
      id: "failed",
      label: t("ops.health.failedDeliveries"),
      value: n(sum(h.deliveries?.failed24h)),
    },
    {
      id: "overdue",
      label: t("ops.health.overdue"),
      value: n(h.deliveries?.overdueQueued ?? null),
    },
    { id: "jobs", label: t("ops.health.failedJobs"), value: n(sum(h.deliveries?.failedJobs24h)) },
    { id: "tickets", label: t("ops.health.openTickets"), value: n(h.openTickets) },
  ];
  return (
    <div className="space-y-6">
      <PageHeader title={t("ops.health.title")}>
        <Button size="sm" variant="secondary" onPress={() => void q.refetch()}>
          {t("ops.health.refresh")}
        </Button>
      </PageHeader>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((x) => (
          <KPI key={x.id} className="min-w-0 bg-surface">
            <KPI.Header>
              <KPI.Title className="truncate">{x.label}</KPI.Title>
            </KPI.Header>
            <KPI.Content className="grid-cols-1">
              <span className="text-2xl leading-tight tabular-nums">{x.value}</span>
            </KPI.Content>
          </KPI>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.health.deploy")}>
          <Facts
            items={[
              { label: t("ops.health.environment"), value: h.environment },
              {
                label: t("ops.health.revision"),
                value: <code dir="ltr">{h.revision.slice(0, 12) || "—"}</code>,
              },
              {
                label: t("ops.health.deployId"),
                value: <code dir="ltr">{h.deployId || "—"}</code>,
              },
              {
                label: t("ops.health.platform"),
                value:
                  h.platform?.state === "maintenance"
                    ? t("ops.announce.maintenance")
                    : t("ops.health.operational"),
              },
              { label: t("ops.health.checkedAt"), value: format.dateTime(h.checkedAt) },
            ]}
          />
        </Section>
        <Section title={t("ops.health.breakdown")}>
          {h.deliveries ? (
            <Facts
              items={[
                ...h.deliveries.failed24h.map((x) => ({
                  label: t("ops.health.channel", { channel: x.channel }),
                  value: format.number(x.count),
                })),
                ...h.deliveries.failedJobs24h.map((x) => ({
                  label: t("ops.health.job", { kind: x.kind }),
                  value: format.number(x.count),
                })),
              ]}
            />
          ) : (
            <p className="text-sm text-muted">{t("ops.health.unavailable")}</p>
          )}
          {h.deliveries &&
          h.deliveries.failed24h.length + h.deliveries.failedJobs24h.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.health.allClear")}</p>
          ) : null}
        </Section>
        <ReviewSeedSection run={h.reviewSeed} />
      </div>
    </div>
  );
}

/** The App Store review academy's last seed run: status in words, progress, steps, error. */
function ReviewSeedSection({ run }: { run: OperatorReviewSeedRun | null }) {
  const { t, format } = useI18n();
  return (
    <Section title={t("ops.health.reviewTitle")}>
      {run ? (
        <div className="space-y-3">
          <Facts
            items={[
              {
                label: t("ops.health.reviewStatus"),
                value: t(`ops.health.reviewStatus.${run.status}`),
              },
              {
                label: t("ops.health.reviewProgress"),
                value: `${format.number(run.stepsDone)} / ${run.stepsTotal === null ? "—" : format.number(run.stepsTotal)}`,
              },
              {
                label: t("ops.health.reviewStep"),
                value: <code dir="ltr">{run.currentStep ?? "—"}</code>,
              },
              { label: t("ops.health.reviewRequested"), value: format.date(run.requestedAt) },
            ]}
          />
          {run.error ? (
            <p className="text-sm text-danger" role="alert">
              {t("ops.health.reviewError")}: <span dir="ltr">{run.error}</span>
            </p>
          ) : null}
          {run.steps.length > 0 ? (
            <ul className="space-y-1 text-sm">
              {run.steps.map((s, i) => (
                <li key={`${s.name}-${i}`} className="flex gap-2">
                  <span className={s.ok ? "text-success" : "text-danger"}>
                    {s.ok ? t("ops.health.reviewStepOk") : t("ops.health.reviewStepFailed")}
                  </span>
                  <code dir="ltr" className="shrink-0">
                    {s.name}
                  </code>
                  <span className="min-w-0 truncate text-muted" title={s.detail}>
                    {s.detail}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">{t("ops.health.reviewNone")}</p>
      )}
      <p className="mt-3 text-xs text-muted">{t("ops.health.reviewHint")}</p>
    </Section>
  );
}
