import type { OfferView } from "@academorix/api";
import {
  useAdminOffers,
  useExtendOffer,
  useRespondOffer,
  useWithdrawOffer,
} from "@academorix/api/react";
import {
  formatMoney,
  OFFER_STATUS_LABELS,
  type OfferId,
  type OfferStatus,
} from "@academorix/domain";

import { useState } from "react";

import { NotePrompt } from "../commerce/kit";
import { notify } from "@/components/platform/notify";
import {
  ResourcePageHeader,
  ResourceTable,
  runWithToast,
  useResource,
  type ResourceColumn,
  type RowAction,
} from "../crud";
import { ALL } from "../filters";
import { Countdown, formatDateTime, OfferChip } from "./kit";

/*
 * /enrollment/offers — every place offer: open ones first, soonest deadline first, with a
 * live countdown (refetched each minute; the server expires them). Accepted offers show
 * the first invoice — the payment link the family pays to confirm the place. Staff can
 * withdraw, extend, or record the family's answer on their behalf (phoned in).
 */

const STATES: readonly OfferStatus[] = ["sent", "accepted", "declined", "expired", "withdrawn"];

const COLUMNS: readonly ResourceColumn<OfferView>[] = [
  {
    id: "child",
    header: "Child",
    isPrimary: true,
    sortable: true,
    value: (o) => o.childName,
    cell: (o) => (
      <span>
        <span className="font-medium">{o.childName}</span>
        <span className="type-small block text-muted">{o.guardianName}</span>
      </span>
    ),
  },
  { id: "team", header: "Team", sortable: true, card: "subtitle", value: (o) => o.teamName },
  {
    id: "state",
    header: "Status",
    sortable: true,
    card: "status",
    value: (o) => OFFER_STATUS_LABELS[o.state],
    cell: (o) => <OfferChip state={o.state} />,
  },
  {
    id: "deadline",
    header: "Time left",
    sortable: true,
    card: "field",
    value: (o) => (o.state === "sent" ? o.expiresAt : ""),
    cell: (o) => <Countdown offer={o} />,
  },
  {
    id: "expiresAt",
    header: "Deadline",
    sortable: true,
    value: (o) => o.expiresAt,
    cell: (o) => <span className="type-data whitespace-nowrap">{formatDateTime(o.expiresAt)}</span>,
  },
  {
    id: "payment",
    header: "Payment link",
    card: "field",
    value: (o) => o.payLink?.number ?? "",
    cell: (o) =>
      o.payLink ? (
        <span className="whitespace-nowrap">
          <span className="type-data">{o.payLink.number}</span>
          <span className="type-small block text-muted">
            {formatMoney(o.payLink.amountDue)} ·{" "}
            {o.payLink.status === "paid" ? "Paid" : "Awaiting payment"}
          </span>
        </span>
      ) : o.plan ? (
        <span className="type-small text-muted">
          {o.plan.name} · {formatMoney(o.plan.price)}
        </span>
      ) : (
        <span className="text-muted">—</span>
      ),
  },
  {
    id: "origin",
    header: "Sent",
    value: (o) => `${o.origin === "auto" ? "Auto" : "Manual"} ${o.sentAt}`,
    cell: (o) => (
      <span className="whitespace-nowrap">
        {formatDateTime(o.sentAt)}
        <span className="type-small block text-muted">
          {o.origin === "auto" ? "Auto-offer" : "Sent by staff"}
        </span>
      </span>
    ),
  },
  { id: "reason", header: "Note", defaultHidden: true, value: (o) => o.reason ?? "" },
];

/** Row actions apply to every row; the server's `can` decides per offer. */
function onlyOpen(
  o: OfferView,
  allowed: boolean,
  run: () => void | Promise<unknown>,
): void | Promise<unknown> {
  if (allowed) return run();
  notify.danger(
    o.state === "sent"
      ? "Your role can't change offers."
      : `This offer is ${OFFER_STATUS_LABELS[o.state].toLowerCase()}.`,
  );
}

export function OffersView() {
  const list = useAdminOffers();
  const offers = useResource<OfferView>({ noun: "offer", plural: "offers", module: "M4", list });
  const withdraw = useWithdrawOffer();
  const extend = useExtendOffer();
  const respond = useRespondOffer();
  const [state, setState] = useState<string>("sent");
  const [withdrawing, setWithdrawing] = useState<OfferView | null>(null);
  const [declining, setDeclining] = useState<OfferView | null>(null);

  const rowActions: RowAction<OfferView>[] = [
    {
      id: "accept",
      label: "Record acceptance",
      onAction: (o) =>
        onlyOpen(o, o.can.respondOnBehalf, () =>
          runWithToast(
            () =>
              respond.mutateAsync({
                offerId: o.id as OfferId,
                accept: true,
                reason: "Accepted by phone",
              }),
            `${o.childName} placed on ${o.teamName} — first invoice issued`,
          ),
        ),
      confirm: (o) => ({
        title: "Record that the family accepted?",
        body: `${o.childName} joins ${o.teamName} and ${o.guardianName} gets the first invoice to pay.`,
        confirmLabel: "Record acceptance",
        tone: "default",
      }),
    },
    {
      id: "decline",
      label: "Record decline",
      onAction: (o) => onlyOpen(o, o.can.respondOnBehalf, () => setDeclining(o)),
    },
    {
      id: "extend",
      label: "Extend by 2 days",
      onAction: (o) =>
        onlyOpen(o, o.can.extend, () =>
          runWithToast(
            () =>
              extend.mutateAsync({
                offerId: o.id as OfferId,
                expiresAt: new Date(Date.parse(o.expiresAt) + 2 * 86_400_000).toISOString(),
              }),
            "Deadline extended",
          ),
        ),
    },
    {
      id: "withdraw",
      label: "Withdraw",
      tone: "danger",
      onAction: (o) => onlyOpen(o, o.can.withdraw, () => setWithdrawing(o)),
    },
  ];

  const open = (offers.rows ?? []).filter((o) => o.state === "sent");
  const urgent = open.filter((o) => o.countdown?.urgent).length;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={offers.rows?.length}
        description={
          <>
            Places offered from the waitlists. A family has until the deadline to accept; an
            unanswered offer expires and the place goes to the next child in line.{" "}
            {open.length
              ? `${open.length} open${urgent ? `, ${urgent} on the last day` : ""}.`
              : "No open offers."}
          </>
        }
        module="M4"
        status="live"
        title="Offers"
      />
      <ResourceTable
        ariaLabel="Offers"
        columns={COLUMNS}
        csvFilename="offers"
        empty={{
          title: "No offers yet",
          description: "Offers appear when a waitlisted child is offered a place.",
          pictogram: "next",
        }}
        filters={[
          {
            id: "state",
            label: "Status",
            allLabel: "All offers",
            options: STATES.map((s) => ({
              id: s,
              label: s === "sent" ? "Open" : OFFER_STATUS_LABELS[s],
            })),
            value: state,
            onChange: setState,
            match: (o, v) => v === ALL || o.state === v,
          },
        ]}
        getRowId={(o) => o.id}
        initialSort={{
          column: state === "sent" ? "expiresAt" : "origin",
          direction: state === "sent" ? "ascending" : "descending",
        }}
        resource={offers}
        rowActions={rowActions}
        searchPlaceholder="Child, guardian or team"
        selectable={false}
      />
      <NotePrompt
        required
        confirmLabel="Withdraw offer"
        description="The place goes to the next child on the waitlist."
        isOpen={withdrawing !== null}
        label="Why is it withdrawn?"
        title={`Withdraw ${withdrawing?.childName ?? ""}'s offer`}
        tone="danger"
        onOpenChange={(v) => !v && setWithdrawing(null)}
        onSubmit={(reason) =>
          runWithToast(
            () => withdraw.mutateAsync({ offerId: withdrawing!.id as OfferId, reason }),
            "Offer withdrawn",
          )
        }
      />
      <NotePrompt
        confirmLabel="Record decline"
        description="Recorded on the family's behalf. The place is offered to the next child in line."
        isOpen={declining !== null}
        label="Reason (optional)"
        title={`${declining?.guardianName ?? "The family"} declined`}
        onOpenChange={(v) => !v && setDeclining(null)}
        onSubmit={(reason) =>
          runWithToast(
            () =>
              respond.mutateAsync({
                offerId: declining!.id as OfferId,
                accept: false,
                reason: reason || undefined,
              }),
            "Decline recorded",
          )
        }
      />
    </div>
  );
}
