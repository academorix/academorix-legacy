import { EmptyState } from "@/components/platform/empty-state";
import { useT } from "@/components/i18n/i18n";
import { ResourceKpis } from "@/components/platform";
import type { FacilityBookingDraft, FacilityBookingView } from "@academorix/api";
import {
  useAdminPayers,
  useCancelFacilityBooking,
  useCreateFacilityBooking,
  useFacilities,
  useFacilityBookingPreview,
  useFacilityBookings,
} from "@academorix/api/react";
import type { FacilityBookingStatus, Id } from "@academorix/domain";
import { facilityBookingForm, type FacilityBookingValues } from "@academorix/forms/schemas";
import { Button, Checkbox } from "@heroui/react";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";

import { NotePrompt } from "../commerce/kit";
import { DepositChip, DepositSettleDialog } from "./hires-view";
import {
  errorMessage,
  Field,
  ResourceTable,
  runBulk,
  useResource,
  type BulkAction,
  type FieldValue,
  type FormField,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import {
  DrawerSection,
  OverlayForm,
  OverlaySheet,
  ResourceDrawer,
  useOverlayLayer,
} from "../drawer";
import { PageShell } from "../layout";
import { notify } from "@/components/platform/notify";
import { useAcademyDefaults } from "@/hooks/use-academy-defaults";
import { CheckingLine } from "../ui";
import {
  BookingStatusPill,
  BOOKING_PILL,
  formatSlot,
  isoToWall,
  minor,
  quoteSummary,
  useIamCan,
  wallToIso,
} from "./kit";
import { useNow } from "@/hooks/use-now";

/*
 * /schedule/bookings — Facility bookings (M11): internal holds and hires, next 60 days by
 * default. "New booking" is a drawer whose live check runs the scheduling conflict engine on
 * every change (sessions, other bookings, closures, hours) and prices a hire; a member hire
 * is billed through a commerce order, an external hire offline.
 */

const DAY = 86_400_000;
const STATUSES: readonly FacilityBookingStatus[] = [
  "held",
  "pending_payment",
  "confirmed",
  "cancelled",
];

export function BookingsView() {
  const t = useT();
  const view = useIamCan("facilities.view");
  const book = useIamCan("facilities.book");
  const navigate = useNavigate();
  const [range] = useState(() => {
    const from = new Date(Date.now() - 7 * DAY).toISOString();
    return { from, to: new Date(Date.now() + 60 * DAY).toISOString() };
  });
  const list = useFacilityBookings(range);
  const resource = useResource<FacilityBookingView>({
    noun: "booking",
    plural: "bookings",
    module: "M11",
    list,
  });
  const cancel = useCancelFacilityBooking();
  const [creating, setCreating] = useState(false);
  const [cancelling, setCancelling] = useState<FacilityBookingView | null>(null);
  const [cancellingMany, setCancellingMany] = useState<readonly FacilityBookingView[] | null>(null);
  const [settling, setSettling] = useState<FacilityBookingView | null>(null);

  if (!view.can)
    return (
      <PageShell title={t("nav.item.bookings")} variant="list">
        <EmptyState
          title={t("console.rest.facilities.noAccess")}
          why={t("console.facilities.bookings.yourRoleCanTSee")}
        />
      </PageShell>
    );

  const columns: ResourceColumn<FacilityBookingView>[] = [
    {
      id: "title",
      header: t("console.facilities.bookings.booking"),
      isPrimary: true,
      sortable: true,
      value: (b) => b.title,
      cell: (b) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{b.title}</span>
          <span className="type-small text-muted">
            {b.kind === "hold"
              ? t("console.facilities.bookings.internalHold")
              : t("console.facilities.bookings.hire")}
          </span>
        </span>
      ),
    },
    {
      id: "space",
      header: t("console.rest.facilities.col.space"),
      sortable: true,
      card: "subtitle",
      value: (b) => b.label,
    },
    {
      id: "when",
      header: t("console.care.safety.settings.when"),
      sortable: true,
      card: "field",
      value: (b) => b.start,
      cell: (b) => <span className="type-data">{formatSlot(b.start, b.end, b.timeZone)}</span>,
    },
    {
      id: "hirer",
      header: t("support.grant.duration"),
      card: "field",
      // A hirer cleared by the retention job (24 months after the hire) shows as "hirer removed", never the placeholder.
      value: (b) =>
        b.customer.kind === "internal"
          ? b.customer.label
          : b.customer.kind === "external" && b.customer.removed
            ? t("console.facilities.hirerRemoved")
            : b.customer.name,
    },
    {
      id: "people",
      header: t("console.care.care.messages.people"),
      align: "end",
      defaultHidden: true,
      value: (b) => b.headcount,
    },
    {
      id: "price",
      header: t("console.enrollment.domain.lostReason.price"),
      align: "end",
      value: (b) => b.quote?.totalMinor ?? null,
      cell: (b) => (
        <span className="type-data">
          {b.quote ? minor(b.quote.totalMinor, b.quote.currency) : "—"}
        </span>
      ),
    },
    {
      id: "deposit",
      header: t("console.facilities.hires.depositLabel"),
      value: (b) => b.deposit?.status ?? null,
      cell: (b) =>
        b.deposit ? (
          <span className="flex items-center gap-2">
            <span className="type-data">{minor(b.deposit.amountMinor, b.deposit.currency)}</span>
            <DepositChip status={b.deposit.status} />
          </span>
        ) : (
          "—"
        ),
    },
    {
      id: "order",
      header: t("console.commerce.cases.col.order"),
      value: (b) => b.orderNumber ?? (b.kind === "hire" && b.quote ? "Offline" : "—"),
    },
    {
      id: "status",
      header: t("console.goals.fact.status"),
      sortable: true,
      card: "status",
      value: (b) => t(BOOKING_PILL[b.status].label),
      cell: (b) => <BookingStatusPill status={b.status} />,
    },
  ];

  const rowActions: RowAction<FacilityBookingView>[] = [
    ...(book.can
      ? [
          {
            id: "cancel",
            label: t("mobile.facilities.cancelBooking"),
            tone: "danger" as const,
            onAction: (b: FacilityBookingView) => setCancelling(b),
          },
        ]
      : []),
    {
      id: "deposit",
      label: t("console.facilities.hires.settle"),
      isAvailable: (b: FacilityBookingView) => !!b.deposit?.canSettle,
      onAction: (b: FacilityBookingView) => setSettling(b),
    },
    {
      id: "order",
      label: t("console.commerce.refunds.openOrder"),
      onAction: (b) =>
        void (b.orderId
          ? navigate(`/commerce/orders/${b.orderId}`)
          : notify.info(t("console.facilities.bookings.noOrder"))),
    },
  ];

  // Cancel many with one reason the hirers see; already-cancelled bookings are skipped and the
  // server checks each one (an unpaid order is voided with it, as for a single cancel).
  const bulkActions: readonly BulkAction<FacilityBookingView>[] = book.can
    ? [
        {
          id: "cancel",
          label: t("mobile.facilities.cancelBooking"),
          tone: "danger",
          onAction: (picked) => {
            const live = picked.filter((b) => b.status !== "cancelled");
            if (live.length === 0) notify.warning(t("console.bulk.result.none"));
            else setCancellingMany(live);
          },
        },
      ]
    : [];

  return (
    <PageShell
      actions={
        book.can ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            {t("console.facilities.bookings.newBooking")}
          </Button>
        ) : null
      }
      description={t("console.facilities.bookings.internalHoldsAndHiresChecked")}
      title={t("nav.item.bookings")}
      variant="list"
    >
      <ResourceKpis
        items={[
          {
            id: "total",
            label: t("console.facilities.bookings.kpi.total"),
            value: (r) => r.length,
          },
          {
            id: "confirmed",
            label: t("console.facilities.bookings.kpi.confirmed"),
            value: (r) => r.filter((x) => x.status === "confirmed").length,
          },
          {
            id: "pending",
            label: t("console.facilities.bookings.kpi.pending"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "pending_payment").length,
          },
          {
            id: "held",
            label: t("console.facilities.bookings.kpi.held"),
            value: (r) => r.filter((x) => x.status === "held").length,
          },
        ]}
        label={t("console.facilities.bookings.kpi.label")}
        rows={resource.rows}
      />
      <ResourceTable
        ariaLabel={t("nav.item.bookings")}
        columns={columns}
        csvFilename="facility-bookings"
        empty={{
          title: t("console.facilities.bookings.noBookings"),
          description: t("console.facilities.bookings.holdsAndHiresForThe"),
          pictogram: "venue",
        }}
        filters={[
          {
            id: "status",
            label: t("console.goals.fact.status"),
            allLabel: t("console.facilities.bookings.allStatuses"),
            options: STATUSES.map((s) => ({ id: s, label: t(BOOKING_PILL[s].label) })),
            match: (b, v) => b.status === v,
          },
          {
            id: "kind",
            label: t("console.matches.filter.type"),
            allLabel: t("console.facilities.bookings.holdsAndHires"),
            options: [
              { id: "hold", label: t("console.rest.facilities.col.holds") },
              { id: "hire", label: t("console.rest.facilities.col.hires") },
            ],
            match: (b, v) => b.kind === v,
          },
        ]}
        bulkActions={bulkActions}
        getRowId={(b) => b.id}
        initialSort={{ column: "when", direction: "ascending" }}
        resource={resource}
        rowActions={rowActions}
        searchPlaceholder={t("console.facilities.bookings.titleSpaceOrHirer")}
      />
      <NotePrompt
        required
        confirmLabel={t("console.facilities.bookings.cancelBooking")}
        description={t("console.facilities.bookings.bulkCancelHint")}
        isOpen={cancellingMany !== null}
        label={t("console.goals.reason")}
        title={t("console.facilities.bookings.bulkCancelTitle", {
          count: cancellingMany?.length ?? 0,
        })}
        tone="danger"
        onOpenChange={(o) => !o && setCancellingMany(null)}
        onSubmit={(reason) =>
          runBulk(t, cancellingMany ?? [], (b) => cancel.mutateAsync({ bookingId: b.id, reason }), {
            done: (count) => t("console.facilities.bookings.cancelledBulk", { count }),
          })
        }
      />
      <OverlaySheet
        ariaLabel={t("console.facilities.bookings.newBooking")}
        isOpen={creating}
        size="lg"
        onOpenChange={setCreating}
      >
        {creating ? <NewBookingDrawer /> : null}
      </OverlaySheet>
      {settling ? (
        <DepositSettleDialog booking={settling} onClose={() => setSettling(null)} />
      ) : null}
      <NotePrompt
        required
        confirmLabel={t("console.facilities.bookings.cancelBooking")}
        description={
          cancelling?.orderNumber
            ? t("console.facilities.bookings.unpaidOrderVoided", { order: cancelling.orderNumber })
            : t("console.facilities.bookings.hirerSeesReason")
        }
        isOpen={cancelling !== null}
        label={t("console.goals.reason")}
        title={
          cancelling
            ? t("console.facilities.bookings.cancelTitle", { title: cancelling.title })
            : t("console.facilities.bookings.cancelBooking")
        }
        tone="danger"
        onOpenChange={(o) => !o && setCancelling(null)}
        onSubmit={async (reason) => {
          try {
            await cancel.mutateAsync({ bookingId: cancelling!.id, reason });
            notify.success(t("console.facilities.bookings.cancelled"));
          } catch (e) {
            notify.danger(t("console.facilities.bookings.couldntCancel"), {
              description: errorMessage(e),
            });
          }
        }}
      />
    </PageShell>
  );
}

// --- new booking ----------------------------------------------------------------------------------

function NewBookingDrawer() {
  const openedAt = useNow();
  const t = useT();
  const layer = useOverlayLayer();
  const facilities = useFacilities();
  const payers = useAdminPayers();
  const create = useCreateFacilityBooking();
  const academyZone = useAcademyDefaults().timezone;
  const spaces = useMemo(
    () =>
      (facilities.data?.facilities ?? []).map((f) => ({
        id: f.resource.id,
        // "25m Pool · Lane 1" exists at two branches — name the branch below the venue level.
        label: f.depth >= 2 ? `${f.label} — ${f.branchName}` : f.label,
      })),
    [facilities.data],
  );
  const members = useMemo(
    () => (payers.data ?? []).map((p) => ({ id: p.userId, label: p.name })),
    [payers.data],
  );
  const ctx = { spaces, members };
  const tzOf = (resourceId: string) =>
    facilities.data?.facilities.find((f) => f.resource.id === resourceId)?.timeZone ?? academyZone;

  const tomorrow = isoToWall(new Date(openedAt + DAY).toISOString(), academyZone).slice(0, 10);
  const [initial] = useState<FacilityBookingValues>(() => ({
    resourceId: "",
    kind: "hire",
    title: "",
    start: `${tomorrow}T18:00`,
    end: `${tomorrow}T19:00`,
    headcount: 10,
    customerKind: "external",
    memberUserId: null,
    hirerName: "",
    hirerEmail: "",
    hirerPhone: "",
  }));
  const [values, setValues] = useState<FacilityBookingValues>(initial);
  // Closing (×, Cancel, Esc, backdrop) asks first once anything differs from the blank form.
  const isDirty = (Object.keys(initial) as (keyof FacilityBookingValues)[]).some(
    (k) => (values[k] ?? null) !== (initial[k] ?? null),
  );
  const [touched, setTouched] = useState(false);
  const [ack, setAck] = useState(false);
  const errors = touched ? facilityBookingForm.validate(values, ctx) : {};

  const draft: FacilityBookingDraft | null =
    values.resourceId && values.start && values.end && values.end > values.start
      ? {
          resourceId: values.resourceId as Id<"resource">,
          kind: values.kind,
          title: values.title || "Booking",
          start: wallToIso(values.start, tzOf(values.resourceId)),
          end: wallToIso(values.end, tzOf(values.resourceId)),
          headcount: Number(values.headcount) || 1,
          customer:
            values.kind === "hold"
              ? { kind: "internal", label: values.title }
              : values.customerKind === "member" && values.memberUserId
                ? { kind: "member", userId: values.memberUserId as Id<"user"> }
                : {
                    kind: "external",
                    name: values.hirerName || "Hirer",
                    email: values.hirerEmail || null,
                    phone: values.hirerPhone || null,
                  },
        }
      : null;
  const preview = useFacilityBookingPreview(draft);
  const check = preview.data?.check;

  const submit = async () => {
    setTouched(true);
    const v = facilityBookingForm.validate(values, ctx);
    if (Object.keys(v).length || !draft) return;
    try {
      const b = await create.mutateAsync({
        ...draft,
        title: values.title.trim(),
        acknowledgeWarnings: ack,
      });
      notify.success(
        b.orderNumber
          ? t("console.facilities.bookings.bookedSent", {
              order: b.orderNumber,
              who:
                b.customer.kind === "member"
                  ? b.customer.name
                  : t("console.facilities.bookings.theHirer"),
            })
          : t("console.facilities.bookings.booked"),
      );
      layer.forceClose();
    } catch (e) {
      notify.danger(t("console.facilities.bookings.couldntBook"), { description: errorMessage(e) });
    }
  };

  const set = (name: keyof FacilityBookingValues) => (v: FieldValue) => {
    setAck(false);
    setValues((s) => {
      const next = { ...s, [name]: name === "headcount" ? Number(v) : v } as FacilityBookingValues;
      if (name === "kind")
        next.customerKind =
          v === "hold" ? "internal" : s.customerKind === "internal" ? "external" : s.customerKind;
      return next;
    });
  };

  return (
    <ResourceDrawer
      primary={{
        label:
          values.kind === "hold"
            ? t("console.facilities.bookings.holdSpace")
            : t("console.facilities.bookings.bookHire"),
        onPress: () => void submit(),
        isPending: create.isPending,
        isDisabled: !!check?.blocked || (!!check?.needsAcknowledgement && !ack),
      }}
      subtitle={t("console.facilities.bookings.checkedLiveAgainstSessionsOther")}
      title={t("console.facilities.bookings.newBooking")}
    >
      {/* Enter doesn't book: the primary button (which honours the clash check) is the only submit. */}
      <OverlayForm
        className="grid gap-5"
        id="new-booking"
        isDirty={isDirty}
        onSubmit={() => undefined}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {facilityBookingForm
            .fieldsFor(ctx)
            .filter((f) => !f.hidden?.(values))
            .map((f) => (
              <div key={f.name} className={f.wide ? "sm:col-span-2" : undefined}>
                <Field
                  error={errors[f.name]}
                  field={f as unknown as FormField}
                  value={(values[f.name as keyof FacilityBookingValues] ?? null) as FieldValue}
                  onBlur={() => undefined}
                  onChange={set(f.name as keyof FacilityBookingValues)}
                />
              </div>
            ))}
        </div>

        <DrawerSection title={t("console.athletes.check.warn")}>
          {!draft ? (
            <p className="type-small text-muted">
              {t("console.facilities.bookings.chooseASpaceAndTimes")}
            </p>
          ) : preview.isFetching && !check ? (
            <CheckingLine>{t("console.signup.slug.checking")}</CheckingLine>
          ) : check ? (
            <div className="grid gap-2">
              {check.issues.length === 0 ? (
                <p className="type-small text-success">
                  {t("console.facilities.bookings.freeNoClashes")}
                </p>
              ) : (
                <ul className="grid gap-1.5" aria-live="polite">
                  {check.issues.map((i, k) => (
                    <li
                      key={k}
                      className={
                        i.severity === "block"
                          ? "type-small text-danger"
                          : "type-small text-warning"
                      }
                    >
                      {i.severity === "block" ? "Blocked: " : "Warning: "}
                      {i.message}
                    </li>
                  ))}
                </ul>
              )}
              {check.needsAcknowledgement ? (
                <Checkbox isSelected={ack} onChange={setAck}>
                  <Checkbox.Content>
                    <Checkbox.Control>
                      <Checkbox.Indicator />
                    </Checkbox.Control>
                    <span className="type-small">
                      {t("console.facilities.bookings.bookAnyway")}
                    </span>
                  </Checkbox.Content>
                </Checkbox>
              ) : null}
              {values.kind === "hire" ? (
                <p className="type-small">
                  Price:{" "}
                  <span className="type-data">{quoteSummary(preview.data?.quote ?? null)}</span>
                  {preview.data?.quote?.lines.length ? (
                    <span className="text-muted">
                      {" "}
                      (
                      {preview.data.quote.lines
                        .map((l) => `${l.band === "peak" ? "peak" : "off-peak"} ${l.minutes}m`)
                        .join(" + ")}
                      ; VAT added on the order)
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          ) : null}
        </DrawerSection>
      </OverlayForm>
    </ResourceDrawer>
  );
}
