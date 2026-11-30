import type {
  OperatorBackgroundJob,
  OperatorChange,
  OperatorDeadLetter,
  OperatorRequestLogEntry,
  OperatorTicket,
} from "@academorix/api";
import {
  useInfiniteOperatorTenantRequests,
  useInfiniteOperatorTickets,
  useOperatorChangeHistory,
  useOperatorJobs,
  useOperatorTenant,
} from "@academorix/api/react";
import { TriangleExclamation } from "@gravity-ui/icons";
import { Button, buttonVariants, Chip, Skeleton } from "@heroui/react";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router";

import { useI18n } from "@/components/i18n/i18n";
import {
  diagnostics,
  diagnosticsText,
  workbenchAttention,
  workbenchLists,
  type Meter,
  type WorkbenchReads,
  type WorkbenchSignal,
} from "@/functions/workbench.function";
import {
  Empty,
  Facts,
  LoadError,
  Loading,
  PageHeader,
  RefreshAction,
  Section,
  StatusNote,
  SummaryTable,
} from "@/components/ui";

/*
 * Workbench (R1-108a, board OpsWorkbench): one academy, read-only, for the operator who has to
 * work out what is wrong there. First what needs attention (the dashboard's account states for
 * this academy, plus its dead letters, failed jobs, open support requests, a meter at its plan
 * limit and open special-category access), then its technical facts: ids, codes, states, usage
 * against limits, flag overrides, open support access, deliveries and background jobs, support
 * requests (codes and app version, never the text), flag changes and the operator trail's codes.
 *
 * Everything comes from reads the console already has: the academy's detail, Jobs and crons, this
 * academy's support requests (all of them, page by page), the requests support opened here during
 * support sessions (the request log, ACA-2445: methods, routes and outcomes; special-category
 * routes show only their service) and the flag Change history, each cut to this academy. A side read
 * that fails (or that this operator's roster does not reach) shows its own retry and leaves the
 * rest of the page standing. Copy diagnostics leaves out every name, address and free text, so
 * it is safe in a ticket; the request log goes in as method, path pattern, outcome and times
 * (lib/workbench.ts, tested).
 */

/** One page of this academy's support requests (the server's limit). */
const TICKET_PAGE = 100;
/** One page of this academy's request log. */
const REQUEST_PAGE = 50;
/** Flag changes shown for one academy. */
const CHANGE_LIMIT = 50;

const METER_LABEL = {
  branches: "ops.tenants.col.branches",
  athletes: "ops.tenants.col.athletes",
  staffLogins: "ops.tenants.col.staffLogins",
} as const satisfies Record<Meter, string>;

export function WorkbenchScreen() {
  const { t, format } = useI18n();
  const { id = "" } = useParams();
  const q = useOperatorTenant(id);
  const jobs = useOperatorJobs();
  const tickets = useInfiniteOperatorTickets({ academy: id, limit: TICKET_PAGE });
  const requests = useInfiniteOperatorTenantRequests({ id, limit: REQUEST_PAGE });
  const changes = useOperatorChangeHistory({ source: "flags", tenantId: id, limit: CHANGE_LIMIT });
  const [copied, setCopied] = useState<"idle" | "done" | "failed">("idle");
  const reads: WorkbenchReads = useMemo(
    () => ({
      jobs: jobs.data ?? null,
      tickets: tickets.data ? tickets.data.pages.flatMap((p) => p.items) : null,
      changes: changes.data?.entries ?? null,
      requests: requests.data ? requests.data.pages.flatMap((p) => p.entries) : null,
    }),
    [jobs.data, tickets.data, changes.data, requests.data],
  );
  // "Now" is the newest read's time: days left are counted as of what the page shows.
  const now = Math.max(
    q.dataUpdatedAt,
    jobs.dataUpdatedAt,
    tickets.dataUpdatedAt,
    changes.dataUpdatedAt,
  );

  if (q.isPending) return <Loading />;
  if (q.isError) return <LoadError onRetry={() => void q.refetch()} />;
  const d = diagnostics(q.data, reads, now);
  const lists = workbenchLists(q.data, reads);
  const signals = workbenchAttention(q.data, reads, now);
  const sidePending = jobs.isPending || tickets.isPending || changes.isPending;

  const code = (v: string | number | boolean | null | undefined) => (
    <code dir="ltr">{v === null || v === undefined ? "—" : String(v)}</code>
  );
  const date = (iso: string | null) => (iso ? format.dateTime(iso) : "—");
  const ratio = (used: number | null, limit: number | null) =>
    `${used === null ? "—" : format.number(used)} / ${
      limit === null ? t("ops.detail.unlimited") : format.number(limit)
    }`;

  const refreshAll = () => {
    void q.refetch();
    void jobs.refetch();
    void tickets.refetch();
    void requests.refetch();
    void changes.refetch();
  };
  const copy = () => {
    void navigator.clipboard.writeText(diagnosticsText(q.data, reads, now)).then(
      () => setCopied("done"),
      () => setCopied("failed"),
    );
  };

  const signalText = (s: WorkbenchSignal): string => {
    switch (s.kind) {
      case "dead_letters":
        return t("ops.workbench.attn.deadLetters", { count: s.count ?? 0 });
      case "failed_jobs":
        return t("ops.workbench.attn.failedJobs", { count: s.count ?? 0 });
      case "open_tickets":
        return t("ops.workbench.attn.openTickets", { count: s.count ?? 0 });
      case "special_access":
        return t("ops.workbench.attn.specialAccess", { count: s.count ?? 0 });
      case "at_limit":
        return t("ops.workbench.attn.atLimit", { meter: t(METER_LABEL[s.meter ?? "branches"]) });
      case "no_safeguarding_lead":
        return t("ops.dash.attn.noSafeguardingLead");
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
        return t("ops.dash.attn.stuckSetup", { days: s.days ?? 0 });
      case "trial_ended":
        return t("ops.dash.attn.trialEnded", { days: Math.abs(s.days ?? 0) });
      case "trial_ending":
        return t("ops.dash.attn.trialEnding", { days: s.days ?? 0 });
    }
  };
  /** Where an operator goes next for a signal; null = it is on this page already. */
  const signalLink = (s: WorkbenchSignal): string | null => {
    switch (s.kind) {
      case "dead_letters":
      case "failed_jobs":
        return "/jobs";
      case "open_tickets":
        return "/tickets";
      case "at_limit":
      case "special_access":
        return null;
      default:
        return `/tenants/${id}`;
    }
  };

  const deadColumns = [
    {
      id: "failed",
      header: t("ops.jobs.col.failedAt"),
      cell: (x: OperatorDeadLetter) => date(x.failedAt),
    },
    {
      id: "channel",
      header: t("ops.jobs.col.channel"),
      cell: (x: OperatorDeadLetter) => code(x.channel),
    },
    { id: "kind", header: t("ops.jobs.col.kind"), cell: (x: OperatorDeadLetter) => code(x.kind) },
    {
      id: "attempts",
      header: t("ops.jobs.col.attempts"),
      align: "end" as const,
      cell: (x: OperatorDeadLetter) => format.number(x.attempts),
    },
    {
      id: "error",
      header: t("ops.jobs.col.error"),
      cell: (x: OperatorDeadLetter) => errText(x.error),
    },
  ];
  const jobColumns = [
    {
      id: "updated",
      header: t("ops.jobs.col.updatedAt"),
      cell: (j: OperatorBackgroundJob) => date(j.updatedAt),
    },
    {
      id: "kind",
      header: t("ops.jobs.col.kind"),
      cell: (j: OperatorBackgroundJob) => code(j.kind),
    },
    {
      id: "status",
      header: t("ops.jobs.col.status"),
      cell: (j: OperatorBackgroundJob) => (
        <span className={j.status === "failed" ? "font-medium text-danger" : undefined}>
          {t(`ops.jobs.status.${j.status}`)}
        </span>
      ),
    },
    {
      id: "progress",
      header: t("ops.jobs.col.progress"),
      cell: (j: OperatorBackgroundJob) =>
        `${format.number(j.done)} / ${j.total === null ? "—" : format.number(j.total)}`,
    },
    {
      id: "error",
      header: t("ops.jobs.col.error"),
      cell: (j: OperatorBackgroundJob) => errText(j.error),
    },
  ];
  const ticketColumns = [
    {
      id: "request",
      header: t("ops.tickets.col.request"),
      cell: (x: OperatorTicket) => (
        <Link className="font-medium text-link hover:underline" dir="ltr" to={`/tickets/${x.id}`}>
          {x.id}
        </Link>
      ),
    },
    {
      id: "status",
      header: t("ops.tickets.col.status"),
      cell: (x: OperatorTicket) => t(`ops.tickets.status.${x.status}`),
    },
    {
      id: "category",
      header: t("ops.tickets.col.category"),
      cell: (x: OperatorTicket) => code(x.category),
    },
    {
      id: "surface",
      header: t("ops.workbench.col.surface"),
      cell: (x: OperatorTicket) => code(x.surface),
    },
    {
      id: "version",
      header: t("ops.workbench.col.appVersion"),
      cell: (x: OperatorTicket) => code(x.appVersion),
    },
    {
      id: "locale",
      header: t("ops.workbench.col.locale"),
      cell: (x: OperatorTicket) => code(x.locale),
    },
    {
      id: "updated",
      header: t("ops.tickets.col.updated"),
      cell: (x: OperatorTicket) => date(x.updatedAt),
    },
  ];
  const requestColumns = [
    { id: "at", header: t("ops.workbench.when"), cell: (r: OperatorRequestLogEntry) => date(r.at) },
    {
      id: "method",
      header: t("ops.workbench.col.method"),
      cell: (r: OperatorRequestLogEntry) => code(r.method),
    },
    {
      id: "service",
      header: t("ops.workbench.col.service"),
      cell: (r: OperatorRequestLogEntry) => code(r.service),
    },
    {
      id: "route",
      header: t("ops.workbench.col.route"),
      cell: (r: OperatorRequestLogEntry) => (
        <span className="inline-flex flex-wrap items-center gap-1">
          <span className="block max-w-[320px] truncate" dir="ltr" title={r.route}>
            <code>{r.route}</code>
          </span>
          {r.redacted ? (
            <Chip size="sm" variant="soft">
              {t("ops.workbench.redacted")}
            </Chip>
          ) : null}
        </span>
      ),
    },
    {
      id: "outcome",
      header: t("ops.workbench.col.outcome"),
      cell: (r: OperatorRequestLogEntry) =>
        r.outcome === null ? (
          <span className="text-muted">{t("ops.workbench.running")}</span>
        ) : (
          <code className={r.outcome === "ok" ? undefined : "text-danger"} dir="ltr">
            {r.outcome}
          </code>
        ),
    },
    {
      id: "duration",
      header: t("ops.workbench.col.duration"),
      align: "end" as const,
      cell: (r: OperatorRequestLogEntry) =>
        r.endedAt
          ? t("ops.workbench.durationMs", {
              ms: Math.max(0, Date.parse(r.endedAt) - Date.parse(r.at)),
            })
          : "—",
    },
    {
      id: "session",
      header: t("ops.workbench.col.session"),
      cell: (r: OperatorRequestLogEntry) => code(r.sessionId),
    },
  ];
  const requestRows = reads.requests ?? null;
  const changeColumns = [
    { id: "at", header: t("ops.workbench.when"), cell: (c: OperatorChange) => date(c.at) },
    { id: "key", header: t("ops.workbench.col.key"), cell: (c: OperatorChange) => code(c.key) },
    {
      id: "before",
      header: t("ops.history.col.before"),
      cell: (c: OperatorChange) => code(c.before),
    },
    { id: "after", header: t("ops.history.col.after"), cell: (c: OperatorChange) => code(c.after) },
    { id: "actor", header: t("ops.history.col.actor"), cell: (c: OperatorChange) => c.actorName },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <RefreshAction
              isPending={
                q.isFetching ||
                jobs.isFetching ||
                tickets.isFetching ||
                requests.isFetching ||
                changes.isFetching
              }
              onRefresh={refreshAll}
            />
            <Button size="sm" variant="secondary" onPress={copy}>
              {t("ops.workbench.copy")}
            </Button>
            <Link
              className={buttonVariants({ variant: "secondary", size: "sm" })}
              to={`/tenants/${id}`}
            >
              {t("ops.workbench.back")}
            </Link>
          </>
        }
        description={t("ops.workbench.note")}
        title={t("ops.workbench.title", { slug: d.academy.slug })}
      />
      {copied === "done" ? <StatusNote status="success" title={t("ops.workbench.copied")} /> : null}
      {copied === "failed" ? (
        <StatusNote status="danger" title={t("ops.workbench.copyFailed")} />
      ) : null}

      <Section title={t("ops.workbench.attention")}>
        {signals.length === 0 && sidePending ? (
          <Block />
        ) : signals.length === 0 ? (
          <Empty announce={false} icon="ok" size="sm">
            {t("ops.workbench.attentionEmpty")}
          </Empty>
        ) : (
          <ul className="divide-y divide-separator">
            {signals.map((s) => {
              const to = signalLink(s);
              return (
                <li key={s.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                  <Severity level={s.severity} />
                  {to ? (
                    <Link className="min-w-0 flex-1 text-link hover:underline" to={to}>
                      {signalText(s)}
                    </Link>
                  ) : (
                    <span className="min-w-0 flex-1">{signalText(s)}</span>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {jobs.isError || tickets.isError ? (
          <p className="text-xs text-muted">{t("ops.workbench.attentionPartial")}</p>
        ) : null}
      </Section>

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title={t("ops.workbench.identity")}>
          <Facts
            items={[
              { label: t("ops.workbench.id"), value: code(d.academy.id) },
              { label: t("ops.tenants.col.slug"), value: code(d.academy.slug) },
              { label: t("ops.workbench.status"), value: code(d.academy.status) },
              { label: t("ops.tenants.col.plan"), value: code(d.academy.plan) },
              { label: t("ops.workbench.planStatus"), value: code(d.academy.planStatus) },
              { label: t("ops.workbench.region"), value: code(d.academy.dataRegion) },
              { label: t("ops.tenants.col.country"), value: code(d.academy.country) },
              { label: t("ops.tenants.col.created"), value: date(d.academy.createdAt) },
              { label: t("ops.workbench.liveAt"), value: date(d.academy.liveAt) },
            ]}
          />
        </Section>
        <Section title={t("ops.workbench.usage")}>
          <Facts
            items={[
              {
                label: t("ops.tenants.col.branches"),
                value: ratio(d.usage.branches, d.limits.branches),
              },
              {
                label: t("ops.tenants.col.athletes"),
                value: ratio(d.usage.athletes, d.limits.athletes),
              },
              {
                label: t("ops.tenants.col.staffLogins"),
                value: ratio(d.usage.staffLogins, d.limits.staffLogins),
              },
            ]}
          />
        </Section>
        <Section title={t("ops.workbench.flags")}>
          {d.flags.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noFlags")}</p>
          ) : (
            <Facts items={d.flags.map((f) => ({ label: f.key, value: code(f.value) }))} />
          )}
        </Section>
        <Section title={t("ops.workbench.grants")}>
          {d.grants.length === 0 ? (
            <p className="text-sm text-muted">{t("ops.detail.noGrants")}</p>
          ) : (
            <Facts
              items={d.grants.map((g) => ({
                label: g.id,
                value: `${g.scope}${g.special ? ` · ${t("ops.workbench.special")}` : ""} · ${date(g.expiresAt)}`,
              }))}
            />
          )}
        </Section>
      </div>

      <Section
        actions={
          <Link className="text-sm text-link hover:underline" to="/jobs">
            {t("ops.workbench.openJobs")}
          </Link>
        }
        title={t("ops.workbench.events")}
      >
        {jobs.isPending ? (
          <Block />
        ) : jobs.isError ? (
          <LoadError size="sm" onRetry={() => void jobs.refetch()} />
        ) : (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold">{t("ops.jobs.dead")}</h3>
            {lists.deadLetters === null ? (
              <p className="text-sm text-muted">{t("ops.jobs.unavailable")}</p>
            ) : lists.deadLetters.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.jobs.deadEmpty")}</p>
            ) : (
              <SummaryTable
                caption={t("ops.jobs.dead")}
                columns={deadColumns}
                getRowId={(x) => x.id}
                rows={lists.deadLetters}
              />
            )}
            <h3 className="text-sm font-semibold">{t("ops.jobs.jobs")}</h3>
            {lists.jobs === null ? (
              <p className="text-sm text-muted">{t("ops.jobs.unavailable")}</p>
            ) : lists.jobs.length === 0 ? (
              <p className="text-sm text-muted">{t("ops.jobs.jobsEmpty")}</p>
            ) : (
              <SummaryTable
                caption={t("ops.jobs.jobs")}
                columns={jobColumns}
                getRowId={(j) => j.id}
                rows={lists.jobs}
              />
            )}
          </div>
        )}
      </Section>

      <Section title={t("ops.workbench.tickets")}>
        <p className="text-xs text-muted">{t("ops.workbench.ticketsNote")}</p>
        {tickets.isPending ? (
          <Block />
        ) : tickets.isError || lists.tickets === null ? (
          <LoadError size="sm" onRetry={() => void tickets.refetch()} />
        ) : lists.tickets.length === 0 ? (
          <p className="text-sm text-muted">{t("ops.workbench.ticketsEmpty")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.workbench.tickets")}
            columns={ticketColumns}
            getRowId={(x) => x.id}
            minWidth={720}
            rows={lists.tickets}
          />
        )}
        {tickets.hasNextPage ? (
          <MoreButton
            isPending={tickets.isFetchingNextPage}
            onPress={() => void tickets.fetchNextPage()}
          />
        ) : null}
      </Section>

      <Section title={t("ops.workbench.requests")}>
        <p className="text-xs text-muted">{t("ops.workbench.requestsNote")}</p>
        {requests.isPending ? (
          <Block />
        ) : requests.isError || requestRows === null ? (
          <LoadError size="sm" onRetry={() => void requests.refetch()} />
        ) : requestRows.length === 0 ? (
          <p className="text-sm text-muted">{t("ops.workbench.requestsEmpty")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.workbench.requests")}
            columns={requestColumns}
            getRowId={(r) => r.id}
            minWidth={820}
            rows={requestRows}
          />
        )}
        {requests.hasNextPage ? (
          <MoreButton
            isPending={requests.isFetchingNextPage}
            onPress={() => void requests.fetchNextPage()}
          />
        ) : null}
      </Section>

      <Section
        actions={
          <Link
            className="text-sm text-link hover:underline"
            to={`/history?source=flags&academy=${encodeURIComponent(id)}`}
          >
            {t("ops.workbench.openHistory")}
          </Link>
        }
        title={t("ops.workbench.changes")}
      >
        {changes.isPending ? (
          <Block />
        ) : changes.isError || lists.changes === null ? (
          <LoadError size="sm" onRetry={() => void changes.refetch()} />
        ) : lists.changes.length === 0 ? (
          <p className="text-sm text-muted">{t("ops.workbench.changesEmpty")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.workbench.changes")}
            columns={changeColumns}
            getRowId={(c) => c.id}
            rows={lists.changes}
          />
        )}
      </Section>

      <Section title={t("ops.workbench.trail")}>
        {d.trail.length === 0 ? (
          <p className="text-sm text-muted">{t("ops.workbench.noTrail")}</p>
        ) : (
          <SummaryTable
            caption={t("ops.workbench.trail")}
            columns={[
              { id: "at", header: t("ops.workbench.when"), cell: (e) => date(e.at) },
              { id: "kind", header: t("ops.workbench.kind"), cell: (e) => code(e.kind) },
              { id: "action", header: t("ops.workbench.action"), cell: (e) => code(e.action) },
            ]}
            getRowId={(e) => String(e.n)}
            rows={d.trail.map((e, n) => ({ ...e, n }))}
          />
        )}
      </Section>
    </div>
  );
}

/** A provider or job error, already redacted by the server: one line, the full text on hover. */
function errText(e: string | null): ReactNode {
  return e ? (
    <span className="block max-w-[320px] truncate text-muted" dir="ltr" title={e}>
      {e}
    </span>
  ) : (
    "—"
  );
}

function MoreButton({ isPending, onPress }: { isPending: boolean; onPress: () => void }) {
  const { t } = useI18n();
  return (
    <Button isPending={isPending} size="sm" variant="secondary" onPress={onPress}>
      {t("ops.workbench.loadMore")}
    </Button>
  );
}

function Block() {
  const { t } = useI18n();
  return (
    <div aria-busy="true" aria-label={t("ops.state.loading")} className="space-y-3" role="status">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-9 w-full" />
      ))}
    </div>
  );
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
