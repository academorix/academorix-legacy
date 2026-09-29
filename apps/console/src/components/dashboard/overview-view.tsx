import { useOverview } from "./refine";
import { formatMoney } from "@academorix/domain";
import { Table } from "@heroui/react";
import { Link } from "react-router";

import { useIsTeamScoped } from "@/lib/access";

import { SummariseChip, useAssistantContext } from "./assistant";
import { AttendanceTrend, RevenueChart, SportBreakdown } from "./charts";
import { CoachDashboard } from "./coach-dashboard";
import { EventRow } from "./event-row";
import { formatDate, formatWeekday, percent } from "./format";
import { useReportsCan } from "./reports/kit";
import { OwnerKpis } from "./reports/owner-kpis";
import { InvoiceChip } from "./status";
import {
  EmptyNote,
  ErrorNote,
  PageHeader,
  Panel,
  RowsSkeleton,
  StatTile,
  StatTileSkeleton,
} from "./ui";

/** The dashboard home: the coach's own dashboard for a coach, else the academy overview. */
export function OverviewView() {
  return useIsTeamScoped() ? <CoachDashboard /> : <AcademyOverview />;
}

function AcademyOverview() {
  const q = useOverview();
  useAssistantContext({ kind: "dashboard", recordId: null, label: "Academy overview" });
  // With reports access the linked KPI row above carries attendance, collections and
  // arrears (from the ledger) — don't show a second, differently-derived copy here.
  const linked = useReportsCan().view;
  const today = formatWeekday(new Date());

  return (
    <div className="space-y-6">
      <PageHeader
        actions={
          <>
            <SummariseChip prompt="Summarise this week at the academy" />
            <Link className="type-small text-link underline-offset-4 hover:underline" to="/reports">
              Reports &amp; exports
            </Link>
          </>
        }
        description={today}
        title="Overview"
      />
      <OwnerKpis />

      {q.isError ? (
        <Panel title="Academy at a glance">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </Panel>
      ) : (
        <>
          <section
            aria-label="Key figures"
            className={
              linked
                ? "grid grid-cols-2 gap-3 md:grid-cols-5"
                : "grid grid-cols-2 gap-3 md:grid-cols-4"
            }
          >
            {!q.data ? (
              Array.from({ length: linked ? 5 : 8 }, (_, i) => <StatTileSkeleton key={i} />)
            ) : (
              <>
                <StatTile label="Active athletes" value={q.data.kpis.activeAthletes} />
                <StatTile label="Active teams" value={q.data.kpis.activeTeams} />
                {linked ? null : (
                  <>
                    <StatTile
                      detail="Confirmed registers"
                      label="Attendance · 30 days"
                      value={percent(q.data.kpis.attendanceRate30d)}
                    />
                    <StatTile
                      label="Collected this month"
                      value={formatMoney(q.data.kpis.collectedThisMonth)}
                    />
                  </>
                )}
                <StatTile
                  detail={
                    q.data.kpis.overdueCount
                      ? `${q.data.kpis.overdueCount} invoice${q.data.kpis.overdueCount === 1 ? "" : "s"} overdue`
                      : "Nothing overdue"
                  }
                  label="Outstanding"
                  tone={q.data.kpis.overdueCount ? "danger" : undefined}
                  value={formatMoney(q.data.kpis.outstanding)}
                />
                {linked ? null : (
                  <StatTile
                    detail={q.data.kpis.overdueCount ? "Chase from Finance" : undefined}
                    label="Overdue invoices"
                    tone={q.data.kpis.overdueCount ? "danger" : undefined}
                    value={q.data.kpis.overdueCount}
                  />
                )}
                <StatTile
                  detail="Next 7 days"
                  label="Pending RSVPs"
                  value={q.data.kpis.pendingRsvps}
                />
                <StatTile
                  detail="On a trial membership"
                  label="Trialists"
                  value={q.data.kpis.trialists}
                />
              </>
            )}
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel
              className="lg:col-span-2"
              description="Present or late, over confirmed registers"
              title="Attendance · 8 weeks"
            >
              {!q.data ? (
                <RowsSkeleton rows={4} />
              ) : (
                <AttendanceTrend data={q.data.attendanceByWeek} />
              )}
            </Panel>
            <Panel description="Active enrolments per sport" title="Athletes by sport">
              {!q.data ? (
                <RowsSkeleton rows={4} />
              ) : q.data.athletesBySport.length ? (
                <SportBreakdown data={q.data.athletesBySport} />
              ) : (
                <EmptyNote title="No enrolments yet" />
              )}
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel
              className="lg:col-span-2"
              description="Last 6 months"
              title="Revenue · collected vs invoiced"
            >
              {!q.data ? <RowsSkeleton rows={4} /> : <RevenueChart data={q.data.revenueByMonth} />}
            </Panel>
            <Panel
              action={
                <Link
                  className="type-small text-link underline-offset-4 hover:underline"
                  to="/schedule"
                >
                  Schedule
                </Link>
              }
              bodyClassName="pb-2"
              title="Today"
            >
              {!q.data ? (
                <RowsSkeleton rows={3} />
              ) : q.data.today.length ? (
                <div className="divide-y divide-separator">
                  {[...q.data.today]
                    .sort((a, b) => a.event.startsAt.localeCompare(b.event.startsAt))
                    .map((e) => (
                      <EventRow key={e.event.id} compact item={e} />
                    ))}
                </div>
              ) : (
                <EmptyNote illustration="empty-schedule" title="No sessions today" />
              )}
            </Panel>
          </div>

          <Panel
            action={
              <Link
                className="type-small text-link underline-offset-4 hover:underline"
                to="/finance"
              >
                All invoices
              </Link>
            }
            bodyClassName="px-0 pb-0"
            title="Recent payments"
          >
            {!q.data ? (
              <div className="px-4 pb-4">
                <RowsSkeleton rows={4} />
              </div>
            ) : q.data.recentPayments.length === 0 ? (
              <EmptyNote illustration="payment" title="No payments yet" />
            ) : (
              <Table variant="secondary">
                <Table.ScrollContainer>
                  <Table.Content aria-label="Recent payments" className="min-w-[560px]">
                    <Table.Header>
                      <Table.Column isRowHeader>Invoice</Table.Column>
                      <Table.Column>Athlete</Table.Column>
                      <Table.Column>Paid by</Table.Column>
                      <Table.Column>Paid on</Table.Column>
                      <Table.Column className="text-end">Amount</Table.Column>
                      <Table.Column>Status</Table.Column>
                    </Table.Header>
                    <Table.Body>
                      {q.data.recentPayments.map((p) => (
                        <Table.Row key={p.id} id={p.id}>
                          <Table.Cell className="type-data whitespace-nowrap">
                            {p.number}
                          </Table.Cell>
                          <Table.Cell>{p.athleteName}</Table.Cell>
                          <Table.Cell>{p.payerName}</Table.Cell>
                          <Table.Cell className="type-data">
                            {p.paidOn ? formatDate(p.paidOn) : "—"}
                          </Table.Cell>
                          <Table.Cell className="type-data text-end">
                            {formatMoney(p.total)}
                          </Table.Cell>
                          <Table.Cell>
                            <InvoiceChip status={p.status} />
                          </Table.Cell>
                        </Table.Row>
                      ))}
                    </Table.Body>
                  </Table.Content>
                </Table.ScrollContainer>
              </Table>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}
