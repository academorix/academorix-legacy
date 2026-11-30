import { EmptyState } from "@/components/platform/empty-state";
import { ClockField } from "@/components/platform/clock-field";
import { notify } from "@/components/platform/notify";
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
  useMarkPrivateNoShow,
  usePrivateSessions,
  useProposePrivateSession,
  useSavePrivateCoach,
} from "@academorix/api/react";
import { formatMoney, sport, type Id } from "@academorix/domain";
import {
  Ban,
  Calendar,
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  CircleXmark,
  Clock,
  Comment,
  Pencil,
  Plus,
  TrashBin,
} from "@gravity-ui/icons";
import { Button, Description, FieldError, Input, Label, TextField } from "@heroui/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { useIsTeamScoped } from "@/functions/access.function";
import { useI18n, useT } from "@/components/i18n/i18n";

import { KpiStrip, KpiStripSkeleton, MetricKpi } from "../analytics";
import {
  errorMessage,
  ResourcePageHeader,
  ResourceTable,
  bulkConfirm,
  runBulk,
  useResource,
  type BulkAction,
  type ResourceColumn,
} from "../crud";
import {
  DrawerFacts,
  DrawerSection,
  ResourceDrawer,
  RouteDrawer,
  RouteOverlayForm,
} from "../drawer";
import { CreateFlow, defineCreateFlow } from "../flows";
import { formatDate, formatShortDate, formatTimeRange } from "../format";
import { useUrlView, ViewSegment } from "../layout";
import { ReasonDialog } from "../reason-dialog";
import { ToneChip, type ChipTone } from "../tone-chip";
import { DetailSkeleton, ErrorNote, FormSkeleton, Panel, RowsSkeleton } from "../ui";
import { fieldHelp } from "../help/registry";
import {
  coachForm,
  coachFormProblems,
  coachSaveInput,
  nextWindow,
  sameCoachForm,
  type CoachForm,
} from "./coach-form";
import { academyToday } from "../datetime";

/*
 * /schedule/private-sessions — 1:1 and small-group (≤ 4) sessions with a coach: Bookings (list)
 * and Availability (each coach's weekly windows). "Book a session" is a stepped CreateFlow
 * drawer (/schedule/private-sessions/new): coach & time inside his availability → athletes →
 * review with the price. Who books edits a coach's weekly windows and hourly rate in a drawer
 * (/schedule/private-sessions/coaches/:staffId). A priced booking raises an invoice per family through Commerce — the
 * console links to the order; nothing is ever charged here. A coach sees his own bookings and
 * availability, never payment. A family's request (row 4.36) lists its preferred times in the
 * drawer; who books proposes one of them, and the family accepts it in the app.
 */

type Translate = ReturnType<typeof useT>;

/** Short weekday names, Monday first, in the UI language (2024-01-01 was a Monday). */
const weekdayNames = (locale: string) => {
  const f = new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" });
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2024, 0, 1 + i))));
};
const useWeekdays = () => {
  const { formatLocale } = useI18n();
  return useMemo(() => weekdayNames(formatLocale), [formatLocale]);
};

const PAY_STYLE: Record<PrivatePaymentStatus, { tone: ChipTone; icon: typeof CircleInfo }> = {
  free: { tone: "default", icon: CircleInfo },
  unpaid: { tone: "warning", icon: Clock },
  overdue: { tone: "danger", icon: CircleExclamation },
  paid: { tone: "success", icon: CircleCheck },
  void: { tone: "default", icon: CircleInfo },
};
// Booking status: tone + icon, so no state is told by colour alone (S7). A proposal waits on
// the family, so it reads as a warning like a request.
const STATUS_STYLE: Record<
  PrivateBookingView["status"],
  { tone: ChipTone; icon: typeof CircleInfo }
> = {
  requested: { tone: "warning", icon: Clock },
  proposed: { tone: "warning", icon: Comment },
  booked: { tone: "accent", icon: Calendar },
  completed: { tone: "success", icon: CircleCheck },
  cancelled: { tone: "default", icon: Ban },
  no_show: { tone: "warning", icon: CircleXmark },
};

/** Payment and booking status chips (tone + icon + word) in the UI language. */
function useChips() {
  const t = useT();
  return useMemo(() => {
    const payLabel: Record<PrivatePaymentStatus, string> = {
      free: t("console.enrollment.privateSessions.pay.free"),
      unpaid: t("console.enrollment.privateSessions.pay.unpaid"),
      overdue: t("console.enrollment.privateSessions.pay.overdue"),
      paid: t("console.enrollment.privateSessions.pay.paid"),
      void: t("console.enrollment.privateSessions.pay.void"),
    };
    const statusLabel: Record<PrivateBookingView["status"], string> = {
      requested: t("console.enrollment.privateSessions.status.requested"),
      proposed: t("console.enrollment.privateSessions.status.proposed"),
      booked: t("console.enrollment.privateSessions.status.booked"),
      completed: t("console.enrollment.privateSessions.status.completed"),
      cancelled: t("console.enrollment.privateSessions.status.cancelled"),
      no_show: t("console.enrollment.privateSessions.status.noShow"),
    };
    return {
      pay: (s: PrivatePaymentStatus) => ({ ...PAY_STYLE[s], label: payLabel[s] }),
      status: (s: PrivateBookingView["status"]) => ({
        ...STATUS_STYLE[s],
        label: statusLabel[s],
      }),
    };
  }, [t]);
}
const when = (b: Pick<PrivateBookingView, "startsAt" | "endsAt">) =>
  `${formatShortDate(b.startsAt)} · ${formatTimeRange(b.startsAt, b.endsAt)}`;

export function PrivateSessionsView() {
  const t = useT();
  const chips = useChips();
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
  const [cancellingMany, setCancellingMany] = useState<readonly PrivateBookingView[] | null>(null);
  const cancel = useCancelPrivateBooking();
  const noShow = useMarkPrivateNoShow();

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
        header: t("console.enrollment.privateSessions.when"),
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
        header: t("console.enrollment.privateSessions.athletes"),
        card: "subtitle",
        value: (b) => b.athletes.map((a) => a.name).join(", "),
      },
      {
        id: "coach",
        header: t("console.enrollment.privateSessions.coach"),
        card: "field",
        sortable: true,
        value: (b) => b.coach.name,
        cell: (b) => (
          <span className="flex min-w-0 flex-wrap items-center gap-1.5">
            <span className="truncate">{b.coach.name}</span>
            {b.coachNotCleared ? <CoachNotCleared /> : null}
          </span>
        ),
      },
      {
        id: "kind",
        header: t("console.enrollment.privateSessions.type"),
        card: "field",
        value: (b) =>
          b.kind === "one_to_one"
            ? "1:1"
            : t("console.enrollment.privateSessions.groupOf", { count: b.athletes.length }),
      },
      {
        id: "status",
        header: t("console.enrollment.privateSessions.statusHeader"),
        card: "status",
        value: (b) => chips.status(b.status).label,
        cell: (b) => <ToneChip {...chips.status(b.status)} />,
      },
      ...(seePay
        ? [
            {
              id: "payment",
              header: t("console.enrollment.privateSessions.payment"),
              card: "field" as const,
              value: (b: PrivateBookingView) =>
                b.payment ? chips.pay(b.payment.status).label : "",
              cell: (b: PrivateBookingView) =>
                b.payment ? (
                  <span className="flex flex-wrap items-center gap-1.5">
                    <ToneChip {...chips.pay(b.payment.status)} />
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
    [seePay, t, chips],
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
            ? t("console.enrollment.privateSessions.descriptionCoach")
            : t("console.enrollment.privateSessions.description")
        }
        module="M11"
        primary={
          board?.can.book
            ? {
                label: t("console.enrollment.privateSessions.bookASession"),
                module: "M11",
                onPress: () => void navigate("new"),
              }
            : undefined
        }
        status="live"
        title={t("console.enrollment.privateSessions.title")}
      >
        <ViewSegment
          ariaLabel={t("console.enrollment.privateSessions.view")}
          options={[
            { id: "bookings", label: t("console.enrollment.privateSessions.bookings") },
            { id: "availability", label: t("console.enrollment.privateSessions.availability") },
          ]}
          value={view}
          onChange={setView}
        />
      </ResourcePageHeader>
      {q.isError ? (
        <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
      ) : !board ? (
        <KpiStripSkeleton count={4} label={t("console.enrollment.privateSessions.summary")} />
      ) : (
        <KpiStrip label={t("console.enrollment.privateSessions.summary")}>
          <MetricKpi
            label={t("console.enrollment.privateSessions.upcoming")}
            value={upcoming.length}
          />
          <MetricKpi
            display={t("console.enrollment.privateSessions.hoursShort", {
              hours: hours % 1 ? hours.toFixed(1) : hours,
            })}
            label={t("console.enrollment.privateSessions.bookedThisWeek")}
            value={hours}
          />
          <MetricKpi
            label={
              teamScoped
                ? t("console.enrollment.privateSessions.weeklyWindows")
                : t("console.enrollment.privateSessions.coaches")
            }
            value={
              teamScoped
                ? board.coaches.reduce((n, c) => n + c.availability.length, 0)
                : board.coaches.length
            }
          />
          {seePay ? (
            <MetricKpi
              detail={
                unpaid.length
                  ? t("console.enrollment.privateSessions.familiesPay")
                  : t("console.enrollment.privateSessions.nothingOutstanding")
              }
              label={t("console.enrollment.privateSessions.awaitingPayment")}
              tone={unpaid.length ? "warning" : undefined}
              value={unpaid.length}
            />
          ) : (
            <MetricKpi
              label={t("console.enrollment.privateSessions.status.completed")}
              value={board.bookings.filter((b) => b.status === "completed").length}
            />
          )}
        </KpiStrip>
      )}
      {view === "availability" ? (
        board ? (
          <Availability
            canEdit={board.can.book}
            coaches={board.coaches}
            onEdit={(c) => void navigate(`coaches/${c.staffId}`)}
          />
        ) : q.isPending ? (
          <RowsSkeleton label={t("console.enrollment.privateSessions.loadingAvailability")} />
        ) : null
      ) : (
        <ResourceTable<PrivateBookingView>
          ariaLabel={t("console.enrollment.privateSessions.title")}
          columns={columns}
          csvFilename="private-sessions"
          empty={{
            title: t("console.enrollment.privateSessions.empty"),
            description: board?.can.book
              ? t("console.enrollment.privateSessions.emptyBook")
              : t("console.enrollment.privateSessions.emptyCoach"),
            illustration: "empty-schedule",
          }}
          filters={[
            {
              id: "status",
              label: t("console.enrollment.privateSessions.statusHeader"),
              allLabel: t("console.enrollment.privateSessions.anyStatus"),
              options: (Object.keys(STATUS_STYLE) as PrivateBookingView["status"][]).map((s) => ({
                id: s,
                label: chips.status(s).label,
              })),
              match: (b, v) => b.status === v,
            },
            ...(board && board.coaches.length > 1
              ? [
                  {
                    id: "coach",
                    label: t("console.enrollment.privateSessions.coach"),
                    allLabel: t("console.enrollment.privateSessions.allCoaches"),
                    options: board.coaches.map((c) => ({ id: c.staffId, label: c.name })),
                    match: (b: PrivateBookingView, v: string) => b.coach.staffId === v,
                  },
                ]
              : []),
            ...(seePay
              ? [
                  {
                    id: "payment",
                    label: t("console.enrollment.privateSessions.payment"),
                    allLabel: t("console.enrollment.privateSessions.anyPayment"),
                    options: (Object.keys(PAY_STYLE) as PrivatePaymentStatus[]).map((s) => ({
                      id: s,
                      label: chips.pay(s).label,
                    })),
                    match: (b: PrivateBookingView, v: string) => b.payment?.status === v,
                  },
                ]
              : []),
          ]}
          getRowId={(b) => b.id}
          resource={resource}
          rowActions={[
            ...(board?.can.book
              ? [
                  {
                    id: "cancel",
                    label: t("console.enrollment.privateSessions.cancelSession"),
                    tone: "danger" as const,
                    onAction: (b: PrivateBookingView) =>
                      b.can.cancel
                        ? setCancelling(b)
                        : void notify.info(t("console.enrollment.privateSessions.onlyUpcoming")),
                  },
                ]
              : []),
            {
              id: "noShow",
              label: t("console.enrollment.privateSessions.markNoShow"),
              isAvailable: (b) => b.can.markNoShow,
              onAction: (b) =>
                noShow
                  .mutateAsync({ bookingId: b.id })
                  .then(
                    () => notify.success(t("console.enrollment.privateSessions.noShowMarked")),
                    notify.apiError,
                  ),
            },
          ]}
          search={(b) => `${b.coach.name} ${b.athletes.map((a) => a.name).join(" ")} ${b.venue}`}
          searchPlaceholder={t("console.enrollment.privateSessions.searchPlaceholder")}
          bulkActions={
            [
              {
                id: "noShow",
                label: t("console.enrollment.privateSessions.markNoShow"),
                confirm: (picked) =>
                  bulkConfirm(
                    t,
                    t("console.enrollment.privateSessions.markNoShow"),
                    picked.filter((b) => b.can.markNoShow).length,
                  ),
                onAction: (picked) =>
                  runBulk(t, picked, (b) => noShow.mutateAsync({ bookingId: b.id }), {
                    applies: (b) => b.can.markNoShow,
                  }),
              },
              ...(board?.can.book
                ? [
                    {
                      id: "cancel",
                      label: t("console.enrollment.privateSessions.cancelSession"),
                      tone: "danger" as const,
                      onAction: (picked: readonly PrivateBookingView[]) => {
                        const eligible = picked.filter((b) => b.can.cancel);
                        if (eligible.length === 0)
                          notify.info(t("console.enrollment.privateSessions.onlyUpcoming"));
                        else setCancellingMany(eligible);
                      },
                    },
                  ]
                : []),
            ] satisfies BulkAction<PrivateBookingView>[]
          }
          onView={(b) => void navigate(b.id)}
        />
      )}
      <CancelDialog
        booking={cancelling}
        onClose={() => setCancelling(null)}
        run={cancel.mutateAsync}
      />
      <ReasonDialog
        body={t("console.enrollment.privateSessions.cancelBody")}
        confirmLabel={t("console.enrollment.privateSessions.cancelSession")}
        isOpen={cancellingMany !== null}
        reasonHint={t("console.enrollment.privateSessions.cancelHint")}
        title={t("console.enrollment.privateSessions.cancelBulkTitle", {
          count: cancellingMany?.length ?? 0,
        })}
        onConfirm={async (reason) => {
          if (!cancellingMany?.length) return;
          await runBulk(t, cancellingMany, (b) => cancel.mutateAsync({ bookingId: b.id, reason }), {
            done: (count) => t("console.enrollment.privateSessions.cancelledBulk", { count }),
          });
        }}
        onOpenChange={(o) => !o && setCancellingMany(null)}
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
  const t = useT();
  return (
    <ReasonDialog
      body={t("console.enrollment.privateSessions.cancelBody")}
      confirmLabel={t("console.enrollment.privateSessions.cancelSession")}
      isOpen={booking !== null}
      reasonHint={t("console.enrollment.privateSessions.cancelHint")}
      title={
        booking
          ? t("console.enrollment.privateSessions.cancelTitle", {
              coach: booking.coach.name,
              date: formatShortDate(booking.startsAt),
            })
          : ""
      }
      onConfirm={async (reason) => {
        if (!booking) return;
        await run({ bookingId: booking.id, reason });
        notify.success(t("console.enrollment.privateSessions.cancelled"));
      }}
      onOpenChange={(o) => !o && onClose()}
    />
  );
}

/** The coach's vetting clearance lapsed after the booking was made (row 2.56): find a cover. */
function CoachNotCleared() {
  const t = useT();
  return (
    <ToneChip
      icon={CircleExclamation}
      label={t("console.enrollment.privateSessions.notCleared")}
      tone="danger"
    />
  );
}

function Availability({
  coaches,
  canEdit,
  onEdit,
}: {
  coaches: readonly PrivateCoachView[];
  canEdit: boolean;
  onEdit: (c: PrivateCoachView) => void;
}) {
  const t = useT();
  const weekdays = useWeekdays();
  if (!coaches.length)
    return (
      <EmptyState
        illustration="empty-schedule"
        title={t("console.enrollment.privateSessions.noCoaches")}
      />
    );
  return (
    <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {coaches.map((c) => (
        <li key={c.staffId} className="min-w-0">
          <Panel
            action={
              <span className="flex flex-wrap items-center gap-2">
                {c.cleared ? (
                  <ToneChip
                    icon={CircleCheck}
                    label={t("console.enrollment.privateSessions.cleared")}
                    tone="success"
                  />
                ) : (
                  <ToneChip
                    icon={CircleExclamation}
                    label={t("console.enrollment.privateSessions.notCleared")}
                    tone="danger"
                  />
                )}
                {canEdit ? (
                  <Button
                    aria-label={`${t("console.enrollment.privateSessions.editAvailability")} · ${c.name}`}
                    size="sm"
                    variant="secondary"
                    onPress={() => onEdit(c)}
                  >
                    <Pencil aria-hidden />
                    {t("console.enrollment.privateSessions.editAvailability")}
                  </Button>
                ) : null}
              </span>
            }
            description={`${c.sports.map((s) => sport(s).name).join(", ") || t("console.enrollment.privateSessions.allSports")} · ${t("console.enrollment.privateSessions.perHour", { price: formatMoney(c.hourlyRate) })}`}
            title={c.name}
          >
            <ul className="divide-y divide-separator">
              {weekdays.map((d, i) => {
                const windows = c.availability.filter((w) => w.weekday === i + 1);
                return (
                  <li key={d} className="flex items-center justify-between gap-3 py-2 type-small">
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
                ? t("console.enrollment.privateSessions.hoursBooked", {
                    count: c.bookedMinutesThisWeek / 60,
                  })
                : t("console.enrollment.privateSessions.nothingBooked")}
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
  const t = useT();
  const chips = useChips();
  const q = usePrivateSessions();
  const cancel = useCancelPrivateBooking();
  const noShow = useMarkPrivateNoShow();
  const propose = useProposePrivateSession();
  const [cancelling, setCancelling] = useState<PrivateBookingView | null>(null);
  const b = q.data?.bookings.find((x) => x.id === bookingId);
  return (
    <RouteDrawer
      kind="private-session"
      ariaLabel={t("console.enrollment.privateSessions.session")}
      size="md"
    >
      {q.isError ? (
        <ResourceDrawer hideCancel title={t("console.enrollment.privateSessions.session")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !b ? (
        <ResourceDrawer
          hideCancel
          title={
            q.isPending
              ? t("console.enrollment.privateSessions.session")
              : t("console.enrollment.privateSessions.notFound")
          }
        >
          {q.isPending ? (
            <DetailSkeleton
              label={t("console.enrollment.privateSessions.loadingSession")}
              rows={4}
            />
          ) : null}
        </ResourceDrawer>
      ) : (
        <ResourceDrawer
          cancelLabel={t("console.enrollment.privateSessions.close")}
          meta={
            <span className="flex flex-wrap items-center gap-1.5">
              <ToneChip {...chips.status(b.status)} />
              {b.coachNotCleared ? <CoachNotCleared /> : null}
            </span>
          }
          secondary={[
            ...(b.can.markNoShow
              ? [
                  {
                    label: t("console.enrollment.privateSessions.markNoShow"),
                    variant: "secondary" as const,
                    isPending: noShow.isPending,
                    onPress: () =>
                      void noShow
                        .mutateAsync({ bookingId: b.id })
                        .then(
                          () =>
                            notify.success(t("console.enrollment.privateSessions.noShowMarked")),
                          notify.apiError,
                        ),
                  },
                ]
              : []),
            ...(b.can.cancel
              ? [
                  {
                    label:
                      b.status === "requested" || b.status === "proposed"
                        ? t("console.enrollment.privateSessions.declineRequest")
                        : t("console.enrollment.privateSessions.cancelSession"),
                    variant: "danger-soft" as const,
                    onPress: () => setCancelling(b),
                  },
                ]
              : []),
          ]}
          subtitle={`${when(b)} · ${b.venue}`}
          title={
            b.kind === "one_to_one"
              ? t("console.enrollment.privateSessions.oneToOneWith", { coach: b.coach.name })
              : t("console.enrollment.privateSessions.smallGroupWith", { coach: b.coach.name })
          }
        >
          <div className="space-y-6">
            <DrawerFacts
              items={[
                {
                  label: t("console.enrollment.privateSessions.date"),
                  value: formatDate(b.startsAt),
                },
                {
                  label: t("console.enrollment.privateSessions.time"),
                  value: formatTimeRange(b.startsAt, b.endsAt),
                },
                ...(b.lateCancel
                  ? [
                      {
                        label: t("console.enrollment.privateSessions.statusHeader"),
                        value: t("console.enrollment.privateSessions.lateCancel"),
                      },
                    ]
                  : []),
                ...(b.price && b.payment
                  ? [
                      {
                        label: t("console.enrollment.privateSessions.price"),
                        value: formatMoney(b.price),
                      },
                    ]
                  : []),
                ...(b.note
                  ? [
                      {
                        label: t("console.enrollment.privateSessions.note"),
                        value: b.note,
                        wide: true,
                      },
                    ]
                  : []),
                ...(b.cancelReason
                  ? [
                      {
                        label: t("console.enrollment.privateSessions.status.cancelled"),
                        value: b.cancelReason,
                        wide: true,
                      },
                    ]
                  : []),
              ]}
            />
            {b.preferredSlots.length && (b.status === "requested" || b.status === "proposed") ? (
              <DrawerSection title={t("console.enrollment.privateSessions.preferredTimes")}>
                <ul className="divide-y divide-separator rounded-surface border border-separator">
                  {b.preferredSlots.map((iso) => {
                    const chosen = b.status === "proposed" && iso === b.startsAt;
                    const ends = Date.parse(iso) + Date.parse(b.endsAt) - Date.parse(b.startsAt);
                    const label = when({ startsAt: iso, endsAt: new Date(ends).toISOString() });
                    return (
                      <li
                        key={iso}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 type-small"
                      >
                        <span className="tabular-nums">{label}</span>
                        {chosen ? (
                          <ToneChip
                            icon={Clock}
                            label={t("console.enrollment.privateSessions.awaitingFamily")}
                            tone="default"
                          />
                        ) : b.can.propose ? (
                          <Button
                            aria-label={`${t("console.enrollment.privateSessions.propose")} · ${label}`}
                            isPending={propose.isPending}
                            size="sm"
                            variant="secondary"
                            onPress={() =>
                              void propose
                                .mutateAsync({ bookingId: b.id, startsAt: iso })
                                .then(
                                  () =>
                                    notify.success(
                                      t("console.enrollment.privateSessions.proposedToFamily"),
                                    ),
                                  notify.apiError,
                                )
                            }
                          >
                            {t("console.enrollment.privateSessions.propose")}
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </DrawerSection>
            ) : null}
            <DrawerSection title={t("console.enrollment.privateSessions.athletes")}>
              <ul className="divide-y divide-separator rounded-surface border border-separator">
                {b.athletes.map((a) => (
                  <li key={a.id} className="p-3">
                    <Link className="font-medium text-link" to={`/people/athletes/${a.id}`}>
                      {a.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </DrawerSection>
            {b.payment ? (
              <DrawerSection title={t("console.enrollment.privateSessions.payment")}>
                {b.payment.invoices.length ? (
                  <ul className="divide-y divide-separator rounded-surface border border-separator">
                    {b.payment.invoices.map((i) => (
                      <li
                        key={i.orderId}
                        className="flex flex-wrap items-center justify-between gap-2 p-3 type-small"
                      >
                        <span className="min-w-0">
                          <Link
                            className="font-medium text-link"
                            to={`/commerce/orders/${i.orderId}`}
                          >
                            {i.invoiceNumber ?? t("console.enrollment.privateSessions.order")}
                          </Link>
                          <span className="type-small block text-muted">
                            {i.payerName} · {formatMoney(i.amount)}
                          </span>
                        </span>
                        <ToneChip
                          {...chips.pay(
                            i.status === "paid"
                              ? "paid"
                              : i.status === "overdue"
                                ? "overdue"
                                : i.status === "void"
                                  ? "void"
                                  : "unpaid",
                          )}
                        />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="type-small text-muted">
                    {t("console.enrollment.privateSessions.freeSession")}
                  </p>
                )}
                <p className="type-small text-muted">
                  {t("console.enrollment.privateSessions.familiesPayNote")}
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

// --- coach availability + rate -----------------------------------------------------------------

export function PrivateCoachRoute() {
  const { staffId } = useParams();
  const t = useT();
  const q = usePrivateSessions();
  const coach = q.data?.coaches.find((c) => c.staffId === staffId);
  return (
    <RouteDrawer
      kind="availability"
      ariaLabel={t("console.enrollment.privateSessions.editAvailability")}
      size="md"
    >
      {q.isError ? (
        <ResourceDrawer hideCancel title={t("console.enrollment.privateSessions.editAvailability")}>
          <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
        </ResourceDrawer>
      ) : !coach || !q.data ? (
        <ResourceDrawer
          hideCancel
          title={
            q.isPending
              ? t("console.enrollment.privateSessions.editAvailability")
              : t("console.enrollment.privateSessions.notFound")
          }
        >
          {q.isPending ? (
            <FormSkeleton label={t("console.enrollment.privateSessions.loadingAvailability")} />
          ) : null}
        </ResourceDrawer>
      ) : !q.data.can.book ? (
        <ResourceDrawer hideCancel title={coach.name}>
          <p className="text-muted">{t("console.enrollment.privateSessions.noEditPermission")}</p>
        </ResourceDrawer>
      ) : (
        <CoachEditor key={coach.staffId} coach={coach} />
      )}
    </RouteDrawer>
  );
}

function CoachEditor({ coach }: { coach: PrivateCoachView }) {
  const t = useT();
  const navigate = useNavigate();
  const weekdays = useWeekdays();
  const save = useSavePrivateCoach();
  const currency = coach.hourlyRate.currency;
  // Seeded once per coach (keyed by staffId), so a background refetch never wipes an edit.
  const [initial] = useState(() => coachForm(coach));
  const [form, setForm] = useState<CoachForm>(initial);
  const [tried, setTried] = useState(false);
  const problems = coachFormProblems(form, currency);
  const isDirty = !sameCoachForm(form, initial);

  const setWindow = (index: number, patch: Partial<CoachForm["windows"][number]>) =>
    setForm((f) => ({
      ...f,
      windows: f.windows.map((w, i) => (i === index ? { ...w, ...patch } : w)),
    }));

  const submit = async () => {
    setTried(true);
    if (problems.windows || problems.rate) return;
    try {
      await save.mutateAsync({ staffId: coach.staffId, ...coachSaveInput(form, currency) });
      notify.success(t("console.enrollment.privateSessions.availabilitySaved"));
      void navigate("/schedule/private-sessions?view=availability", {
        state: { isSubmitSuccessful: true },
      });
    } catch (e) {
      notify.danger(t("console.enrollment.privateSessions.couldntSaveAvailability"), {
        description: errorMessage(e),
      });
    }
  };

  return (
    <ResourceDrawer
      cancelLabel={t("console.enrollment.privateSessions.close")}
      primary={{
        form: "private-coach",
        label: t("console.enrollment.privateSessions.saveAvailability"),
        isPending: save.isPending,
        isDisabled: !isDirty,
      }}
      subtitle={t("console.enrollment.privateSessions.editSubtitle")}
      title={t("console.enrollment.privateSessions.editTitle", { coach: coach.name })}
    >
      <RouteOverlayForm
        className="space-y-6"
        id="private-coach"
        isDirty={isDirty}
        onSubmit={() => void submit()}
      >
        <DrawerSection title={t("console.enrollment.privateSessions.rate", { currency })}>
          <TextField
            isInvalid={tried && problems.rate}
            value={form.rate}
            onChange={(rate) => setForm((f) => ({ ...f, rate }))}
          >
            <Label className="sr-only">
              {t("console.enrollment.privateSessions.rate", { currency })}
            </Label>
            <Input inputMode="decimal" />
            <Description>{t("console.enrollment.privateSessions.rateHint")}</Description>
            <FieldError>{t("console.enrollment.privateSessions.rateInvalid")}</FieldError>
          </TextField>
        </DrawerSection>
        <DrawerSection title={t("console.enrollment.privateSessions.weeklyAvailability")}>
          {tried && problems.windows ? (
            <p className="type-small mb-2 text-danger" role="alert">
              {t("console.enrollment.privateSessions.windowsInvalid")}
            </p>
          ) : null}
          <ul className="divide-y divide-separator">
            {weekdays.map((day, i) => {
              const weekday = i + 1;
              const rows = form.windows
                .map((w, index) => ({ w, index }))
                .filter((x) => x.w.weekday === weekday);
              return (
                <li key={day} className="flex items-start gap-3 py-2">
                  <span className="type-small w-10 shrink-0 pt-2 font-semibold">{day}</span>
                  <div className="min-w-0 flex-1 space-y-2">
                    {rows.length ? (
                      rows.map(({ w, index }) => (
                        <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                          <ClockField
                            hideLabel
                            isInvalid={tried && problems.windows}
                            label={t("console.enrollment.privateSessions.windowFrom", { day })}
                            value={w.from}
                            onChange={(from) => setWindow(index, { from })}
                          />
                          <ClockField
                            hideLabel
                            isInvalid={tried && problems.windows}
                            label={t("console.enrollment.privateSessions.windowTo", { day })}
                            value={w.to}
                            onChange={(to) => setWindow(index, { to })}
                          />
                          <Button
                            isIconOnly
                            aria-label={t("console.enrollment.privateSessions.removeWindow", {
                              day,
                              from: w.from,
                              to: w.to,
                            })}
                            variant="ghost"
                            onPress={() =>
                              setForm((f) => ({
                                ...f,
                                windows: f.windows.filter((_, k) => k !== index),
                              }))
                            }
                          >
                            <TrashBin aria-hidden />
                          </Button>
                        </div>
                      ))
                    ) : (
                      <p className="type-small pt-2 text-muted">
                        {t("console.enrollment.privateSessions.notAvailableDay")}
                      </p>
                    )}
                  </div>
                  <Button
                    isIconOnly
                    aria-label={t("console.enrollment.privateSessions.addWindow", { day })}
                    variant="secondary"
                    onPress={() =>
                      setForm((f) => ({
                        ...f,
                        windows: [...f.windows, nextWindow(f.windows, weekday)],
                      }))
                    }
                  >
                    <Plus aria-hidden />
                  </Button>
                </li>
              );
            })}
          </ul>
        </DrawerSection>
      </RouteOverlayForm>
    </ResourceDrawer>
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

const bookFlow = (t: Translate, weekdays: readonly string[]) =>
  defineCreateFlow<BookValues, BookData>({
    id: "private-sessions.book",
    resource: "facility-bookings",
    tier: "drawer",
    module: "M11",
    title: t("console.enrollment.privateSessions.bookTitle"),
    description: t("console.enrollment.privateSessions.bookDescription"),
    submitLabel: t("console.enrollment.privateSessions.bookSession"),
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
        title: t("console.enrollment.privateSessions.stepWhen"),
        fields: (d, v) => {
          const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
          const times = timeOptions(coach, v.date, Number(v.duration));
          return [
            {
              name: "staffId",
              label: t("console.enrollment.privateSessions.coach"),
              kind: "select",
              required: true,
              options: d.board.coaches
                .filter((c) => c.availability.length)
                .map((c) => ({
                  id: c.staffId,
                  label: c.name,
                  description: c.availability
                    .map((w) => `${weekdays[w.weekday - 1]} ${w.from}–${w.to}`)
                    .join(" · "),
                })),
            },
            {
              name: "duration",
              label: t("console.enrollment.privateSessions.length"),
              kind: "select",
              required: true,
              options: [
                { id: "30", label: t("console.enrollment.privateSessions.min30") },
                { id: "45", label: t("console.enrollment.privateSessions.min45") },
                { id: "60", label: t("console.enrollment.privateSessions.hour1") },
                { id: "90", label: t("console.enrollment.privateSessions.hour1half") },
              ],
            },
            {
              name: "date",
              label: t("console.enrollment.privateSessions.date"),
              kind: "date",
              required: true,
            },
            {
              name: "time",
              label: t("console.enrollment.privateSessions.start"),
              kind: "select",
              required: true,
              description:
                coach && v.date && !times.length
                  ? t("console.enrollment.privateSessions.notAvailable", { coach: coach.name })
                  : t("console.enrollment.privateSessions.academyTime"),
              options: times,
            },
          ];
        },
        validate: (v, d): Record<string, string> => {
          const e: Record<string, string> = {};
          if (!v.staffId) e.staffId = t("console.enrollment.privateSessions.chooseCoach");
          if (!v.date) e.date = t("console.enrollment.privateSessions.chooseDate");
          else if (v.date < academyToday())
            e.date = t("console.enrollment.privateSessions.todayOrLater");
          const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
          if (
            !v.time ||
            !timeOptions(coach, v.date, Number(v.duration)).some((x) => x.id === v.time)
          )
            e.time = t("console.enrollment.privateSessions.startInside");
          return e;
        },
      },
      {
        id: "who",
        title: t("console.enrollment.privateSessions.athletes"),
        fields: (d) => [
          {
            name: "athleteIds",
            label: t("console.enrollment.privateSessions.athletes"),
            kind: "multiselect",
            required: true,
            description: t("console.enrollment.privateSessions.athletesHint"),
            options: d.athletes.map((a) => ({ id: a.id, label: a.label, group: a.group })),
          },
          {
            name: "charge",
            help: fieldHelp("privateSession", "charge"),
            label: t("console.enrollment.privateSessions.invoiceFamily"),
            kind: "switch",
            description: t("console.enrollment.privateSessions.invoiceFamilyHint"),
          },
          {
            name: "note",
            label: t("console.enrollment.privateSessions.noteForCoach"),
            kind: "textarea",
          },
        ],
        validate: (v): Record<string, string> =>
          !v.athleteIds.length
            ? { athleteIds: t("console.enrollment.privateSessions.chooseAthlete") }
            : v.athleteIds.length > 4
              ? { athleteIds: t("console.enrollment.privateSessions.fourMax") }
              : {},
        summarize: (v, d) => {
          const coach = d.board.coaches.find((c) => c.staffId === v.staffId);
          const price = coach
            ? privateSessionPrice(coach.hourlyRate, Number(v.duration), v.athleteIds.length)
            : null;
          return [
            {
              label: t("console.enrollment.privateSessions.athletes"),
              value: v.athleteIds
                .map((id) => d.athletes.find((a) => a.id === id)?.label ?? id)
                .join(", "),
            },
            {
              label: t("console.enrollment.privateSessions.price"),
              value:
                !v.charge || !price
                  ? t("console.enrollment.privateSessions.freeNoInvoice")
                  : v.athleteIds.length > 1
                    ? t("console.enrollment.privateSessions.pricePerFamily", {
                        price: formatMoney(price),
                        perFamily: formatMoney({
                          ...price,
                          amountMinor: Math.round(price.amountMinor / v.athleteIds.length),
                        }),
                      })
                    : t("console.enrollment.privateSessions.priceInvoiced", {
                        price: formatMoney(price),
                      }),
            },
          ];
        },
      },
    ],
  });

export function PrivateBookingCreateRoute() {
  const t = useT();
  const weekdays = useWeekdays();
  const flow = useMemo(() => bookFlow(t, weekdays), [t, weekdays]);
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
              group: a.teams[0]?.name ?? t("console.enrollment.privateSessions.noTeam"),
            })),
        }
      : undefined;
  return (
    <CreateFlow
      data={data}
      flow={flow}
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
        notify.success(t("console.enrollment.privateSessions.booked"), {
          description: b.payment?.invoices.length
            ? t("console.enrollment.privateSessions.invoicesRaised", {
                count: b.payment.invoices.length,
              })
            : `${b.coach.name} · ${when(b)}`,
        });
        return { to: `/schedule/private-sessions/${b.id}` };
      }}
    />
  );
}
