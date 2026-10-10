import type {
  ArrivalRow,
  ReceptionSession,
  VerifyPickupResult,
  WalkInMatch,
} from "@academorix/api";
import {
  useDeskCheckIn,
  useDeskVerifyPickup,
  useReceptionBoard,
  useWalkInLookup,
} from "@academorix/api/react";
import type { Id, SessionPhase } from "@academorix/domain";
import { formatMoney } from "@academorix/domain";
import { CircleCheck, CreditCard, PersonPlus, ShieldExclamation, Ticket } from "@gravity-ui/icons";
import { Button, Chip } from "@heroui/react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import { Bound, errorText, NoAccess } from "../commerce/kit";
import { ModuleChip } from "../crud";
import { OverlaySheet, ResourceDrawer, useOverlayLayer } from "../drawer";
import { PageShell } from "../layout";
import { plural } from "../labels";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton } from "../ui";
import { ArrivalPill, timeOf, useDeskCan } from "./kit";
import { notify } from "@/components/platform/notify";

/*
 * /front-desk — Reception. Today's board: every session's arrivals on guardian safety's
 * timeline (the desk records Arrived / Checked in; coaches start and end sessions), pickup
 * at the desk under the same pickup rules as the gate, walk-in lookup across athletes and
 * guardians, and quick actions that hand off to the owning module (commerce for payment,
 * CRM for leads and trials). Visitors and day passes live on their own page.
 */

const PHASE_ORDER: readonly SessionPhase[] = ["arriving", "live", "upcoming", "finished"];
const PHASE_LABEL: Record<SessionPhase, string> = {
  arriving: "Arriving now",
  live: "In session",
  upcoming: "Later today",
  finished: "Finished",
};

export function ReceptionView() {
  const allowed = useDeskCan("reception.use");
  const navigate = useNavigate();
  const board = useReceptionBoard(undefined, allowed.can);
  const [q, setQ] = useState("");
  const [pickupFor, setPickupFor] = useState<{
    session: ReceptionSession;
    row: ArrivalRow | null;
  } | null>(null);

  if (!allowed.can)
    return (
      <PageShell title="Reception" variant="list">
        <NoAccess what="the front desk" />
      </PageShell>
    );

  const b = board.data;
  const sessions = (b?.sessions ?? []).filter((s) => !s.cancelled);
  const cancelled = (b?.sessions ?? []).filter((s) => s.cancelled);

  return (
    <PageShell
      actions={
        <>
          <ModuleChip module="M9" status="live" />
          {b?.can.visitors ? (
            <Button
              variant="secondary"
              onPress={() => void navigate("/front-desk/visitors/day-pass")}
            >
              <Ticket aria-hidden className="size-4" />
              Sell day pass
            </Button>
          ) : null}
          {b?.can.visitors ? (
            <Button variant="primary" onPress={() => void navigate("/front-desk/visitors/new")}>
              <PersonPlus aria-hidden className="size-4" />
              Log visitor
            </Button>
          ) : null}
        </>
      }
      description={
        b
          ? `${new Date(`${b.date}T12:00:00`).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })} · ${plural(sessions.length, "session")}`
          : "Today's arrivals, pickups and walk-ins"
      }
      search={{
        value: q,
        onChange: setQ,
        label: "Find a walk-in",
        placeholder: "Athlete, guardian, child or last 4 digits of a phone",
      }}
      title="Reception"
      variant="list"
    >
      <div className="space-y-6">
        {b ? (
          <KpiStrip label="Today at a glance">
            <MetricKpi label="Expected" value={b.totals.expected} />
            <MetricKpi label="On site" value={b.totals.here} />
            <MetricKpi label="Picked up" value={b.totals.pickedUp} />
            <MetricKpi
              detail={
                b.visitorAlerts
                  ? `${plural(b.visitorAlerts, "visitor")} near minors without an escort`
                  : undefined
              }
              href="/front-desk/visitors"
              label="Visitors on site"
              tone={b.visitorAlerts ? "danger" : undefined}
              value={b.visitorsOnSite}
            />
            <MetricKpi
              href={b.can.approvals ? "/front-desk/approvals" : undefined}
              label="Approvals waiting"
              value={b.can.approvals ? b.approvalsWaiting : null}
            />
          </KpiStrip>
        ) : (
          <KpiStripSkeleton count={5} label="Today at a glance" />
        )}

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
        {!b && board.isPending ? <RowsSkeleton label="Loading today's sessions" /> : null}
        {b && sessions.length === 0 ? (
          <Panel title="Sessions">
            <EmptyNote illustration="empty-schedule" title="No sessions today">
              Walk-ins, visitors and day passes still work.
            </EmptyNote>
          </Panel>
        ) : null}

        {PHASE_ORDER.map((phase) => {
          const list = sessions.filter((s) => s.phase === phase);
          if (!list.length) return null;
          return (
            <section key={phase} aria-labelledby={`phase-${phase}`} className="space-y-3">
              <h2 className="type-label text-muted" id={`phase-${phase}`}>
                {PHASE_LABEL[phase]}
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
            Cancelled today:{" "}
            {cancelled.map((s) => `${s.title} (${timeOf(s.startsAt)})`).join(" · ")}
          </p>
        ) : null}
      </div>
      <PickupSheet target={pickupFor} onClose={() => setPickupFor(null)} />
    </PageShell>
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
  const checkIn = useDeskCheckIn();
  const mark = async (ids: readonly string[], stage: "arrived" | "checked_in") => {
    try {
      await checkIn.mutateAsync({ eventId: s.eventId, athleteIds: ids as Id<"athlete">[], stage });
      notify.success(stage === "arrived" ? "Marked arrived" : "Checked in", {
        description: `${plural(ids.length, "athlete")} · ${s.title}`,
      });
    } catch (e) {
      notify.danger("Couldn't check in", { description: errorText(e) });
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
            {waiting.length ? `Check in ${waiting.length} arrived` : "Check in all"}
          </Button>
        ) : null
      }
      description={`${timeOf(s.startsAt)}–${timeOf(s.endsAt)} · ${s.venue} · ${s.branchName}`}
      title={`${s.title} · ${s.teamName}`}
    >
      <p className="type-small mb-2 text-muted tabular-nums">
        {s.counts.here} here · {s.counts.expected} expected · {s.counts.notComing} not coming ·{" "}
        {s.counts.pickedUp} picked up
      </p>
      <ul className="divide-y divide-separator" aria-label={`Arrivals for ${s.title}`}>
        {s.arrivals.map((a) => (
          <li key={a.athleteId} className="flex flex-wrap items-center gap-2 py-2">
            <span className="min-w-0 flex-1 font-medium">
              {a.name}
              {a.hasMedicalAlert ? (
                <span className="type-small ms-2 text-warning">
                  <ShieldExclamation aria-hidden className="me-0.5 inline size-3" />
                  Medical alert
                </span>
              ) : null}
              {a.pickedUpBy ? (
                <span className="type-small block text-muted">{a.pickedUpBy}</span>
              ) : null}
            </span>
            <ArrivalPill state={a.state} />
            {s.canCheckIn && a.state === "expected" ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void mark([a.athleteId], "arrived")}
              >
                Arrived
              </Button>
            ) : null}
            {s.canCheckIn && (a.state === "expected" || a.state === "arrived") ? (
              <Button
                size="sm"
                variant="secondary"
                onPress={() => void mark([a.athleteId], "checked_in")}
              >
                Check in
              </Button>
            ) : null}
            {s.canCheckIn && ["arrived", "checked_in", "in_session", "done"].includes(a.state) ? (
              <Button size="sm" variant="tertiary" onPress={() => onPickup(a)}>
                Pickup
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {s.canCheckIn ? (
        <div className="mt-3">
          <Button size="sm" variant="ghost" onPress={() => onPickup(null)}>
            Verify a pickup code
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
      notify.success(`${m.name.split(" ")[0]} checked in`, { description: m.todaySession.title });
    } catch (e) {
      notify.danger("Couldn't check in", { description: errorText(e) });
    }
  };
  const canCheckInFor = (m: WalkInMatch) =>
    canCheckIn &&
    !!m.todaySession &&
    sessions.some((s) => s.eventId === m.todaySession!.eventId && s.canCheckIn);

  return (
    <Panel
      description="Athletes and guardians on the books"
      title={`Walk-in lookup · "${q.trim()}"`}
    >
      {found.isPending && !found.data ? <RowsSkeleton rows={3} /> : null}
      {found.isError ? <ErrorNote error={found.error} /> : null}
      {found.data && found.data.length === 0 ? (
        <EmptyNote title="Nobody matches">
          New here? Register them as a lead, or log them as a visitor.
        </EmptyNote>
      ) : null}
      <ul className="divide-y divide-separator">
        {found.data?.map((m) => (
          <li key={`${m.kind}:${m.id}`} className="flex flex-wrap items-center gap-2 py-3">
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                {m.name}{" "}
                <Chip size="sm" variant="soft">
                  <Chip.Label>{m.kind === "athlete" ? "Athlete" : "Guardian"}</Chip.Label>
                </Chip>
              </p>
              <p className="type-small text-muted">
                {m.detail}
                {m.todaySession ? ` · today: ${m.todaySession.title}` : ""}
                {m.amountDue
                  ? ` · ${plural(m.openInvoices, "open invoice")} (${formatMoney(m.amountDue)})`
                  : ""}
              </p>
            </div>
            {m.todaySession ? <ArrivalPill state={m.todaySession.state} /> : null}
            {canCheckInFor(m) &&
            (m.todaySession?.state === "expected" || m.todaySession?.state === "arrived") ? (
              <Button size="sm" variant="secondary" onPress={() => void doCheckIn(m)}>
                Check in
              </Button>
            ) : null}
            {m.kind === "athlete" ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void navigate(`/athletes/${m.id}`)}
              >
                Profile
              </Button>
            ) : null}
            {canPay && m.payerUserId ? (
              <Button
                size="sm"
                variant="tertiary"
                onPress={() => void navigate(`/orders/new?payer=${m.payerUserId}`)}
              >
                <CreditCard aria-hidden className="size-4" />
                Take payment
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
          Register lead
        </Button>
        <Button
          isDisabled={!leads.can}
          size="sm"
          variant="secondary"
          onPress={() =>
            void navigate(`/enrollment/leads?trial=1&name=${encodeURIComponent(q.trim())}`)
          }
        >
          Book trial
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

function PickupSheet({
  target,
  onClose,
}: {
  target: { session: ReceptionSession; row: ArrivalRow | null } | null;
  onClose: () => void;
}) {
  return (
    <OverlaySheet
      ariaLabel="Verify pickup"
      isOpen={target !== null}
      size="sm"
      onOpenChange={(o) => !o && onClose()}
    >
      {target ? (
        <PickupBody
          key={`${target.session.eventId}:${target.row?.athleteId ?? ""}`}
          target={target}
        />
      ) : null}
    </OverlaySheet>
  );
}

function PickupBody({ target }: { target: { session: ReceptionSession; row: ArrivalRow | null } }) {
  const verify = useDeskVerifyPickup();
  const { session, row } = target;
  const [method, setMethod] = useState<Method>(row ? "person" : "code");
  const [code, setCode] = useState("");
  const [initialPerson] = useState<string>(row?.pickupList[0]?.authorisationId ?? "");
  const [person, setPerson] = useState<string>(initialPerson);
  const [desc, setDesc] = useState("");
  const [result, setResult] = useState<VerifyPickupResult | null>(null);

  // A typed code / description or a changed collector is unsaved: ×, Esc and backdrop ask
  // "Discard unsaved changes?" first. Once verified (released or blocked) there is nothing to lose.
  const dirty =
    result === null && (code.trim() !== "" || desc.trim() !== "" || person !== initialPerson);
  const { setDirty } = useOverlayLayer();
  useEffect(() => setDirty(dirty), [dirty, setDirty]);
  useEffect(() => () => setDirty(false), [setDirty]);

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
        notify.success(`${r.athleteName ?? "Athlete"} released`, { description: r.reason });
      else
        notify.danger("Pickup blocked", {
          description: r.alerted ? `${r.reason} — the lead was alerted` : r.reason,
        });
    } catch (e) {
      notify.danger("Couldn't verify", { description: errorText(e) });
    }
  };

  return (
    <ResourceDrawer
      primary={
        result
          ? undefined
          : {
              label: "Verify",
              onPress: () => void submit(),
              isPending: verify.isPending,
              isDisabled:
                (method === "code" && code.replace(/\s/g, "").length < 4) ||
                (method === "person" && !person) ||
                (method === "unknown" && !desc.trim()),
            }
      }
      subtitle={`${session.title} · ${row ? row.name : "any athlete in this session"}`}
      title="Pickup at the desk"
    >
      {result ? (
        <div className="space-y-2" role="status">
          <p className="type-h3">
            {result.outcome === "released" ? "Released" : "Blocked — keep the child with staff"}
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
          <div aria-label="How are they collecting?" className="flex flex-wrap gap-2" role="group">
            {(
              [
                ["code", "Pickup code"],
                ...(row ? ([["person", "From the list"]] as const) : []),
                ["unknown", "Not on the list"],
              ] as const
            ).map(([m, label]) => (
              <Button
                key={m}
                aria-label={method === m ? `${label}, selected` : label}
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
                label: "Pickup code",
                kind: "text",
                required: true,
                description: "The 6-digit code the collector shows",
              }}
              value={code}
              onChange={(v) => setCode(String(v ?? ""))}
            />
          ) : null}
          {method === "person" && row ? (
            <Bound
              field={{
                name: "person",
                label: "Collector",
                kind: "select",
                required: true,
                options: row.pickupList.map((p) => ({
                  id: p.authorisationId,
                  label: `${p.name} · ${p.isGuardian ? "guardian" : p.relationship.replace(/_/g, " ")}`,
                })),
                description: "Check their photo ID against the name",
              }}
              value={person}
              onChange={(v) => setPerson(String(v ?? ""))}
            />
          ) : null}
          {method === "unknown" ? (
            <Bound
              field={{
                name: "desc",
                label: "Describe the person",
                kind: "textarea",
                required: true,
                description: "Nobody is released: the pickup lead and the guardians are alerted.",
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
