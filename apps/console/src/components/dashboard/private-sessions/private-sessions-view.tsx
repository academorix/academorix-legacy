import {
  privateSessionPrice,
  type PrivateBookingView,
  type PrivateCoachView,
  type PrivatePaymentStatus,
  type PrivateSessionsBoard,
} from "@academorix/api";
import {
  useAdminAthletes,
  useCancelPrivateBooking,
  useCreatePrivateBooking,
  usePrivateSessions,
} from "@academorix/api/react";
import { formatMoney, sport, type Id } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo, Clock } from "@gravity-ui/icons";
import { toast } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useIsTeamScoped } from "@/lib/access";

import { ResourcePageHeader, ResourceTable, useResource, type ResourceColumn } from "../crud";
import { DrawerFacts, DrawerSection, ResourceDrawer, RouteDrawer } from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate, formatShortDate, formatTimeRange } from "../format";
import { plural } from "../labels";
import { useUrlView, ViewSegment } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { ToneChip, type ChipTone } from "../tone-chip";
import { EmptyNote, ErrorNote, Panel, RowsSkeleton, StatTile, StatTileSkeleton } from "../ui";

/*
 * /schedule/private-sessions — 1:1 and small-group (≤ 4) sessions with a coach: Bookings (list)
 * and Availability (each coach's weekly windows). "Book a session" is a stepped CreateFlow
 * drawer (/schedule/private-sessions/new): coach & time inside his availability → athletes →
 * review with the price. A priced booking raises an invoice per family through Commerce — the
 * console links to the order; nothing is ever charged here. A coach sees his own bookings and
 * availability, never payment.
 */

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const PAY: Record<
  PrivatePaymentStatus,
  { tone: ChipTone; icon: typeof CircleInfo; label: string }
> = {
  free: { tone: "default", icon: CircleInfo, label: "Free" },
  unpaid: { tone: "warning", icon: Clock, label: "Invoiced" },
  overdue: { tone: "danger", icon: CircleExclamation, label: "Overdue" },
  paid: { tone: "success", icon: CircleCheck, label: "Paid" },
  void: { tone: "default", icon: CircleInfo, label: "Void" },
};
const STATUS: Record<PrivateBookingView["status"], { tone: ChipTone; label: string }> = {
  booked: { tone: "accent", label: "Booked" },
  completed: { tone: "success", label: "Done" },
  cancelled: { tone: "default", label: "Cancelled" },
};
const when = (b: Pick<PrivateBookingView, "startsAt" | "endsAt">) =>
  `${formatShortDate(b.startsAt)} · ${formatTimeRange(b.startsAt, b.endsAt)}`;

export function PrivateSessionsView() {
  const navigate = useNavigate();
  const teamScoped = useIsTeamScoped();
  const q = usePrivateSessions();
  const board = q.data;
  const [view, setView] = useUrlView<"bookings" | "availability">(
    "view",
    ["bookings", "availability"],
    "bookings",
  );
  const [cancelling, setCancelling] = useState<PrivateBookingView | null>(null);
  const cancel = useCancelPrivateBooking();

  const resource = useResource<PrivateBookingView>({
    noun: "booking",
    plural: "bookings",
    module: "M11",
    list: {
      data: board?.bookings,
      isPending: q.isPending,
      isError: q.isError,
      error: q.error,
      isFetching: q.isFetching,
      refetch: () => void q.refetch(),
    },
  });
  const seePay = !!board?.can.seePayments;

  const columns = useMemo<ResourceColumn<PrivateBookingView>[]>(
    () => [
      {
        id: "when",
        header: "When",
        isPrimary: true,
        sortable: true,
        value: (b) => b.startsAt,
        cell: (b) => (
          <span className="block min-w-0">
            <span className="block font-semibold whitespace-nowrap tabular-nums">{when(b)}</span>
            <span className="type-small block truncate text-muted">{b.venue}</span>
          </span>
        ),
      },
      {
        id: "athletes",
        header: "Athletes",
        card: "subtitle",
        value: (b) => b.athletes.map((a) => a.name).join(", "),
      },
      { id: "coach", header: "Coach", card: "field", sortable: true, value: (b) => b.coach.name },
      {
        id: "kind",
        header: "Type",
        card: "field",
        value: (b) => (b.kind === "one_to_one" ? "1:1" : `Group of ${b.athletes.length}`),
      },
      {
        id: "status",
        header: "Status",
        card: "status",
        value: (b) => STATUS[b.status].label,
        cell: (b) => <ToneChip {...STATUS[b.status]} />,
      },
      ...(seePay
        ? [
            {
              id: "payment",
              header: "Payment",
              card: "field" as const,
              value: (b: PrivateBookingView) => (b.payment ? PAY[b.payment.status].label : ""),
              cell: (b: PrivateBookingView) =>
                b.payment ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <ToneChip {...PAY[b.payment.status]} />
                    {b.price ? (
                      <span className="type-small tabular-nums text-muted">
                        {formatMoney(b.price)}
                      </span>
                    ) : null}
                  </span>
                ) : null,
            },
          ]
        : []),
    ],
    [seePay],
  );

  const upcoming = (board?.bookings ?? []).filter((b) => b.status === "booked");
  const unpaid = (board?.bookings ?? []).filter(
    (b) => b.payment && (b.payment.status === "unpaid" || b.payment.status === "overdue"),
  );
  const hours = (board?.coaches ?? []).reduce((n, c) => n + c.bookedMinutesThisWeek, 0) / 60;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={board ? board.bookings.length : null}
        description={
          teamScoped
            ? "Your 1:1 and small-group sessions and your weekly availability. The front desk books and cancels them."
            : "1:1 and small-group sessions inside each coach's availability. A priced session raises an invoice for the family in Commerce — nothing is charged here."
        }
        module="M11"
        primary={
          board?.can.book
            ? { label: "Book a session", module: "M11", onPress: () => void navigate("new") }
            : undefined
        }
        status="live"
        title="Private sessions"
      >
        <ViewSegment
          ariaLabel="View"
          options={[
            { id: "bookings", label: "Bookings" },
            { id: "availability", label: "Availability" },
          ]}
          value={view}
          onChange={setView}
        />
      </ResourcePageHeader>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {!board ? (
            Array.from({ length: 4 }, (_, i) => <StatTileSkeleton key={i} />)
          ) : (
            <>
              <StatTile label="Upcoming" value={upcoming.length} />
              <StatTile
                label="Booked this week"
                value={`${hours % 1 ? hours.toFixed(1) : hours} h`}
              />
              <StatTile
                label={teamScoped ? "Weekly windows" : "Coaches"}
                value={
                  teamScoped
                    ? board.coaches.reduce((n, c) => n + c.availability.length, 0)
                    : board.coaches.length
                }
              />
              {seePay ? (
                <StatTile
                  detail={
                    unpaid.length ? "Families pay in the app or at the desk" : "Nothing outstanding"
                  }
                  label="Awaiting payment"
                  tone={unpaid.length ? "warning" : undefined}
                  value={unpaid.length}
                />
              ) : (
                <StatTile
                  label="Done"
                  value={board.bookings.filter((b) => b.status === "completed").length}
                />
              )}
            </>
          )}
        </div>
      )}
      {view === "availability" ? (
        board ? (
          <Availability coaches={board.coaches} />
        ) : q.isPending ? (
          <RowsSkeleton label="Loading availability" />
        ) : null
      ) : (
        <ResourceTable<PrivateBookingView>
          ariaLabel="Private sessions"
          columns={columns}
          csvFilename="private-sessions"
          empty={{
            title: "No private sessions yet",
            description: board?.can.book
              ? "Book a coach for a 1:1 or a small group."
              : "Sessions booked with you appear here.",
            illustration: "empty-schedule",
          }}
          filters={[
            {
              id: "status",
              label: "Status",
              allLabel: "Any status",
              options: (Object.keys(STATUS) as PrivateBookingView["status"][]).map((s) => ({
                id: s,
                label: STATUS[s].label,
              })),
              match: (b, v) => b.status === v,
            },
            ...(board && board.coaches.length > 1
              ? [
                  {
                    id: "coach",
                    label: "Coach",
                    allLabel: "All coaches",
                    options: board.coaches.map((c) => ({ id: c.staffId, label: c.name })),
                    match: (b: PrivateBookingView, v: string) => b.coach.staffId === v,
                  },
                ]
              : []),
            ...(seePay
              ? [
                  {
                    id: "payment",
                    label: "Payment",
                    allLabel: "Any payment",
                    options: (Object.keys(PAY) as PrivatePaymentStatus[]).map((s) => ({
                      id: s,
                      label: PAY[s].label,
                    })),
                    match: (b: PrivateBookingView, v: string) => b.payment?.status === v,
                  },
                ]
              : []),
          ]}
          getRowId={(b) => b.id}
          resource={resource}
          rowActions={
            board?.can.book
              ? [
                  {
                    id: "cancel",
                    label: "Cancel session",
                    tone: "danger",
                    onAction: (b) =>
                      b.can.cancel
                        ? setCancelling(b)
                        : void toast("Only an upcoming session can be cancelled."),
                  },
                ]
              : []
          }
          search={(b) => `${b.coach.name} ${b.athletes.map((a) => a.name).join(" ")} ${b.venue}`}
          searchPlaceholder="Coach, athlete or venue"
          selectable={false}
          onView={(b) => void navigate(b.id)}
        />
      )}
      <CancelDialog
        booking={cancelling}
        onClose={() => setCancelling(null)}
        run={cancel.mutateAsync}
      />
    </div>
  );
}

function CancelDialog({
  booking,
  onClose,
  run,
}: {
  booking: PrivateBookingView | null;
  onClose: () => void;
  run: ReturnType<typeof useCancelPrivateBooking>["mutateAsync"];
}) {
  return (
    <ReasonDialog
      body="Unpaid invoices for it are voided in Commerce. A paid one stays — refund it from the order."
      confirmLabel="Cancel session"
      isOpen={booking !== null}
      reasonHint="Shared with the coach and recorded on the history."
      title={
        booking
          ? `Cancel ${booking.coach.name}'s session on ${formatShortDate(booking.startsAt)}?`
          : ""
      }
      onConfirm={async (reason) => {
        if (!booking) return;
        await run({ bookingId: booking.id, reason });
        toast.success("Session cancelled");
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

function Availability({ coaches }: { coaches: readonly PrivateCoachView[] }) {
  if (!coaches.length)
    return <EmptyNote illustration="empty-schedule" title="No coaches take private sessions yet" />;
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {coaches.map((c) => (
        <li key={c.staffId} className="min-w-0">
          <Panel
            description={`${c.sports.map((s) => sport(s).name).join(", ") || "All sports"} · ${formatMoney(c.hourlyRate)} per hour`}
            title={c.name}
          >
            <ul className="divide-y divide-separator">
              {WEEKDAYS.map((d, i) => {
                const windows = c.availability.filter((w) => w.weekday === i + 1);
                return (
                  <li key={d} className="flex items-center justify-between gap-3 py-2 text-sm">
                    <span className="w-10 font-medium">{d}</span>
                    <span className="min-w-0 flex-1 text-end tabular-nums">
                      {windows.length ? (
                        windows.map((w) => `${w.from}–${w.to}`).join(", ")
                      ) : (
                        <span className="text-muted">—</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <p className="type-small mt-2 text-muted">
              {c.bookedMinutesThisWeek
                ? `${plural(c.bookedMinutesThisWeek / 60, "hour")} booked in the next 7 days`
                : "Nothing booked in the next 7 days"}
              {c.availability[0] ? ` · ${c.availability[0].branchName}` : ""}
            </p>
          </Panel>
        </li>
      ))}
    </ul>
  );
}

// --- booking drawer -------------------------------------------------------------------------------

export function PrivateBookingRoute() {
  const { bookingId } = useParams();
  const q = usePrivateSessions();
  const cancel = useCancelPrivateBooking();
  const [cancelling, setCancelling] = useState<PrivateBookingView | null>(null);
  const b = q.data?.bookings.find((x) => x.id === bookingId);
  return (
    <RouteDrawer ariaLabel="Private session" size="md">
      {q.isError ? (
        <ResourceDrawer hideCancel title="Private session">
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !b ? (
        <ResourceDrawer hideCancel title={q.isPending ? "Loading…" : "Session not found"}>
          {q.isPending ? <RowsSkeleton label="Loading session" rows={4} /> : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel="Close"
          meta={<ToneChip {...STATUS[b.status]} />}
          secondary={
            b.can.cancel
              ? [
                  {
                    label: "Cancel session",
                    variant: "danger-soft",
                    onPress: () => setCancelling(b),
                  },
                ]
              : []
          }
          subtitle={`${when(b)} · ${b.venue}`}
          title={`${b.kind === "one_to_one" ? "1:1" : "Small group"} with ${b.coach.name}`}
        >
          <div className="space-y-6">
            <DrawerFacts
              items={[
                { label: "Date", value: formatDate(b.startsAt) },
                { label: "Time", value: formatTimeRange(b.startsAt, b.endsAt) },
                ...(b.price && b.payment ? [{ label: "Price", value: formatMoney(b.price) }] : []),
                ...(b.note ? [{ label: "Note", value: b.note, wide: true }] : []),
                ...(b.cancelReason
                  ? [{ label: "Cancelled", value: b.cancelReason, wide: true }]
                  : []),
              ]}
            />
            <DrawerSection title="Athletes">
              <ul className="divide-y divide-separator rounded-md border border-separator">
                {b.athletes.map((a) => (
                  <li key={a.id} className="p-3">
                    <Link className="font-medium text-link" to={`/athletes/${a.id}`}>
                      {a.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </DrawerSection>
            {b.payment ? (
              <DrawerSection title="Payment">
                {b.payment.invoices.length ? (
                  <ul className="divide-y divide-separator rounded-md border border-separator">
                    {b.payment.invoices.map((i) => (
                      <li
                        key={i.orderId}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"
                      >
                        <span className="min-w-0">
                          <Link className="font-medium text-link" to={`/orders/${i.orderId}`}>
                            {i.invoiceNumber ?? "Order"}
                          </Link>
                          <span className="type-small block text-muted">
                            {i.payerName} · {formatMoney(i.amount)}
                          </span>
                        </span>
                        <ToneChip
                          {...PAY[
                            i.status === "paid"
                              ? "paid"
                              : i.status === "overdue"
                                ? "overdue"
                                : i.status === "void"
                                  ? "void"
                                  : "unpaid"
                          ]}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="type-small text-muted">A free session — nothing to pay.</p>
                )}
                <p className="type-small text-muted">
                  Families pay in the app or at the front desk. Nothing is charged from here.
                </p>
              </DrawerSection>
            ) : null}
          </div>
        </ResourceDrawer>
      )}
      <CancelDialog
        booking={cancelling}
        onClose={() => setCancelling(null)}
        run={cancel.mutateAsync}
      />
    </RouteDrawer>
  );
}

// --- book ---------------------------------------------------------------------------------------

interface BookValues extends Record<string, unknown> {
  staffId: string | null;
  date: string;
  time: string | null;
  duration: string;
  athleteIds: string[];
  charge: boolean;
  note: string;
  idempotencyKey: string;
}
interface BookData {
  board: PrivateSessionsBoard;
  athletes: readonly { id: string; label: string; group: string }[];
}

/** ISO weekday (1 = Monday) of a calendar date in the academy's time zone (UTC+4). */
const weekdayOf = (date: string) => {
  const d = new Date(`${date}T12:00:00+04:00`).getUTCDay();
  return d === 0 ? 7 : d;
};
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const toHhmm = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function timeOptions(coach: PrivateCoachView | undefined, date: string, duration: number) {
  if (!coach || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const out: { id: string; label: string }[] = [];
  for (const w of coach.availability.filter((x) => x.weekday === weekdayOf(date)))
    for (let m = toMin(w.from); m + duration <= toMin(w.to); m += 30)
      out.push({ id: toHhmm(m), label: `${toHhmm(m)}–${toHhmm(m + duration)}` });
  return out;
}

const bookFlow = defineCreateFlow<BookValues, BookData>({
  id: "private-sessions.book",
  resource: "facility-bookings",
  tier: "drawer",
  module: "M11",
  title: "Book a private session",
  description:
    "Inside the coach's availability. A priced session invoices the family — nothing is charged now.",
  submitLabel: "Book session",
  review: true,
  draft: false,
  initialValues: (d) => ({
    staffId: d.board.coaches.length === 1 ? d.board.coaches[0]!.staffId : null,
    date: "",
    time: null,
    duration: "60",
    athleteIds: [],
    charge: true,
    note: "",
    idempotencyKey: crypto.randomUUID(),
  }),
  steps: [
    {
      id: "when",
      title: "Coach & time",
      fields: (d, v) => {
        const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
        const times = timeOptions(coach, v.date, Number(v.duration));
        return [
          {
            name: "staffId",
            label: "Coach",
            kind: "select",
            required: true,
            options: d.board.coaches
              .filter((c) => c.availability.length)
              .map((c) => ({
                id: c.staffId,
                label: c.name,
                description: c.availability
                  .map((w) => `${WEEKDAYS[w.weekday - 1]} ${w.from}–${w.to}`)
                  .join(" · "),
              })),
          },
          {
            name: "duration",
            label: "Length",
            kind: "select",
            required: true,
            options: [
              { id: "30", label: "30 minutes" },
              { id: "45", label: "45 minutes" },
              { id: "60", label: "1 hour" },
              { id: "90", label: "1½ hours" },
            ],
          },
          { name: "date", label: "Date", kind: "date", required: true },
          {
            name: "time",
            label: "Start",
            kind: "select",
            required: true,
            description:
              coach && v.date && !times.length
                ? `${coach.name} isn't available that day.`
                : "Academy time (GST).",
            options: times,
          },
        ];
      },
      validate: (v, d): Record<string, string> => {
        const e: Record<string, string> = {};
        if (!v.staffId) e.staffId = "Choose a coach.";
        if (!v.date) e.date = "Choose a date.";
        else if (v.date < new Date().toISOString().slice(0, 10)) e.date = "Pick today or later.";
        const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
        if (!v.time || !timeOptions(coach, v.date, Number(v.duration)).some((t) => t.id === v.time))
          e.time = "Pick a start inside the coach's availability.";
        return e;
      },
    },
    {
      id: "who",
      title: "Athletes",
      fields: (d) => [
        {
          name: "athleteIds",
          label: "Athletes",
          kind: "multiselect",
          required: true,
          description: "One for a 1:1, up to four for a small group.",
          options: d.athletes.map((a) => ({ id: a.id, label: a.label, group: a.group })),
        },
        {
          name: "charge",
          label: "Invoice the family",
          kind: "switch",
          description: "Off for a free session (a make-up, a trial).",
        },
        { name: "note", label: "Note for the coach", kind: "textarea" },
      ],
      validate: (v): Record<string, string> =>
        !v.athleteIds.length
          ? { athleteIds: "Choose at least one athlete." }
          : v.athleteIds.length > 4
            ? { athleteIds: "Four athletes at most." }
            : {},
      summarize: (v, d) => {
        const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
        const price = coach
          ? privateSessionPrice(coach.hourlyRate, Number(v.duration), v.athleteIds.length)
          : null;
        return [
          {
            label: "Athletes",
            value: v.athleteIds
              .map((id) => d.athletes.find((a) => a.id === id)?.label ?? id)
              .join(", "),
          },
          {
            label: "Price",
            value:
              !v.charge || !price
                ? "Free — no invoice"
                : `${formatMoney(price)}${v.athleteIds.length > 1 ? ` (${formatMoney({ ...price, amountMinor: Math.round(price.amountMinor / v.athleteIds.length) })} per family)` : ""} — invoiced, not charged`,
          },
        ];
      },
    },
  ],
});

export function PrivateBookingCreateRoute() {
  const q = usePrivateSessions();
  const athletes = useAdminAthletes();
  const create = useCreatePrivateBooking();
  const data: BookData | undefined =
    q.data && athletes.data
      ? {
          board: q.data,
          athletes: athletes.data
            .filter((a) => a.athlete.status === "active")
            .map((a) => ({
              id: a.athlete.id,
              label: `${a.athlete.firstName} ${a.athlete.lastName}`,
              group: a.teams[0]?.name ?? "No team",
            })),
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={bookFlow}
      onSubmit={async (v) => {
        const b = await create.mutateAsync({
          idempotencyKey: v.idempotencyKey,
          staffId: v.staffId as Id<"staff">,
          athleteIds: v.athleteIds as Id<"athlete">[],
          startsAt: new Date(`${v.date}T${v.time}:00+04:00`).toISOString(),
          durationMinutes: Number(v.duration),
          charge: v.charge,
          note: v.note.trim() || null,
        });
        toast.success("Session booked", {
          description: b.payment?.invoices.length
            ? `${plural(b.payment.invoices.length, "invoice")} raised in Commerce`
            : `${b.coach.name} · ${when(b)}`,
        });
        return { to: `/schedule/private-sessions/${b.id}` };
      }}
    />
  );
}
