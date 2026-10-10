import { useT } from "@/lib/i18n";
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
import {
  errorMessage,
  Field,
  ResourceTable,
  useResource,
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
import { EmptyNote } from "../ui";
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

  if (!view.can)
    return (
      <PageShell title="Facility bookings" variant="list">
        <EmptyNote title="No access">Your role can't see facility bookings.</EmptyNote>
      </PageShell>
    );

  const columns: ResourceColumn<FacilityBookingView>[] = [
    {
      id: "title",
      header: "Booking",
      isPrimary: true,
      sortable: true,
      value: (b) => b.title,
      cell: (b) => (
        <span className="block min-w-0">
          <span className="block truncate font-semibold">{b.title}</span>
          <span className="type-small text-muted">
            {b.kind === "hold" ? "Internal hold" : "Hire"}
          </span>
        </span>
      ),
    },
    { id: "space", header: "Space", sortable: true, card: "subtitle", value: (b) => b.label },
    {
      id: "when",
      header: "When",
      sortable: true,
      card: "field",
      value: (b) => b.start,
      cell: (b) => <span className="type-data">{formatSlot(b.start, b.end, b.timeZone)}</span>,
    },
    {
      id: "hirer",
      header: "For",
      card: "field",
      value: (b) => (b.customer.kind === "internal" ? b.customer.label : b.customer.name),
    },
    {
      id: "people",
      header: "People",
      align: "end",
      defaultHidden: true,
      value: (b) => b.headcount,
    },
    {
      id: "price",
      header: "Price",
      align: "end",
      value: (b) => b.quote?.totalMinor ?? null,
      cell: (b) => (
        <span className="type-data">
          {b.quote ? minor(b.quote.totalMinor, b.quote.currency) : "—"}
        </span>
      ),
    },
    {
      id: "order",
      header: "Order",
      value: (b) => b.orderNumber ?? (b.kind === "hire" && b.quote ? "Offline" : "—"),
    },
    {
      id: "status",
      header: "Status",
      sortable: true,
      card: "status",
      value: (b) => BOOKING_PILL[b.status].label,
      cell: (b) => <BookingStatusPill status={b.status} />,
    },
  ];

  const rowActions: RowAction<FacilityBookingView>[] = [
    ...(book.can
      ? [
          {
            id: "cancel",
            label: "Cancel booking",
            tone: "danger" as const,
            onAction: (b: FacilityBookingView) => setCancelling(b),
          },
        ]
      : []),
    {
      id: "order",
      label: "Open order",
      onAction: (b) =>
        void (b.orderId
          ? navigate(`/orders/${b.orderId}`)
          : notify.info("No order — held or billed offline")),
    },
  ];

  return (
    <PageShell
      actions={
        book.can ? (
          <Button variant="primary" onPress={() => setCreating(true)}>
            New booking
          </Button>
        ) : null
      }
      description="Internal holds and hires, checked against sessions, other bookings, closures and opening hours."
      title="Facility bookings"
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
        ariaLabel="Facility bookings"
        columns={columns}
        csvFilename="facility-bookings"
        empty={{
          title: "No bookings",
          description: "Holds and hires for the next 60 days show here.",
          pictogram: "venue",
        }}
        filters={[
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: STATUSES.map((s) => ({ id: s, label: BOOKING_PILL[s].label })),
            match: (b, v) => b.status === v,
          },
          {
            id: "kind",
            label: "Type",
            allLabel: "Holds and hires",
            options: [
              { id: "hold", label: "Holds" },
              { id: "hire", label: "Hires" },
            ],
            match: (b, v) => b.kind === v,
          },
        ]}
        getRowId={(b) => b.id}
        initialSort={{ column: "when", direction: "ascending" }}
        resource={resource}
        rowActions={rowActions}
        searchPlaceholder="Title, space or hirer"
      />
      <OverlaySheet ariaLabel="New booking" isOpen={creating} size="lg" onOpenChange={setCreating}>
        {creating ? <NewBookingDrawer /> : null}
      </OverlaySheet>
      <NotePrompt
        required
        confirmLabel="Cancel booking"
        description={
          cancelling?.orderNumber
            ? `An unpaid order (${cancelling.orderNumber}) is voided. A paid one must be refunded first.`
            : "The hirer sees this reason."
        }
        isOpen={cancelling !== null}
        label="Reason"
        title={cancelling ? `Cancel "${cancelling.title}"` : "Cancel booking"}
        tone="danger"
        onOpenChange={(o) => !o && setCancelling(null)}
        onSubmit={async (reason) => {
          try {
            await cancel.mutateAsync({ bookingId: cancelling!.id, reason });
            notify.success("Booking cancelled");
          } catch (e) {
            notify.danger("Couldn't cancel", { description: errorMessage(e) });
          }
        }}
      />
    </PageShell>
  );
}

// --- new booking ----------------------------------------------------------------------------------

function NewBookingDrawer() {
  const layer = useOverlayLayer();
  const facilities = useFacilities();
  const payers = useAdminPayers();
  const create = useCreateFacilityBooking();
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
    facilities.data?.facilities.find((f) => f.resource.id === resourceId)?.timeZone ?? "Asia/Dubai";

  const tomorrow = isoToWall(new Date(Date.now() + DAY).toISOString(), "Asia/Dubai").slice(0, 10);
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
          ? `Booked — ${b.orderNumber} sent to ${b.customer.kind === "member" ? b.customer.name : "the hirer"}`
          : "Booked",
      );
      layer.forceClose();
    } catch (e) {
      notify.danger("Couldn't book", { description: errorMessage(e) });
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
        label: values.kind === "hold" ? "Hold space" : "Book hire",
        onPress: () => void submit(),
        isPending: create.isPending,
        isDisabled: !!check?.blocked || (!!check?.needsAcknowledgement && !ack),
      }}
      subtitle="Checked live against sessions, other bookings, closures and opening hours."
      title="New booking"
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

        <DrawerSection title="Check">
          {!draft ? (
            <p className="type-small text-muted">Choose a space and times.</p>
          ) : preview.isFetching && !check ? (
            <p className="type-small text-muted">Checking…</p>
          ) : check ? (
            <div className="grid gap-2">
              {check.issues.length === 0 ? (
                <p className="type-small text-success">Free — no clashes.</p>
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
                    <span className="text-sm">Book anyway</span>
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
