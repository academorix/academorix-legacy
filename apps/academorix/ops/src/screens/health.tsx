import type {
  AiProviderHealthLine,
  OperatorReviewSeedRun,
  OperatorSmsCodeCheck,
} from "@academorix/api";
import {
  useAiProviderHealth,
  useClearOperatorDslRotaDeadLetters,
  useOperatorDslRotaHealth,
  useOperatorHealth,
  useSupportSession,
} from "@academorix/api/react";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";

import { KpiTile, KpiTiles } from "@/components/kpi-tiles/kpi-tiles";
import { useI18n } from "@/components/i18n/i18n";
import { OpsDialogFrame, OpsReasonField } from "@/components/ops-dialog/ops-dialog";
import { useReasonRule } from "@/components/reason-rule/reason-rule";
import { ToneChip } from "@/components/tone-chip/tone-chip";
import { canDo } from "@/functions/capabilities.function";
import { reasonOk } from "@/functions/go-live.function";
import {
  ActionError,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  Trail,
} from "@/components/ui";

/*
 * System health (feedback #62): what is deployed, delivery and background-job failures over
 * 24 hours, the dispatcher backlog and open support requests. Counts only; refreshed each minute.
 * AI providers (AI-D10, ACA-1389): one health line per provider from the recorded outcome of the
 * last real call or model check; reading it never calls a provider.
 * SMS sign-in code (ACA-721): the code length identity reads from SMS Verify, against six.
 * Safeguarding routing (ACA-2960): the delivery health of the safeguarding rota's subscription
 * (counts only) and, for the roster's `support`, the audited clear of its dead-letter count after
 * the replay (a fresh second factor and a reason; the server checks both again).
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
      <PageHeader
        actions={<RefreshAction isPending={q.isFetching} onRefresh={() => void q.refetch()} />}
        description={t("ops.desc.health")}
        title={t("ops.health.title")}
      />
      <KpiTiles>
        {tiles.map((x) => (
          <KpiTile key={x.id} label={x.label} value={x.value} />
        ))}
      </KpiTiles>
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
            <p className="type-small text-muted">{t("ops.health.unavailable")}</p>
          )}
          {h.deliveries &&
          h.deliveries.failed24h.length + h.deliveries.failedJobs24h.length === 0 ? (
            <p className="type-small text-muted">{t("ops.health.allClear")}</p>
          ) : null}
        </Section>
        <AiProvidersSection />
        <DslRotaSection />
        <SmsCodeSection check={h.smsCode ?? null} />
        <ReviewSeedSection run={h.reviewSeed} />
      </div>
    </div>
  );
}

const HEALTH_TONE: Record<
  AiProviderHealthLine["health"],
  "success" | "warning" | "danger" | "default"
> = {
  healthy: "success",
  stale: "warning",
  unchecked: "warning",
  failing: "danger",
  not_configured: "danger",
  not_allowed: "default",
  engine_off: "default",
};

/** One health line per AI provider: a word (never colour alone), then model, outcome and time. */
function AiProvidersSection() {
  const { t, format } = useI18n();
  const q = useAiProviderHealth();
  return (
    <Section title={t("ops.health.ai.title")}>
      {q.isPending ? (
        <Loading />
      ) : q.isError ? (
        <p className="text-sm text-muted">{t("ops.health.ai.unavailable")}</p>
      ) : (
        <ul className="space-y-4">
          {q.data.providers.map((p) => (
            <li key={p.provider} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">
                  {p.provider === "anthropic"
                    ? t("ops.health.ai.provider.anthropic")
                    : p.provider === "bedrock"
                      ? t("ops.health.ai.provider.bedrock")
                      : p.provider}
                </span>
                <Chip color={HEALTH_TONE[p.health]} size="sm" variant="soft">
                  <Chip.Label>{t(`ops.health.ai.health.${p.health}`)}</Chip.Label>
                </Chip>
              </div>
              <Facts
                items={[
                  { label: t("ops.health.ai.model"), value: <code dir="ltr">{p.model}</code> },
                  ...(p.region
                    ? [
                        {
                          label: t("ops.health.ai.region"),
                          value: <code dir="ltr">{p.region}</code>,
                        },
                      ]
                    : []),
                  {
                    label: t("ops.health.ai.lastOutcome"),
                    value: t(`ops.health.ai.status.${p.status}`),
                  },
                  {
                    label: t("ops.health.ai.httpStatus"),
                    value: <span dir="ltr">{p.httpStatus ? String(p.httpStatus) : "—"}</span>,
                  },
                  {
                    label: t("ops.health.ai.checkedAt"),
                    value: p.checkedAt ? format.dateTime(p.checkedAt) : "—",
                  },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">{t("ops.health.ai.hint")}</p>
    </Section>
  );
}

/**
 * The SMS Verify code length (ACA-721): a word and a tone (never colour alone), then the length
 * read, the expected six, what the apps' code fields are told and when identity last checked.
 */
function SmsCodeSection({ check }: { check: OperatorSmsCodeCheck | null }) {
  const { t, format } = useI18n();
  const state = !check || check.matches === null ? "unread" : check.matches ? "ok" : "mismatch";
  const tone = state === "ok" ? "success" : state === "mismatch" ? "danger" : "warning";
  const digits = (v: number | null) => (v === null ? "—" : format.number(v));
  return (
    <Section title={t("ops.health.smsCode.title")}>
      {check ? (
        <div className="space-y-3">
          <Chip color={tone} size="sm" variant="soft">
            <Chip.Label>{t(`ops.health.smsCode.state.${state}`)}</Chip.Label>
          </Chip>
          <Facts
            items={[
              { label: t("ops.health.smsCode.read"), value: digits(check.codeLength) },
              { label: t("ops.health.smsCode.expected"), value: digits(check.expected) },
              { label: t("ops.health.smsCode.announced"), value: digits(check.announced) },
              {
                label: t("ops.health.checkedAt"),
                value: check.checkedAt ? format.dateTime(check.checkedAt) : "—",
              },
            ]}
          />
        </div>
      ) : (
        <p className="text-sm text-muted">{t("ops.health.smsCode.unavailable")}</p>
      )}
      <p className="mt-3 text-xs text-muted">{t("ops.health.smsCode.hint")}</p>
    </Section>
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
            <p className="type-small text-danger" role="alert">
              {t("ops.health.reviewError")}: <span dir="ltr">{run.error}</span>
            </p>
          ) : null}
          {run.steps.length > 0 ? (
            <Trail
              getKey={(s, i) => `${s.name}-${i}`}
              items={run.steps}
              tone={(s) => (s.ok ? "success" : "danger")}
              render={(s) => (
                <div className="flex gap-2">
                  <span className={s.ok ? "text-success" : "text-danger"}>
                    {s.ok ? t("ops.health.reviewStepOk") : t("ops.health.reviewStepFailed")}
                  </span>
                  <code dir="ltr" className="shrink-0">
                    {s.name}
                  </code>
                  <span className="min-w-0 truncate text-muted" title={s.detail}>
                    {s.detail}
                  </span>
                </div>
              )}
            />
          ) : null}
        </div>
      ) : (
        <p className="type-small text-muted">{t("ops.health.reviewNone")}</p>
      )}
      <p className="mt-3 type-caption text-muted">{t("ops.health.reviewHint")}</p>
    </Section>
  );
}

/**
 * The safeguarding rota's delivery health (ACA-2960): a word and a tone (never colour alone), then
 * the three counts the monitor keeps. For an operator with `support`, a dead-letter count above
 * zero offers the clear; whether it may run is the server's answer.
 */
function DslRotaSection() {
  const { t, format } = useI18n();
  const q = useOperatorDslRotaHealth();
  const caps = useSupportSession().data?.capabilities;
  const [open, setOpen] = useState(false);
  const [cleared, setCleared] = useState<number | null>(null);
  const n = (v: number | null) => (v === null ? "—" : format.number(v));
  return (
    <Section title={t("ops.health.dsl.title")}>
      {q.isPending ? (
        <Loading rows={2} />
      ) : q.isError ? (
        <p className="text-sm text-muted">{t("ops.health.dsl.unavailable")}</p>
      ) : (
        <div className="space-y-3">
          <ToneChip
            label={t(
              q.data.healthy ? "ops.health.dsl.state.healthy" : "ops.health.dsl.state.unhealthy",
            )}
            tone={q.data.healthy ? "success" : "danger"}
          />
          <Facts
            items={[
              { label: t("ops.health.dsl.oldest"), value: n(q.data.oldestUndeliveredMinutes) },
              { label: t("ops.health.dsl.retrying"), value: n(q.data.retryingMessages) },
              { label: t("ops.health.dsl.deadLetters"), value: n(q.data.deadLetters) },
            ]}
          />
          {cleared !== null ? (
            <p
              className="rounded-control border border-separator bg-surface px-3 py-2 text-sm"
              role="status"
            >
              {t("ops.health.dsl.cleared", { count: format.number(cleared) })}
            </p>
          ) : null}
          {canDo(caps, "dslRota") && q.data.deadLetters > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              onPress={() => {
                setCleared(null);
                setOpen(true);
              }}
            >
              {t("ops.health.dsl.clear")}
            </Button>
          ) : null}
        </div>
      )}
      <p className="mt-3 text-xs text-muted">{t("ops.health.dsl.hint")}</p>
      <ClearDslRotaDialog
        isOpen={open}
        onClose={() => setOpen(false)}
        onDone={(count) => {
          setOpen(false);
          setCleared(count);
        }}
      />
    </Section>
  );
}

/** The reason dialog of the clear; the transport's step-up dialog asks for the fresh second factor. */
function ClearDslRotaDialog({
  isOpen,
  onClose,
  onDone,
}: {
  isOpen: boolean;
  onClose: () => void;
  onDone: (count: number) => void;
}) {
  const { t } = useI18n();
  const rule = useReasonRule();
  const act = useClearOperatorDslRotaDeadLetters();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const ok = reasonOk(reason, rule);

  const reset = () => {
    setReason("");
    setTried(false);
    act.reset();
  };
  const close = () => {
    reset();
    onClose();
  };
  const confirm = () => {
    setTried(true);
    if (!ok) return;
    act.mutate(
      { reason: reason.trim() },
      {
        onSuccess: (r) => {
          reset();
          onDone(r.cleared);
        },
      },
    );
  };

  return (
    <OpsDialogFrame
      canConfirm
      cancelLabel={t("ops.tenants.cancel")}
      confirmLabel={t("ops.health.dsl.clear")}
      isOpen={isOpen}
      isPending={act.isPending}
      title={t("ops.health.dsl.clearTitle")}
      onClose={close}
      onConfirm={confirm}
    >
      <p className="text-sm text-muted">{t("ops.health.dsl.clearBody")}</p>
      <OpsReasonField fullWidth invalid={tried && !ok} value={reason} onChange={setReason} />
      <ActionError error={act.error} />
    </OpsDialogFrame>
  );
}
