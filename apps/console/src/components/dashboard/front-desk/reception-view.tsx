import { EmptyState } from "@/components/platform/empty-state";
import { formatWeekday } from "../format";
import { notify } from "@/components/platform/notify";
import type {
  ArrivalRow,
  ReceptionSession,
  VerifyPickupResult,
  WalkInMatch,
} from "@academorix/api";
import {
  useDeskBranch,
  useDeskCheckIn,
  useDeskVerifyPickup,
  useKioskAutoSignOutMinutes,
  useReceptionBoard,
  useWalkInLookup,
} from "@academorix/api/react";
import { useActiveScope } from "@academorix/tenancy";
import type { Id, SessionPhase } from "@academorix/domain";
import { formatMoney, parsePickupQr } from "@academorix/domain";
import {
  Calendar,
  CircleCheck,
  CreditCard,
  Display,
  PersonPlus,
  ShieldExclamation,
  Ticket,
} from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { Bound, errorText, NoAccess } from "../commerce/kit";
import { ModuleChip } from "../crud";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { ErrorNote, Panel, RowsSkeleton } from "../ui";
import { DeskBranchSelect, DeskIdleNotice } from "./desk-settings";
import { ArrivalPill, timeOf, useDeskCan } from "./kit";
import { PickupCameraScan } from "./pickup-scan";
import { TillPanel } from "./till-panel";
import { useDeskIdleSignOut } from "@/lib/desk-idle";
import { isDesktop, openKiosk, openScheduleWindow } from "@/lib/desktop";
import { useT } from "@/lib/i18n";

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
  const allowed = useDeskCan("reception.use");
  const navigate = useNavigate();
  // The desk opens on the member's default branch (spec 057 V.28); the picker saves a change.
  const { selectable } = useActiveScope();
  const desk = useDeskBranch(selectable, allowed.can);
  const board = useReceptionBoard(undefined, allowed.can && desk.ready, desk.branchId);
  // An unused desk signs out after the academy's (or this branch's) kiosk time.
  const idleMinutes = useKioskAutoSignOutMinutes(desk.branchId, allowed.can);
  const idle = useDeskIdleSignOut(idleMinutes, allowed.can);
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
          {!isDesktop() ? (
            <Button
              variant="secondary"
              onPress={() =>
                openWindow(() => openKiosk((path, options) => void navigate(path, options)))
              }
            >
              <Display aria-hidden className="size-4" />
              {t("console.kiosk.reception.open")}
            </Button>
          ) : null}
          <Button variant="secondary" onPress={() => openWindow(openScheduleWindow)}>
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
      search={{
        value: q,
        onChange: setQ,
        label: t("console.rest.reception.findWalkIn"),
        placeholder: t("console.rest.reception.findWalkInPlaceholder"),
      }}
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
              href="/front-desk/visitors"
              label={t("console.rest.reception.visitorsOnSite")}
              tone={b.visitorAlerts ? "danger" : undefined}
              value={b.visitorsOnSite}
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
  const sessions = (b?.sessions ?? []).filter((s) => !s.cancelled);
  const cancelled = (b?.sessions ?? []).filter((s) => s.cancelled);
  return (
    <>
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
      {b && sessions.length === 0 ? (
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
  const checkIn = useDeskCheckIn();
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
  const waiting = s.arrivals.filter((a) => a.state === "arrived");
  const expected = s.arrivals.filter((a) => a.state === "expected");

  return (
    <Panel
      action={
        s.canCheckIn && (waiting.length || expected.length) ? (
          <Button
            isPending={checkIn.isPending}
            size="sm"
            variant="secondary"
            onPress={() =>
              void mark(
                (waiting.length ? waiting : expected).map((a) => a.athleteId),
                "checked_in",
              )
            }
          >
            <CircleCheck aria-hidden className="size-4" />
            {waiting.length
              ? t("console.rest.reception.checkInArrived", { count: waiting.length })
              : t("console.rest.reception.checkInAll")}
          </Button>
        ) : null
      }
      description={`${timeOf(s.startsAt)}–${timeOf(s.endsAt)} · ${s.venue} · ${s.branchName}`}
      title={`${s.title} · ${s.teamName}`}
    >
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
        {s.arrivals.map((a) => (
          <li key={a.athleteId} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1 font-medium">
              {a.name}
              {a.hasMedicalAlert ? (
                <span className="type-small ms-2 text-warning">
                  <ShieldExclamation aria-hidden className="me-0.5 inline size-3" />
                  {t("console.rest.reception.medicalAlert")}
                </span>
              ) : null}
              {a.pickedUpBy ? (
                <span className="type-small block text-muted">{a.pickedUpBy}</span>
              ) : null}
            </span>
            <ArrivalPill state={a.state} />
            {s.canCheckIn && a.state === "expected" ? (
              <Button
                isPending={checkIn.isPending}
                size="sm"
                variant="tertiary"
                onPress={() => void mark([a.athleteId], "arrived")}
              >
                {t("console.rest.reception.arrived")}
              </Button>
            ) : null}
            {s.canCheckIn && (a.state === "expected" || a.state === "arrived") ? (
              <Button
                isPending={checkIn.isPending}
                size="sm"
                variant="secondary"
                onPress={() => void mark([a.athleteId], "checked_in")}
              >
                {t("console.rest.reception.checkIn")}
              </Button>
            ) : null}
            {s.canCheckIn && ["arrived", "checked_in", "in_session", "done"].includes(a.state) ? (
              <Button size="sm" variant="tertiary" onPress={() => onPickup(a)}>
                {t("console.rest.reception.pickup")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {s.canCheckIn ? (
        <div className="mt-3">
          <Button size="sm" variant="ghost" onPress={() => onPickup(null)}>
            {t("console.rest.reception.verifyCode")}
          </Button>
        </div>
      ) : null}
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
  const checkIn = useDeskCheckIn();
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

// --- pickup at the desk ---------------------------------------------------------------------------

type Method = "code" | "person" | "unknown";

/** What the pickup sheet opens on: a session, optionally one athlete, optionally a scanned code. */
export interface PickupTarget {
  /** Just what the sheet shows and verifies against; the station has no more of a session than this. */
  session: Pick<ReceptionSession, "eventId" | "title">;
  row: ArrivalRow | null;
  /** A code the check-in station's scanner read; the desk still confirms before it is verified. */
  initialCode?: string;
}

/**
 * How the unattended check-in station uses the sheet (review M1): the release and the "not on
 * list" report happen only after `requirePin` ran its callback (the staff PIN was entered), and
 * the outcome, which names the collector, leaves the sheet after `clearAfterMs`.
 */
export interface PickupGuard {
  requirePin: (run: () => void) => void;
  clearAfterMs: number;
}

export function PickupSheet({
  target,
  onClose,
  guard,
}: {
  target: PickupTarget | null;
  onClose: () => void;
  guard?: PickupGuard;
}) {
  const t = useT();
  return (
    <OverlaySheet
      ariaLabel={t("console.rest.reception.verifyPickup")}
      isOpen={target !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? (
        <PickupBody
          key={`${target.session.eventId}:${target.row?.athleteId ?? ""}`}
          guard={guard}
          target={target}
          onClose={onClose}
        />
      ) : null}
    </OverlaySheet>
  );
}

function PickupBody({
  target,
  guard,
  onClose,
}: {
  target: PickupTarget;
  guard?: PickupGuard;
  onClose: () => void;
}) {
  const t = useT();
  const verify = useDeskVerifyPickup();
  const { session, row } = target;
  const [method, setMethod] = useState<Method>(row ? "person" : "code");
  const [initialCode] = useState(target.initialCode ?? "");
  const [code, setCode] = useState(initialCode);
  const [initialPerson] = useState<string>(row?.pickupList[0]?.authorisationId ?? "");
  const [person, setPerson] = useState<string>(initialPerson);
  const [desc, setDesc] = useState("");
  const [result, setResult] = useState<VerifyPickupResult | null>(null);

  // A typed code / description or a changed collector is unsaved: ×, Esc and backdrop ask
  // "Discard unsaved changes?" first. Once verified (released or blocked) there is nothing to lose.
  const dirty =
    result === null &&
    (code.trim() !== initialCode.trim() || desc.trim() !== "" || person !== initialPerson);
  const { setDirty } = useOverlayLayer();
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

  // At the station the outcome (it names the collector) is dropped from state after a while.
  const clearAfterMs = guard?.clearAfterMs;
  const { reset: resetVerify } = verify;
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  useEffect(() => {
    if (!result || clearAfterMs === undefined) return;
    const timer = window.setTimeout(() => {
      setResult(null);
      resetVerify();
      closeRef.current();
    }, clearAfterMs);
    return () => window.clearTimeout(timer);
  }, [result, clearAfterMs, resetVerify]);

  const submit = async () => {
    try {
      const presented =
        method === "code"
          ? ({ kind: "code", code } as const)
          : method === "person"
            ? ({ kind: "person", authorisationId: person } as const)
            : ({ kind: "unknown", description: desc } as const);
      const r = await verify.mutateAsync({
        eventId: session.eventId as Id<"event">,
        ...(row ? { athleteId: row.athleteId } : {}),
        presented: presented as never,
      });
      setResult(r);
      if (r.outcome === "released")
        notify.success(
          t("console.rest.reception.released", {
            name: r.athleteName ?? t("console.rest.reception.athlete"),
          }),
          { description: r.reason },
        );
      else
        notify.danger(t("console.rest.reception.pickupBlocked"), {
          description: r.alerted
            ? t("console.rest.reception.leadAlerted", { reason: r.reason })
            : r.reason,
        });
    } catch (e) {
      notify.danger(t("console.rest.reception.verifyFailed"), { description: errorText(e) });
    }
  };

  return (
    <ResourceDrawer
      primary={
        result
          ? undefined
          : {
              label: t("console.rest.reception.verify"),
              onPress: () => (guard ? guard.requirePin(() => void submit()) : void submit()),
              isPending: verify.isPending,
              isDisabled:
                (method === "code" && code.replace(/\s/g, "").length < 4) ||
                (method === "person" && !person) ||
                (method === "unknown" && !desc.trim()),
            }
      }
      subtitle={`${session.title} · ${row ? row.name : t("console.rest.reception.anyAthlete")}`}
      title={t("console.rest.reception.pickupTitle")}
    >
      {result ? (
        <div className="space-y-2" role="status">
          <p className="type-h3">
            {result.outcome === "released"
              ? t("console.rest.reception.resultReleased")
              : t("console.rest.reception.resultBlocked")}
          </p>
          <p className="type-small text-muted">{result.reason}</p>
          {result.collector ? (
            <p>
              {result.collector.name} ({result.collector.relationship.replace(/_/g, " ")})
            </p>
          ) : null}
        </div>
      ) : (
        <div className="space-y-4">
          <div
            aria-label={t("console.rest.reception.howCollecting")}
            className="flex flex-wrap gap-2"
            role="group"
          >
            {(
              [
                ["code", t("console.rest.reception.pickupCode")],
                ...(row ? ([["person", t("console.rest.reception.fromList")]] as const) : []),
                ["unknown", t("console.rest.reception.notOnList")],
              ] as const
            ).map(([m, label]) => (
              <Button
                key={m}
                aria-label={method === m ? t("console.rest.reception.selected", { label }) : label}
                size="sm"
                variant={method === m ? "secondary" : "ghost"}
                onPress={() => setMethod(m)}
              >
                {label}
              </Button>
            ))}
          </div>
          {method === "code" ? (
            <Bound
              field={{
                name: "code",
                label: t("console.rest.reception.pickupCode"),
                kind: "text",
                required: true,
                description: t("console.rest.reception.pickupCodeHint"),
              }}
              value={code}
              // A HID scanner types the whole QR payload into the field: keep just the code.
              onChange={(v) => setCode(parsePickupQr(String(v ?? "")) ?? String(v ?? ""))}
            />
          ) : null}
          {method === "code" ? <PickupCameraScan onCode={setCode} /> : null}
          {method === "person" && row ? (
            <Bound
              field={{
                name: "person",
                label: t("console.rest.reception.collector"),
                kind: "select",
                required: true,
                options: row.pickupList.map((p) => ({
                  id: p.authorisationId,
                  label: `${p.name} · ${p.isGuardian ? t("console.rest.reception.guardianLower") : p.relationship.replace(/_/g, " ")}`,
                })),
                description: t("console.rest.reception.collectorHint"),
              }}
              value={person}
              onChange={(v) => setPerson(String(v ?? ""))}
            />
          ) : null}
          {method === "unknown" ? (
            <Bound
              field={{
                name: "desc",
                label: t("console.rest.reception.describe"),
                kind: "textarea",
                required: true,
                description: t("console.rest.reception.describeHint"),
              }}
              value={desc}
              onChange={(v) => setDesc(String(v ?? ""))}
            />
          ) : null}
        </div>
      )}
    </ResourceDrawer>
  );
}
