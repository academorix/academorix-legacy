import { EmptyState } from "@/components/platform/empty-state";
import { formatWeekday } from "../format";
import { notify } from "@/components/platform/notify";
import type { ArrivalRow, ReceptionSession, WalkInMatch } from "@academorix/api";
import {
  useDeskBranch,
  useDeskCheckIn,
  useKioskAutoSignOutMinutes,
  useReceptionBoard,
  useWalkInLookup,
} from "@academorix/api/react";
import { useActiveScope } from "@academorix/tenancy";
import type { Id, SessionPhase } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import {
  Calendar,
  CircleCheck,
  CreditCard,
  Display,
  PersonPlus,
  ShieldCheck,
  ShieldExclamation,
  Ticket,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useState } from "react";
import { useNavigate } from "react-router";
import {
  ActionButton,
  AttentionChip,
  Notice,
  placeActions,
  useActionRunner,
  type ActionDef,
} from "@/components/platform";
import {
  bulkCheckIn,
  checkInCost,
  filterSessions,
  foundCount,
  pickupNeedsAttention,
  pickupStance,
  rowPlan,
  waitingForPickup,
} from "./desk-board-model";
import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { errorText, NoAccess } from "../commerce/kit";
import { ModuleChip } from "../crud";
import { PageShell } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { DeskBranchSelect, DeskIdleNotice } from "./desk-settings";
import { ArrivalPill, timeOf, useBoardAccess, useDeskCan } from "./kit";
import { TillPanel } from "./till-panel";
import { useConsoleSession } from "@/components/console-session/console-session";
import { useDeskIdleSignOut } from "@/functions/desk-idle.function";
import { isDesktop, openKiosk, openScheduleWindow } from "@/functions/desktop.function";
import { useT } from "@/components/i18n/i18n";
import { stationOwner } from "@/functions/kiosk-lock.function";
import { PickupSheet, type PickupTarget } from "./pickup-sheet";

/*
 * /front-desk — Reception. Today's board: every session's arrivals on guardian safety's
 * timeline (the desk records Arrived / Checked in; coaches start and end sessions), pickup
 * at the desk under the same pickup rules as the gate, walk-in lookup across athletes and
 * guardians, and quick actions that hand off to the owning module (commerce for payment,
 * CRM for leads and trials). Visitors and day passes live on their own page.
 */

const PHASE_ORDER: readonly SessionPhase[] = ["arriving", "live", "upcoming", "finished"];
export function ReceptionView() {
  const t = useT();
  const allowed = useBoardAccess();
  const navigate = useNavigate();
  // The press that opens the station is recorded for this member in this academy (lib/kiosk-lock.ts).
  const owner = stationOwner(useConsoleSession().me);
  // The desk opens on the member's default branch (spec 057 V.28); the picker saves a change.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed.can);
  const board = useReceptionBoard(undefined, allowed.can && desk.ready, desk.branchId);
  // An unused desk signs out after the academy's (or this branch's) kiosk time.
  const idleMinutes = useKioskAutoSignOutMinutes(desk.branchId, allowed.desk);
  const idle = useDeskIdleSignOut(idleMinutes, allowed.desk);
  const [q, setQ] = useState("");
  // The check-in station and the schedule are windows of their own (desktop) or a page / tab (browser).
  const openWindow = (open: () => Promise<void>) =>
    void open().catch(() => notify.danger(t("console.kiosk.station.openFailed")));

  if (!allowed.can)
    return (
      <PageShell title={t("console.rest.reception.title")} variant="list">
        <NoAccess what="the front desk" />
      </PageShell>
    );

  const b = board.data;
  const sessions = (b?.sessions ?? []).filter((s) => !s.cancelled);

  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M9" status="live" />
          <DeskBranchSelect desk={desk} />
          {/* Browser-only for launch: the desktop shell does not confine the station yet. */}
          {allowed.desk && !isDesktop() ? (
            <Button
              variant="secondary"
              onPress={() =>
                openWindow(() => openKiosk((path, options) => void navigate(path, options), owner))
              }
            >
              <Display aria-hidden className="size-4" />
              {t("console.kiosk.reception.open")}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            onPress={() => openWindow(() => openScheduleWindow((path) => void navigate(path)))}
          >
            <Calendar aria-hidden className="size-4" />
            {t("console.kiosk.reception.openSchedule")}
          </Button>
          {b?.can.visitors ? (
            <Button
              variant="secondary"
              onPress={() => void navigate("/front-desk/visitors/day-pass")}
            >
              <Ticket aria-hidden className="size-4" />
              {t("console.rest.reception.sellDayPass")}
            </Button>
          ) : null}
          {b?.can.visitors ? (
            <Button variant="primary" onPress={() => void navigate("/front-desk/visitors/new")}>
              <PersonPlus aria-hidden className="size-4" />
              {t("console.rest.reception.logVisitor")}
            </Button>
          ) : null}
        </>
      }
      description={
        b
          ? `${formatWeekday(new Date(`${b.date}T12:00:00`))} · ${t("console.rest.reception.sessions", { count: sessions.length })}`
          : t("console.rest.reception.description")
      }
      search={
        allowed.desk
          ? {
              value: q,
              onChange: setQ,
              label: t("console.rest.reception.findWalkIn"),
              placeholder: t("console.rest.reception.findWalkInPlaceholder"),
            }
          : undefined
      }
      title={t("console.rest.reception.title")}
      variant="list"
    >
      <div className="space-y-6">
        <DeskIdleNotice idle={idle} minutes={idleMinutes} />
        {b ? (
          <KpiStrip label={t("console.rest.reception.glance")}>
            <MetricKpi label={t("console.rest.reception.expected")} value={b.totals.expected} />
            <MetricKpi label={t("console.rest.frontDesk.onSite")} value={b.totals.here} />
            <MetricKpi label={t("console.rest.reception.pickedUp")} value={b.totals.pickedUp} />
            <MetricKpi
              detail={
                b.visitorAlerts
                  ? t("console.rest.reception.visitorAlerts", { count: b.visitorAlerts })
                  : undefined
              }
              href={allowed.desk ? "/front-desk/visitors" : undefined}
              label={t("console.rest.reception.visitorsOnSite")}
              tone={b.visitorAlerts ? "danger" : undefined}
              value={allowed.desk ? b.visitorsOnSite : null}
            />
            <MetricKpi
              href={b.can.approvals ? "/front-desk/approvals" : undefined}
              label={t("console.rest.reception.approvalsWaiting")}
              value={b.can.approvals ? b.approvalsWaiting : null}
            />
          </KpiStrip>
        ) : (
          <KpiStripSkeleton count={5} label={t("console.rest.reception.glance")} />
        )}

        <TillPanel />

        <ArrivalsBoard board={board} q={q} />
      </div>
    </PageShell>
  );
}

// --- today's sessions board (shared with /attendance/check-in) ---------------------------------

/** Today's sessions by phase with walk-in lookup and desk pickup. Shared by Reception and Attendance › Check-in. */
export function ArrivalsBoard({
  board,
  q,
}: {
  board: ReturnType<typeof useReceptionBoard>;
  q: string;
}) {
  const t = useT();
  const [pickupFor, setPickupFor] = useState<PickupTarget | null>(null);
  const b = board.data;
  // A search narrows the board at once (names, team, session); the lookup below reaches
  // people who are not on today's board.
  const searching = q.trim().length > 0;
  const narrowed = filterSessions(b?.sessions ?? [], q);
  const sessions = narrowed.filter((s) => !s.cancelled);
  const cancelled = narrowed.filter((s) => s.cancelled);
  return (
    <>
      {searching && b ? (
        <p aria-live="polite" className="type-small text-muted" role="status">
          {t("console.frontDesk.board.found", { count: foundCount(sessions) })}
        </p>
      ) : null}
      {q.trim().length >= 2 ? (
        <WalkIns
          canCheckIn={!!b?.can.checkIn}
          canPay={!!b?.can.takePayment}
          q={q}
          sessions={b?.sessions ?? []}
        />
      ) : null}

      {board.isError ? (
        <ErrorNote error={board.error} onRetry={() => void board.refetch()} />
      ) : null}
      {!b && board.isPending ? (
        <RowsSkeleton label={t("console.rest.reception.loadingSessions")} />
      ) : null}
      {b && sessions.length === 0 && !searching ? (
        <Panel title={t("console.rest.reception.sessionsTitle")}>
          <EmptyState
            illustration="empty-schedule"
            title={t("console.rest.reception.noSessions")}
            why={t("console.rest.reception.noSessionsHint")}
          />
        </Panel>
      ) : null}

      {PHASE_ORDER.map((phase) => {
        const list = sessions.filter((s) => s.phase === phase);
        if (!list.length) return null;
        return (
          <section key={phase} aria-labelledby={`phase-${phase}`} className="space-y-3">
            <h2 className="type-label text-muted" id={`phase-${phase}`}>
              {t(`console.rest.reception.phase.${phase}`)}
            </h2>
            <div className="grid gap-4 xl:grid-cols-2">
              {list.map((s) => (
                <SessionCard
                  key={s.eventId}
                  s={s}
                  onPickup={(row) => setPickupFor({ session: s, row })}
                />
              ))}
            </div>
          </section>
        );
      })}
      {cancelled.length ? (
        <p className="type-small text-muted">
          {t("console.rest.reception.cancelledToday")}{" "}
          {cancelled.map((s) => `${s.title} (${timeOf(s.startsAt)})`).join(" · ")}
        </p>
      ) : null}
      <PickupSheet target={pickupFor} onClose={() => setPickupFor(null)} />
    </>
  );
}

// --- a session card -----------------------------------------------------------------------------

function SessionCard({
  s,
  onPickup,
}: {
  s: ReceptionSession;
  onPickup: (row: ArrivalRow | null) => void;
}) {
  const t = useT();
  const checkIn = useDeskCheckIn({ networkMode: "always" });
  const mark = async (ids: readonly string[], stage: "arrived" | "checked_in") => {
    try {
      await checkIn.mutateAsync({ eventId: s.eventId, athleteIds: ids as Id<"athlete">[], stage });
      notify.success(
        stage === "arrived"
          ? t("console.rest.reception.markedArrived")
          : t("console.rest.reception.checkedIn"),
        {
          description: `${t("console.rest.reception.athletes", { count: ids.length })} · ${s.title}`,
        },
      );
    } catch (e) {
      notify.danger(t("console.rest.reception.checkInFailed"), { description: errorText(e) });
    }
  };
  const plan = bulkCheckIn(s.arrivals);
  const target = s.arrivals.filter((a) => plan.ids.includes(a.athleteId));
  const waitingPickup = waitingForPickup(s.arrivals);
  // The action system: one athlete is free; a group is confirmed in place and names how many.
  const runner = useActionRunner();
  const defs: ActionDef<ArrivalRow>[] = [
    {
      id: "check-in-all",
      label:
        plan.basis === "arrived"
          ? t("console.rest.reception.checkInArrived", { count: target.length })
          : t("console.rest.reception.checkInAll"),
      icon: <CircleCheck aria-hidden className="size-4" />,
      needs: "many",
      cost: checkInCost(target.length),
      spots: ["bulk"],
      allowed: s.canCheckIn,
      subject: () => s.title,
      run: async (rows) => {
        await checkIn.mutateAsync({
          eventId: s.eventId,
          athleteIds: rows.map((a) => a.athleteId),
          stage: "checked_in",
        });
        notify.success(t("console.rest.reception.checkedIn"), {
          description: `${t("console.rest.reception.athletes", { count: rows.length })} · ${s.title}`,
        });
      },
    },
  ];
  const placed = placeActions(defs, "bulk", target)[0];

  return (
    <Panel
      action={
        placed ? (
          <ActionButton
            placed={placed}
            records={target}
            runner={runner}
            size="sm"
            spot="bulk"
            variant="secondary"
          />
        ) : null
      }
      description={`${timeOf(s.startsAt)}–${timeOf(s.endsAt)} · ${s.venue} · ${s.branchName}`}
      title={`${s.title} · ${s.teamName}`}
    >
      {waitingPickup > 0 ? (
        <Notice
          className="mb-3"
          icon={ShieldExclamation}
          kind="warning"
          title={t("console.frontDesk.pickup.waitingTitle", { count: waitingPickup })}
        >
          {t("console.frontDesk.pickup.waitingBody")}
        </Notice>
      ) : null}
      <p className="type-small mb-2 text-muted tabular-nums">
        {t("console.rest.reception.counts", {
          here: s.counts.here,
          expected: s.counts.expected,
          notComing: s.counts.notComing,
          pickedUp: s.counts.pickedUp,
        })}
      </p>
      <ul
        className="divide-y divide-separator"
        aria-label={t("console.rest.reception.arrivalsFor", { title: s.title })}
      >
        {s.arrivals.map((a) => {
          const can = rowPlan(a, s.canCheckIn);
          const stance = pickupStance(a);
          return (
            <li key={a.athleteId} className="flex flex-wrap items-center gap-2 py-2">
              <span className="min-w-0 flex-1 font-medium">
                {a.name}
                {a.hasMedicalAlert ? (
                  <span className="type-small ms-2 text-warning-text">
                    <ShieldExclamation aria-hidden className="me-0.5 inline size-3" />
                    {t("console.rest.reception.medicalAlert")}
                  </span>
                ) : null}
                {a.pickedUpBy ? (
                  <span className="type-small block text-muted">{a.pickedUpBy}</span>
                ) : null}
                {stance === "ready" ? (
                  <span className="type-small block text-muted">
                    <ShieldCheck aria-hidden className="me-1 inline size-3" />
                    {t("console.frontDesk.pickup.onList", { count: a.pickupList.length })}
                  </span>
                ) : null}
              </span>
              {pickupNeedsAttention(stance) ? (
                <AttentionChip
                  label={
                    stance === "no_collectors"
                      ? t("console.frontDesk.pickup.noCollectors")
                      : t("console.frontDesk.pickup.waiting")
                  }
                  status={stance === "no_collectors" ? "blocked" : "action_required"}
                />
              ) : null}
              {/* A name search at the station (no member of staff saw the child) says so (review P5). */}
              <ArrivalPill
                label={
                  a.state === "arrived" && a.source === "station"
                    ? t("console.rest.reception.arrivedAtStation")
                    : undefined
                }
                state={a.state}
              />
              {can.markArrived ? (
                <Button
                  isPending={checkIn.isPending}
                  size="sm"
                  variant="tertiary"
                  onPress={() => void mark([a.athleteId], "arrived")}
                >
                  {t("console.rest.reception.arrived")}
                </Button>
              ) : null}
              {can.checkIn ? (
                <Button
                  isPending={checkIn.isPending}
                  size="sm"
                  variant="secondary"
                  onPress={() => void mark([a.athleteId], "checked_in")}
                >
                  {t("console.rest.reception.checkIn")}
                </Button>
              ) : null}
              {can.pickup ? (
                <Button
                  size="sm"
                  variant={pickupNeedsAttention(stance) ? "secondary" : "tertiary"}
                  onPress={() => onPickup(a)}
                >
                  {t("console.rest.reception.pickup")}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
      {s.canCheckIn ? (
        <div className="mt-3">
          <Button size="sm" variant="ghost" onPress={() => onPickup(null)}>
            {t("console.rest.reception.verifyCode")}
          </Button>
        </div>
      ) : null}
      {runner.host}
    </Panel>
  );
}

// --- walk-in lookup -------------------------------------------------------------------------------

function WalkIns({
  q,
  sessions,
  canCheckIn,
  canPay,
}: {
  q: string;
  sessions: readonly ReceptionSession[];
  canCheckIn: boolean;
  canPay: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  const found = useWalkInLookup(q);
  const checkIn = useDeskCheckIn({ networkMode: "always" });
  const leads = useDeskCan("leads.manage");
  const doCheckIn = async (m: WalkInMatch) => {
    if (!m.todaySession) return;
    try {
      await checkIn.mutateAsync({
        eventId: m.todaySession.eventId,
        athleteIds: [m.id as Id<"athlete">],
        stage: "checked_in",
      });
      notify.success(t("console.rest.reception.personCheckedIn", { name: m.name.split(" ")[0] }), {
        description: m.todaySession.title,
      });
    } catch (e) {
      notify.danger(t("console.rest.reception.checkInFailed"), { description: errorText(e) });
    }
  };
  const canCheckInFor = (m: WalkInMatch) =>
    canCheckIn &&
    !!m.todaySession &&
    sessions.some((s) => s.eventId === m.todaySession!.eventId && s.canCheckIn);

  return (
    <Panel
      description={t("console.rest.reception.lookupDescription")}
      title={t("console.rest.reception.lookupTitle", { q: q.trim() })}
    >
      {found.isPending && !found.data ? <RowsSkeleton rows={3} /> : null}
      {found.isError ? <ErrorNote error={found.error} /> : null}
      {found.data && found.data.length === 0 ? (
        <EmptyState
          title={t("console.rest.reception.nobody")}
          why={t("console.rest.reception.nobodyHint")}
        />
      ) : null}
      <ul className="divide-y divide-separator">
        {found.data?.map((m) => (
          <li key={`${m.kind}:${m.id}`} className="flex flex-wrap items-center gap-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name}{" "}
                <Chip size="sm" variant="soft">
                  <Chip.Label>
                    {m.kind === "athlete"
                      ? t("console.rest.reception.athlete")
                      : t("console.rest.reception.guardian")}
                  </Chip.Label>
                </Chip>
              </p>
              <p className="type-small text-muted">
                {m.detail}
                {m.todaySession
                  ? ` · ${t("console.rest.reception.today", { title: m.todaySession.title })}`
                  : ""}
                {m.amountDue
                  ? ` · ${t("console.rest.reception.openInvoices", { count: m.openInvoices })} (${formatMoney(m.amountDue)})`
                  : ""}
              </p>
            </div>
            {m.todaySession ? <ArrivalPill state={m.todaySession.state} /> : null}
            {canCheckInFor(m) &&
            (m.todaySession?.state === "expected" || m.todaySession?.state === "arrived") ? (
              <Button
                isPending={checkIn.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void doCheckIn(m)}
              >
                {t("console.rest.reception.checkIn")}
              </Button>
            ) : null}
            {m.kind === "athlete" ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void navigate(`/people/athletes/${m.id}`)}
              >
                {t("console.rest.reception.profile")}
              </Button>
            ) : null}
            {canPay && m.payerUserId ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void navigate(`/commerce/orders/new?payer=${m.payerUserId}`)}
              >
                <CreditCard aria-hidden className="size-4" />
                {t("console.rest.reception.takePayment")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <div className="mt-3 flex flex-wrap gap-2 border-t border-separator pt-3">
        <Button
          isDisabled={!leads.can}
          size="sm"
          variant="secondary"
          onPress={() =>
            void navigate(`/enrollment/leads?new=1&name=${encodeURIComponent(q.trim())}`)
          }
        >
          <PersonPlus aria-hidden className="size-4" />
          {t("console.rest.reception.registerLead")}
        </Button>
        <Button
          isDisabled={!leads.can}
          size="sm"
          variant="secondary"
          onPress={() =>
            void navigate(`/enrollment/leads?trial=1&name=${encodeURIComponent(q.trim())}`)
          }
        >
          {t("console.rest.reception.bookTrial")}
        </Button>
        {!leads.can ? (
          <span className="type-small self-center text-muted">{leads.reason}</span>
        ) : null}
      </div>
    </Panel>
  );
}
