import {
  useOperatorAcademyInvites,
  useOperatorFlags,
  useOperatorGrowth,
  useOperatorHealth,
  useOperatorHealthHistory,
  useOperatorLeads,
  useOperatorSubscriptions,
  useOperatorTenants,
  useOperatorTrail,
  useSupportSession,
} from "@academorix/api/react";
import { ACADEMY_PLANS, isAcademyPlanId } from "@academorix/domain";
import {
  ArrowRotateRight,
  CircleCheck,
  CircleExclamation,
  Plus,
  TriangleExclamation,
} from "@gravity-ui/icons";
import { KPI } from "@heroui-pro/react/kpi";
import { Button, Chip, Label, SearchField, Skeleton } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router";

import { BillingLabel, LifecycleChip } from "@/components/academy-state";
import { PageActions } from "@/components/page-actions";
import { GrowthChart } from "@/components/growth-chart";
import { SegmentChart } from "@/components/segment-chart";
import {
  academyAttention,
  healthDays,
  healthSignals,
  inviteCounts,
  leadCounts,
  overriddenFlags,
  planCounts,
  recentTrail,
  trialsEnding,
  usageRanking,
  type AttentionItem,
  type HealthSignal,
} from "@/lib/dashboard";
import { matchesAcademy } from "@/lib/filter";
import { useI18n } from "@/lib/i18n";
import {
  BILLINGS,
  billingOf,
  LIFECYCLES,
  lifecycleOf,
  stateCounts,
  subscriptionsByTenant,
} from "@/lib/lifecycle";
import { PageHeader, Section } from "@/ui";

/*
 * The landing page: what an operator needs at the start of a shift, from data the operator API
 * already returns (academies, subscriptions, leads, invites, the trail, health, flags). Every
 * block loads, fails and empties on its own, so one slow read never blanks the page. Blocks that
 * belong to a roster capability (invites: `support`, the trail: `roster`) are not rendered, and
 * never requested, without it. Nothing here is estimated: a figure the API does not give is absent.
 */

export function DashboardScreen() {
  const { t } = useI18n();
  const session = useSupportSession().data;
  const caps = session?.capabilities ?? [];
  const displayName = session?.self?.name.trim() || null;
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const leads = useOperatorLeads();
  const health = useOperatorHealth();
  const canInvite = caps.includes("support");
  const canTrail = caps.includes("roster");
  const refreshing = [tenants, subs, leads, health].some((q) => q.isFetching);
  const refresh = () => {
    void tenants.refetch();
    void subs.refetch();
    void leads.refetch();
    void health.refetch();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        description={displayName ? t("ops.dash.welcome", { name: displayName }) : undefined}
        title={t("ops.nav.dashboard")}
      >
        {/* Quick actions: issue an invite (roster `support`) or go to the academies. */}
        <div className="flex flex-wrap items-center gap-2">
          {canInvite ? (
            <Link className="button button--primary button--sm" to="/invites">
              <Plus aria-hidden className="size-4" />
              {t("ops.dash.issueInvite")}
            </Link>
          ) : null}
          <Link className="button button--secondary button--sm" to="/tenants">
            {t("ops.nav.tenants")}
          </Link>
        </div>
      </PageHeader>
      <PageActions>
        <Button
          isIconOnly
          aria-label={t("ops.health.refresh")}
          isPending={refreshing}
          size="sm"
          variant="secondary"
          onPress={refresh}
        >
          <ArrowRotateRight aria-hidden className="size-4 rtl:-scale-x-100" />
        </Button>
      </PageActions>

      <Headline canInvite={canInvite} />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Attention />
        </div>
        <HealthBlock />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Segments />
      </div>

      <OpenAcademy />

      <div className="grid gap-4 lg:grid-cols-2">
        <Growth />
        <Usage />
      </div>

      {canTrail ? <Activity /> : null}
    </div>
  );
}

const clock = () => Date.now();

/** The current time, read each render: the dashboard compares it with refreshed data. */
const useNow = (_refreshedAt: number): number => clock();

/* ---------------------------------------------------------------- shared block pieces */

function BlockSkeleton({ rows = 4 }: { rows?: number }) {
  const { t } = useI18n();
  return (
    <div aria-busy="true" aria-label={t("ops.state.loading")} className="space-y-3" role="status">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full rounded-md" />
      ))}
    </div>
  );
}

function BlockError({ onRetry }: { onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col items-start gap-2 text-sm" role="alert">
      <p className="flex items-center gap-2">
        <CircleExclamation aria-hidden className="size-4 shrink-0 text-danger" />
        {t("ops.state.error")}
      </p>
      <Button size="sm" variant="secondary" onPress={onRetry}>
        {t("ops.state.retry")}
      </Button>
    </div>
  );
}

function BlockEmpty({ children, ok = false }: { children: ReactNode; ok?: boolean }) {
  return (
    <p className="flex items-center gap-2 py-4 text-sm text-muted">
      {ok ? <CircleCheck aria-hidden className="size-5 shrink-0 text-success" /> : null}
      {children}
    </p>
  );
}

/* ---------------------------------------------------------------- headline figures */

function Tile({
  label,
  to,
  value,
  hint,
  state,
}: {
  label: string;
  to: string;
  value: string;
  hint?: string;
  state: "loading" | "error" | "ready";
}) {
  const { t } = useI18n();
  return (
    <Link
      className="block min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
      to={to}
    >
      <KPI className="h-full min-w-0 bg-surface">
        <KPI.Header>
          <KPI.Title className="truncate">{label}</KPI.Title>
        </KPI.Header>
        <KPI.Content className="grid-cols-1">
          <div className="flex min-w-0 flex-col gap-1">
            {state === "loading" ? (
              <Skeleton aria-label={t("ops.state.loading")} className="h-8 w-16 rounded-md" />
            ) : (
              <span className="truncate text-2xl leading-tight tabular-nums">
                {state === "error" ? "—" : value}
              </span>
            )}
            {state === "error" ? (
              <span className="text-xs text-danger">{t("ops.state.error")}</span>
            ) : hint ? (
              <span className="text-xs text-muted">{hint}</span>
            ) : null}
          </div>
        </KPI.Content>
      </KPI>
    </Link>
  );
}

function Headline({ canInvite }: { canInvite: boolean }) {
  const { t, format } = useI18n();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const leads = useOperatorLeads();
  const now = useNow(tenants.dataUpdatedAt);
  const stateOf = (q: { isPending: boolean; isError: boolean }) =>
    q.isPending ? "loading" : q.isError ? "error" : "ready";
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  // Lifecycle (live / setting up) and billing (trial) are separate counts, as on Academies.
  const counts = stateCounts(tenants.data ?? [], byTenant);
  const ending = trialsEnding(tenants.data ?? [], now).length;
  const stages = leadCounts(leads.data ?? []);
  const summary = subs.data?.summary;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
      <Tile
        label={t("ops.dash.academies")}
        state={stateOf(tenants)}
        to="/tenants"
        value={format.number(tenants.data?.length ?? 0)}
      />
      <Tile
        label={t("ops.lifecycle.live")}
        state={stateOf(tenants)}
        to="/tenants"
        value={format.number(counts.lifecycle.live)}
      />
      <Tile
        label={t("ops.lifecycle.setup")}
        state={stateOf(tenants)}
        to="/tenants"
        value={format.number(counts.lifecycle.setup)}
      />
      <Tile
        hint={tenants.data ? t("ops.subs.trialsEndingSoon", { count: ending }) : undefined}
        label={t("ops.billing.trial")}
        state={stateOf(tenants)}
        to="/subscriptions"
        value={format.number(counts.billing.trial)}
      />
      <Tile
        hint={t("ops.dash.leadsActivated", { count: stages.activated })}
        label={t("ops.nav.leads")}
        state={stateOf(leads)}
        to="/leads"
        value={format.number(leads.data?.length ?? 0)}
      />
      {canInvite ? <InviteTile /> : null}
      <Tile
        hint={summary ? t("ops.dash.paying", { count: summary.paying }) : undefined}
        label={t("ops.subs.mrr")}
        state={stateOf(subs)}
        to="/subscriptions"
        value={
          summary
            ? format.money({ amountMinor: summary.mrrMinor, currency: summary.currency })
            : "—"
        }
      />
    </div>
  );
}

function InviteTile() {
  const { t, format } = useI18n();
  const invites = useOperatorAcademyInvites();
  const now = useNow(invites.dataUpdatedAt);
  const counts = inviteCounts(invites.data ?? [], now);
  return (
    <Tile
      hint={
        invites.data ? t("ops.dash.invitesExpiring", { count: counts.expiringSoon }) : undefined
      }
      label={t("ops.dash.openInvites")}
      state={invites.isPending ? "loading" : invites.isError ? "error" : "ready"}
      to="/invites"
      value={format.number(counts.open)}
    />
  );
}

/* ---------------------------------------------------------------- needs attention */

function attentionText(t: ReturnType<typeof useI18n>["t"], a: AttentionItem): string {
  switch (a.kind) {
    case "suspended":
      return t("ops.dash.attn.suspended");
    case "closing":
      return t("ops.dash.attn.closing");
    case "past_due":
      return t("ops.dash.attn.pastDue");
    case "read_only":
      return t("ops.dash.attn.readOnly");
    case "cancelling":
      return t("ops.dash.attn.cancelling");
    case "stuck_setup":
      return t("ops.dash.attn.stuckSetup", { days: a.days ?? 0 });
    case "trial_ended":
      return t("ops.dash.attn.trialEnded", { days: Math.abs(a.days ?? 0) });
    case "trial_ending":
      return t("ops.dash.attn.trialEnding", { days: a.days ?? 0 });
  }
}

function signalText(t: ReturnType<typeof useI18n>["t"], s: HealthSignal): string {
  switch (s.kind) {
    case "failed_deliveries":
      return t("ops.dash.sig.failedDeliveries", { count: s.count ?? 0 });
    case "failed_jobs":
      return t("ops.dash.sig.failedJobs", { count: s.count ?? 0 });
    case "overdue_queue":
      return t("ops.dash.sig.overdue", { count: s.count ?? 0 });
    case "maintenance":
      return t("ops.dash.sig.maintenance");
    case "review_seed_failed":
      return t("ops.dash.sig.reviewSeed");
    case "deliveries_unavailable":
      return t("ops.dash.sig.unavailable");
  }
}

function Severity({ level }: { level: "danger" | "warning" }) {
  const { t } = useI18n();
  // Icon + word: colour is never the only signal.
  return (
    <Chip color={level} size="sm" variant="soft">
      <TriangleExclamation aria-hidden className="size-3" />
      {t(level === "danger" ? "ops.dash.severity.danger" : "ops.dash.severity.warning")}
    </Chip>
  );
}

const ATTENTION_LIMIT = 8;

function Attention() {
  const { t } = useI18n();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const health = useOperatorHealth();
  const now = useNow(tenants.dataUpdatedAt);
  const items = useMemo(
    () => academyAttention(tenants.data ?? [], subs.data?.subscriptions ?? [], now),
    [tenants.data, subs.data, now],
  );
  const signals = health.data ? healthSignals(health.data) : [];

  let body: ReactNode;
  if (tenants.isPending || health.isPending) body = <BlockSkeleton />;
  else if (tenants.isError) body = <BlockError onRetry={() => void tenants.refetch()} />;
  else if (items.length === 0 && signals.length === 0 && !health.isError)
    body = <BlockEmpty ok>{t("ops.dash.attention.empty")}</BlockEmpty>;
  else
    body = (
      <>
        <ul className="divide-y divide-separator">
          {signals.map((s) => (
            <li key={s.kind} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <Severity level={s.severity} />
              <Link className="min-w-0 flex-1 text-link hover:underline" to="/health">
                {signalText(t, s)}
              </Link>
            </li>
          ))}
          {items.slice(0, ATTENTION_LIMIT).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
              <Severity level={a.severity} />
              <Link
                className="min-w-0 truncate font-medium text-link hover:underline"
                to={`/tenants/${a.tenantId}`}
              >
                {a.name}
              </Link>
              <span className="text-muted">{attentionText(t, a)}</span>
            </li>
          ))}
        </ul>
        {items.length > ATTENTION_LIMIT ? (
          <p className="text-xs text-muted">
            {t("ops.dash.attention.more", { count: items.length - ATTENTION_LIMIT })}{" "}
            <Link className="text-link hover:underline" to="/tenants">
              {t("ops.nav.tenants")}
            </Link>
          </p>
        ) : null}
        {health.isError ? (
          <div className="pt-2">
            <p className="mb-2 text-xs text-muted">{t("ops.dash.attention.healthMissing")}</p>
            <Button size="sm" variant="secondary" onPress={() => void health.refetch()}>
              {t("ops.state.retry")}
            </Button>
          </div>
        ) : null}
      </>
    );
  return (
    <Section title={t("ops.dash.attention")}>
      {subs.isError && !tenants.isError ? (
        <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
      ) : null}
      {body}
    </Section>
  );
}

/* ---------------------------------------------------------------- platform health */

function HealthBlock() {
  const { t, format } = useI18n();
  const health = useOperatorHealth();
  const flags = useOperatorFlags();
  let body: ReactNode;
  if (health.isPending) body = <BlockSkeleton rows={3} />;
  else if (health.isError) body = <BlockError onRetry={() => void health.refetch()} />;
  else {
    const h = health.data;
    const signals = healthSignals(h);
    const down = signals.some((s) => s.severity === "danger");
    const rows: { label: string; value: string }[] = [
      {
        label: t("ops.health.openTickets"),
        value: h.openTickets === null ? "—" : format.number(h.openTickets),
      },
      {
        label: t("ops.health.overdue"),
        value: h.deliveries ? format.number(h.deliveries.overdueQueued) : "—",
      },
      {
        label: t("ops.dash.flagOverrides"),
        value: flags.data ? format.number(overriddenFlags(flags.data.flags)) : "—",
      },
      { label: t("ops.health.environment"), value: h.environment },
      { label: t("ops.health.checkedAt"), value: format.relative(h.checkedAt) },
    ];
    body = (
      <>
        <p className="flex items-center gap-2 text-sm font-semibold">
          {down ? (
            <CircleExclamation aria-hidden className="size-5 text-danger" />
          ) : signals.length > 0 ? (
            <TriangleExclamation aria-hidden className="size-5 text-warning" />
          ) : (
            <CircleCheck aria-hidden className="size-5 text-success" />
          )}
          {down
            ? t("ops.dash.health.down")
            : signals.length > 0
              ? t("ops.dash.health.degraded")
              : t("ops.health.operational")}
        </p>
        <dl className="grid gap-y-1 text-sm">
          {rows.map((r) => (
            <div
              key={r.label}
              className="flex justify-between gap-3 border-b border-separator py-1"
            >
              <dt className="text-muted">{r.label}</dt>
              <dd className="text-end font-medium tabular-nums">{r.value}</dd>
            </div>
          ))}
        </dl>
        <HealthHistory />
      </>
    );
  }
  return (
    <Section
      actions={
        <Link className="text-sm text-link hover:underline" to="/health">
          {t("ops.dash.openHealth")}
        </Link>
      }
      title={t("ops.dash.health")}
    >
      {body}
    </Section>
  );
}

/*
 * Backlog I3: seven days of the hourly health checks, one square per UTC day. The state is in
 * the icon and the label too, never the colour alone.
 */
function HealthHistory() {
  const { t, format } = useI18n();
  const history = useOperatorHealthHistory(7);
  const now = useNow(history.dataUpdatedAt);
  if (history.isPending) return <Skeleton className="h-10 w-full rounded-md" />;
  if (history.isError || !history.data) return null;
  const days = healthDays(history.data.samples, now, 7);
  if (days.every((d) => d.state === "none"))
    return <p className="pt-2 text-xs text-muted">{t("ops.dash.history.empty")}</p>;
  const bad = days.filter((d) => d.state === "trouble").length;
  return (
    <div className="space-y-1.5 pt-3">
      <p className="flex items-center justify-between gap-2 text-xs text-muted">
        <span>{t("ops.dash.history.title")}</span>
        <span>{t("ops.dash.history.summary", { count: bad })}</span>
      </p>
      <ol aria-label={t("ops.dash.history.list")} className="grid grid-cols-7 gap-1">
        {days.map((d) => {
          const day = format.date(`${d.day}T00:00:00Z`, { weekday: "short", timeZone: "UTC" });
          const label =
            d.state === "ok"
              ? t("ops.dash.history.ok", { day })
              : d.state === "trouble"
                ? t("ops.dash.history.trouble", { day, count: d.troubleHours, hours: d.hours })
                : t("ops.dash.history.none", { day });
          return (
            <li
              key={d.day}
              aria-label={label}
              className="flex flex-col items-center gap-1"
              title={label}
            >
              <span
                className={`flex h-6 w-full items-center justify-center rounded-sm ${
                  d.state === "ok"
                    ? "bg-success-soft text-success-soft-foreground"
                    : d.state === "trouble"
                      ? "bg-warning-soft text-warning-soft-foreground"
                      : "bg-surface-secondary text-muted"
                }`}
              >
                {d.state === "ok" ? (
                  <CircleCheck aria-hidden className="size-3.5" />
                ) : d.state === "trouble" ? (
                  <TriangleExclamation aria-hidden className="size-3.5" />
                ) : null}
              </span>
              <span aria-hidden className="text-[10px] text-muted">
                {day}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ---------------------------------------------------------------- academies by lifecycle / billing */

/*
 * Two breakdowns, never mixed (owner finding 2026-11-11): the lifecycle (setting up → live →
 * suspended / closing) and the billing state with the plans. Each counts every academy once.
 */
function Segments() {
  const { t, format } = useI18n();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  const counts = tenants.data ? stateCounts(tenants.data, byTenant) : null;
  const block = (rows: { name: string; value: number }[], extra?: ReactNode): ReactNode => {
    if (tenants.isPending) return <BlockSkeleton rows={3} />;
    if (tenants.isError) return <BlockError onRetry={() => void tenants.refetch()} />;
    if (tenants.data.length === 0) return <BlockEmpty>{t("ops.dash.noAcademies")}</BlockEmpty>;
    return (
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_12rem]">
        <SegmentChart format={format.number} rows={rows} seriesLabel={t("ops.dash.academies")} />
        <div className="space-y-3 text-sm">
          <dl className="grid gap-y-1">
            {rows.map((r) => (
              <div key={r.name} className="flex justify-between gap-3">
                <dt className="text-muted">{r.name}</dt>
                <dd className="font-medium tabular-nums">{format.number(r.value)}</dd>
              </div>
            ))}
          </dl>
          {extra}
        </div>
      </div>
    );
  };
  const lifecycleRows = counts
    ? [
        ...LIFECYCLES.map((s) => ({ name: t(`ops.lifecycle.${s}`), value: counts.lifecycle[s] })),
        // "Unknown" only when tenancy could not say for some academy.
        ...(counts.lifecycle.unknown > 0
          ? [{ name: t("ops.lifecycle.unknown"), value: counts.lifecycle.unknown }]
          : []),
      ]
    : [];
  const billingRows = counts
    ? [...BILLINGS, "none" as const].map((s) => ({
        name: t(`ops.billing.${s}`),
        value: counts.billing[s],
      }))
    : [];
  const plans = tenants.data ? planCounts(tenants.data) : [];
  return (
    <>
      <Section title={t("ops.dash.byLifecycle")}>{block(lifecycleRows)}</Section>
      <Section title={t("ops.dash.byBilling")}>
        {subs.isError && tenants.data ? (
          <p className="text-xs text-muted">{t("ops.dash.attention.billingMissing")}</p>
        ) : null}
        {block(
          billingRows,
          <dl className="grid gap-y-1 border-t border-separator pt-2">
            {plans.map((p) => (
              <div key={p.plan ?? "none"} className="flex justify-between gap-3">
                <dt className="text-muted">
                  {p.plan && isAcademyPlanId(p.plan)
                    ? ACADEMY_PLANS[p.plan].name
                    : t("ops.dash.noPlan")}
                </dt>
                <dd className="font-medium tabular-nums">{format.number(p.count)}</dd>
              </div>
            ))}
          </dl>,
        )}
      </Section>
    </>
  );
}

/* ---------------------------------------------------------------- growth over time */

/** Sign-ups and billed academies per month, from `GET /support/operator/growth` (counts only). */
function Growth() {
  const { t, format } = useI18n();
  const growth = useOperatorGrowth();
  let body: ReactNode;
  if (growth.isPending) body = <BlockSkeleton rows={4} />;
  else if (growth.isError) body = <BlockError onRetry={() => void growth.refetch()} />;
  else {
    const label = (month: string) =>
      format.date(`${month}-01T00:00:00Z`, { month: "short", year: "2-digit", timeZone: "UTC" });
    const months = growth.data.months;
    const rows = months.map((m) => ({
      label: label(m.month),
      first: m.signups,
      second: m.billingStarted,
    }));
    const last = months[months.length - 1];
    body = months.every((m) => m.signups === 0 && m.billingStarted === 0) ? (
      <BlockEmpty>{t("ops.dash.growthEmpty")}</BlockEmpty>
    ) : (
      <div className="space-y-3">
        <GrowthChart
          firstLabel={t("ops.dash.growth.signups")}
          format={format.number}
          rows={rows}
          secondLabel={t("ops.dash.growth.billing")}
        />
        {last ? (
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t("ops.dash.growth.academiesTotal")}</dt>
              <dd className="font-medium tabular-nums">{format.number(last.academies)}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t("ops.dash.growth.billedTotal")}</dt>
              <dd className="font-medium tabular-nums">{format.number(last.billedTotal)}</dd>
            </div>
          </dl>
        ) : null}
        <p className="text-xs text-muted">{t("ops.dash.growth.note")}</p>
      </div>
    );
  }
  return <Section title={t("ops.dash.growth.title")}>{body}</Section>;
}

/* ---------------------------------------------------------------- usage per academy */

/** The academies with the most athletes, against their plan's limit (counts the API reports). */
function Usage() {
  const { t, format } = useI18n();
  const tenants = useOperatorTenants();
  let body: ReactNode;
  if (tenants.isPending) body = <BlockSkeleton rows={4} />;
  else if (tenants.isError) body = <BlockError onRetry={() => void tenants.refetch()} />;
  else {
    const ranked = usageRanking(tenants.data);
    body =
      ranked.length === 0 ? (
        <BlockEmpty>{t("ops.dash.usageEmpty")}</BlockEmpty>
      ) : (
        <ul className="divide-y divide-separator">
          {ranked.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <Link
                className="min-w-0 truncate font-medium hover:underline"
                to={`/tenants/${r.id}`}
              >
                {r.name}
              </Link>
              <span className="shrink-0 tabular-nums text-muted">
                {format.number(r.athletes)}
                {r.cap === null ? "" : ` / ${format.number(r.cap)}`}
                {r.share !== null && r.share >= 0.9 ? (
                  <Chip className="ms-2" color="warning" size="sm" variant="soft">
                    <Chip.Label>{t("ops.dash.usageNearLimit")}</Chip.Label>
                  </Chip>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      );
  }
  return <Section title={t("ops.dash.usage.title")}>{body}</Section>;
}

/* ---------------------------------------------------------------- open an academy */

function OpenAcademy() {
  const { t } = useI18n();
  const tenants = useOperatorTenants();
  const subs = useOperatorSubscriptions();
  const [search, setSearch] = useState("");
  const byTenant = useMemo(
    () => subscriptionsByTenant(subs.data?.subscriptions ?? []),
    [subs.data],
  );
  const matches = useMemo(
    () =>
      (tenants.data ?? []).filter((a) => search.trim() && matchesAcademy(search, a)).slice(0, 6),
    [tenants.data, search],
  );
  return (
    <Section title={t("ops.dash.openAcademy")}>
      <SearchField fullWidth name="academy" value={search} onChange={setSearch}>
        <Label className="sr-only">{t("ops.tenants.search")}</Label>
        <SearchField.Group>
          <SearchField.SearchIcon />
          <SearchField.Input placeholder={t("ops.tenants.search")} />
          <SearchField.ClearButton />
        </SearchField.Group>
      </SearchField>
      {tenants.isPending ? (
        <BlockSkeleton rows={2} />
      ) : tenants.isError ? (
        <BlockError onRetry={() => void tenants.refetch()} />
      ) : !search.trim() ? (
        <p className="text-sm text-muted">{t("ops.dash.openAcademy.hint")}</p>
      ) : matches.length === 0 ? (
        <BlockEmpty>{t("ops.dash.openAcademy.none")}</BlockEmpty>
      ) : (
        <ul aria-live="polite" className="divide-y divide-separator">
          {matches.map((a) => (
            <li key={a.id}>
              <Link
                className="flex items-center justify-between gap-3 py-2 text-sm hover:text-link"
                to={`/tenants/${a.id}`}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{a.name}</span>
                  <span className="block truncate text-xs text-muted" dir="ltr">
                    {a.slug}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted">
                  <LifecycleChip lifecycle={lifecycleOf(a)} />
                  <BillingLabel billing={billingOf(a, byTenant.get(a.id) ?? null)} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/* ---------------------------------------------------------------- recent operator activity */

function Activity() {
  const { t, format } = useI18n();
  const trail = useOperatorTrail();
  let body: ReactNode;
  if (trail.isPending) body = <BlockSkeleton />;
  else if (trail.isError) body = <BlockError onRetry={() => void trail.refetch()} />;
  else if (trail.data.length === 0) body = <BlockEmpty>{t("ops.trail.empty")}</BlockEmpty>;
  else
    body = (
      <ul className="divide-y divide-separator">
        {recentTrail(trail.data).map((e) => (
          <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
            <code className="text-xs" dir="ltr">
              {e.action}
            </code>
            {e.tenantId ? (
              <Link
                className="min-w-0 truncate text-link hover:underline"
                to={`/tenants/${e.tenantId}`}
              >
                {e.tenantName ?? e.tenantId}
              </Link>
            ) : (
              <span className="text-muted">{t("ops.trail.platform")}</span>
            )}
            <span className="text-muted">{e.operatorName || "—"}</span>
            <time
              className="ms-auto text-xs text-muted"
              dateTime={e.at}
              title={format.dateTime(e.at)}
            >
              {format.relative(e.at)}
            </time>
          </li>
        ))}
      </ul>
    );
  return (
    <Section
      actions={
        <Link className="text-sm text-link hover:underline" to="/trail">
          {t("ops.dash.openTrail")}
        </Link>
      }
      title={t("ops.dash.activity")}
    >
      {body}
    </Section>
  );
}
