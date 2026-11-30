import { ResourceKpis } from "@/components/platform";
import { type OfferView } from "@academorix/api";
import {
  useAdminOffers,
  useExtendOffer,
  useRespondOffer,
  useWithdrawOffer,
} from "@academorix/api/react";
import { formatMoney, type OfferId, type OfferStatus } from "@academorix/domain";
import { useState, useMemo } from "react";
import { useI18n } from "@/components/i18n/i18n";
import { NotePrompt } from "../commerce/kit";
import { notify } from "@/components/platform/notify";
import {
  ResourcePageHeader,
  ResourceTable,
  runBulk,
  runWithToast,
  useResource,
  type ResourceColumn,
} from "../crud";
import { useActionRunner, useDeclareActions, type ActionDef } from "@/components/platform/actions";
import { ALL } from "../filters";
import { Countdown, formatDateTime, OfferChip, useEnrollmentLabels } from "./kit";
import { deadlinePhase, deadlineWords } from "./offer-model";
/*
 * /enrollment/offers — every place offer: open ones first, soonest deadline first, with a
 * live countdown (refetched each minute; the server expires them). Accepted offers show
 * the first invoice — the payment link the family pays to confirm the place. Staff can
 * withdraw, extend, or record the family's answer on their behalf (phoned in).
 */

const STATES: readonly OfferStatus[] = ["sent", "accepted", "declined", "expired", "withdrawn"];

function useColumns(): readonly ResourceColumn<OfferView>[] {
  const { t, locale } = useI18n();
  const labels = useEnrollmentLabels();
  return useMemo(
    () => [
      {
        id: "child",
        header: t("console.enrollment.offers.child"),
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
      {
        id: "team",
        header: t("console.enrollment.offers.team"),
        sortable: true,
        card: "subtitle",
        value: (o) => o.teamName,
      },
      {
        id: "state",
        header: t("console.enrollment.offers.status"),
        sortable: true,
        card: "status",
        value: (o) => labels.offerStatus(o.state),
        cell: (o) => <OfferChip state={o.state} />,
      },
      {
        id: "deadline",
        header: t("console.enrollment.offers.timeLeft"),
        sortable: true,
        card: "field",
        value: (o) => (o.state === "sent" ? o.expiresAt : ""),
        cell: (o) => <Countdown offer={o} />,
      },
      {
        id: "expiresAt",
        header: t("console.enrollment.offers.deadline"),
        sortable: true,
        value: (o) => o.expiresAt,
        cell: (o) => {
          const phase = deadlinePhase(o.state, o.expiresAt, new Date());
          return (
            <span className="whitespace-nowrap">
              <span className="type-data">{formatDateTime(o.expiresAt)}</span>
              {phase === "open" || phase === "today" || phase === "expired" ? (
                <span className="type-small block text-muted">
                  {deadlineWords(o.expiresAt, new Date(), locale)}
                </span>
              ) : null}
            </span>
          );
        },
      },
      {
        id: "payment",
        header: t("console.enrollment.offers.paymentLink"),
        card: "field",
        value: (o) => o.payLink?.number ?? "",
        cell: (o) =>
          o.payLink ? (
            <span className="whitespace-nowrap">
              <span className="type-data">{o.payLink.number}</span>
              <span className="type-small block text-muted">
                {formatMoney(o.payLink.amountDue)} ·{" "}
                {o.payLink.status === "paid"
                  ? t("console.enrollment.offers.paid")
                  : t("console.enrollment.offers.awaitingPayment")}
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
        header: t("console.enrollment.offers.sent"),
        value: (o) =>
          `${o.origin === "auto" ? t("console.enrollment.offers.auto") : t("console.enrollment.offers.manual")} ${o.sentAt}`,
        cell: (o) => (
          <span className="whitespace-nowrap">
            {formatDateTime(o.sentAt)}
            <span className="type-small block text-muted">
              {o.origin === "auto"
                ? t("console.enrollment.offers.autoOffer")
                : t("console.enrollment.offers.sentByStaff")}
            </span>
          </span>
        ),
      },
      {
        id: "reason",
        header: t("console.enrollment.offers.note"),
        defaultHidden: true,
        value: (o) => o.reason ?? "",
      },
    ],
    [t, locale, labels],
  );
}

export function OffersView() {
  const { t } = useI18n();
  const labels = useEnrollmentLabels();
  const columns = useColumns();
  const list = useAdminOffers();
  const offers = useResource<OfferView>({ noun: "offer", plural: "offers", module: "M4", list });
  const withdraw = useWithdrawOffer();
  const extend = useExtendOffer();
  const respond = useRespondOffer();
  const [state, setState] = useState<string>("sent");
  /** The offers being withdrawn: one from the row menu, several from the bulk bar. */
  const [withdrawing, setWithdrawing] = useState<readonly OfferView[] | null>(null);
  const [declining, setDeclining] = useState<OfferView | null>(null);

  const extendBy = (o: OfferView) =>
    new Date(Date.parse(o.expiresAt) + 2 * 86_400_000).toISOString();

  /*
   * The action system (R1-11): declared once, placed in the row menu and the bulk bar. Every one
   * of these reaches a family (a new deadline, a withdrawn place, a payment link), so each asks
   * in place by cost "people". The server's `can` flags decide per offer which actions show.
   */
  const runner = useActionRunner();
  const actionDefs: ActionDef<OfferView>[] = [
    {
      id: "accept",
      label: t("console.enrollment.offers.recordAcceptance"),
      needs: "one",
      cost: "people",
      subject: ([o]) => o?.childName ?? "",
      appliesTo: (o) => o.can.respondOnBehalf && o.state === "sent",
      confirm: ([o]) => ({
        title: t("console.enrollment.offers.acceptTitle"),
        body: t("console.enrollment.offers.acceptBody", {
          child: o!.childName,
          team: o!.teamName,
          guardian: o!.guardianName,
        }),
        confirmLabel: t("console.enrollment.offers.recordAcceptance"),
        tone: "default",
      }),
      run: ([o]) =>
        runWithToast(
          () =>
            respond.mutateAsync({
              offerId: o!.id as OfferId,
              accept: true,
              reason: "Accepted by phone",
            }),
          t("console.enrollment.offers.placed", { child: o!.childName, team: o!.teamName }),
        ),
    },
    {
      id: "decline",
      label: t("console.enrollment.offers.recordDecline"),
      needs: "one",
      // The reason dialog is the confirmation; the place goes back to the queue.
      cost: "people",
      collects: true,
      appliesTo: (o) => o.can.respondOnBehalf && o.state === "sent",
      run: ([o]) => setDeclining(o!),
    },
    {
      id: "extend",
      label: t("console.enrollment.offers.extend"),
      needs: "many",
      cost: "people",
      appliesTo: (o) => o.can.extend,
      audience: (picked) => picked.filter((o) => o.can.extend).length,
      confirm: (picked) => ({
        title: t("console.enrollment.offers.extendBulkTitle", {
          count: picked.filter((o) => o.can.extend).length,
        }),
        body: t("console.enrollment.offers.extendBulkBody"),
        confirmLabel: t("console.enrollment.offers.extend"),
        tone: "default",
      }),
      run: (picked) =>
        runBulk(
          t,
          picked,
          (o) => extend.mutateAsync({ offerId: o.id as OfferId, expiresAt: extendBy(o) }),
          {
            applies: (o) => o.can.extend,
            done: (count) =>
              picked.length === 1
                ? t("console.enrollment.offers.extended")
                : t("console.enrollment.offers.extendedBulk", { count }),
          },
        ),
    },
    {
      id: "withdraw",
      label: t("console.enrollment.offers.withdraw"),
      needs: "many",
      // The family loses the place: the reason dialog collects why, in words they will see.
      cost: "people",
      tone: "danger",
      collects: true,
      appliesTo: (o) => o.can.withdraw,
      audience: (picked) => picked.filter((o) => o.can.withdraw).length,
      run: (picked) => {
        const eligible = picked.filter((o) => o.can.withdraw);
        if (eligible.length === 0) notify.warning(t("console.bulk.result.none"));
        else setWithdrawing(eligible);
      },
    },
  ];
  useDeclareActions(t("console.actions.pageHeading"), actionDefs, runner);

  const open = (offers.rows ?? []).filter((o) => o.state === "sent");
  const urgent = open.filter((o) => o.countdown?.urgent).length;

  return (
    <div className="space-y-6">
      <ResourcePageHeader
        count={offers.rows?.length}
        description={
          <>
            {t("console.enrollment.offers.description")}{" "}
            {open.length
              ? urgent
                ? t("console.enrollment.offers.openUrgent", { count: open.length, urgent })
                : t("console.enrollment.offers.openCount", { count: open.length })
              : t("console.enrollment.offers.noOpen")}
          </>
        }
        module="M4"
        status="live"
        title={t("console.enrollment.offers.title")}
      />
      <ResourceKpis
        items={[
          { id: "total", label: t("console.enrollment.offers.kpi.total"), value: (r) => r.length },
          {
            id: "sent",
            label: t("console.enrollment.offers.kpi.sent"),
            value: (r) => r.filter((x) => x.status === "sent").length,
          },
          {
            id: "accepted",
            label: t("console.enrollment.offers.kpi.accepted"),
            value: (r) => r.filter((x) => x.status === "accepted").length,
          },
          {
            id: "lapsed",
            label: t("console.enrollment.offers.kpi.lapsed"),
            warn: "warning",
            value: (r) => r.filter((x) => x.status === "declined" || x.status === "expired").length,
          },
        ]}
        label={t("console.enrollment.offers.kpi.label")}
        rows={offers.rows}
      />
      <ResourceTable
        actions={{ defs: actionDefs, runner }}
        ariaLabel={t("console.enrollment.offers.title")}
        columns={columns}
        csvFilename="offers"
        empty={{
          title: t("console.enrollment.offers.empty"),
          description: t("console.enrollment.offers.emptyHint"),
          pictogram: "next",
        }}
        filters={[
          {
            id: "state",
            label: t("console.enrollment.offers.status"),
            allLabel: t("console.enrollment.offers.all"),
            options: STATES.map((s) => ({
              id: s,
              label: s === "sent" ? t("console.enrollment.offers.open") : labels.offerStatus(s),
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
        searchPlaceholder={t("console.enrollment.offers.searchPlaceholder")}
      />
      <NotePrompt
        required
        confirmLabel={t("console.enrollment.offers.withdrawOffer")}
        description={t("console.enrollment.offers.withdrawHint")}
        isOpen={withdrawing !== null}
        label={t("console.enrollment.offers.withdrawReason")}
        title={
          withdrawing && withdrawing.length > 1
            ? t("console.enrollment.offers.withdrawBulkTitle", { count: withdrawing.length })
            : t("console.enrollment.offers.withdrawTitle", {
                child: withdrawing?.[0]?.childName ?? "",
              })
        }
        tone="danger"
        onOpenChange={(v) => !v && setWithdrawing(null)}
        onSubmit={(reason) =>
          withdrawing && withdrawing.length > 1
            ? runBulk(
                t,
                withdrawing,
                (o) => withdraw.mutateAsync({ offerId: o.id as OfferId, reason }),
                { done: (count) => t("console.enrollment.offers.withdrawnBulk", { count }) },
              )
            : runWithToast(
                () => withdraw.mutateAsync({ offerId: withdrawing![0]!.id as OfferId, reason }),
                t("console.enrollment.offers.withdrawn"),
              )
        }
      />
      <NotePrompt
        confirmLabel={t("console.enrollment.offers.recordDecline")}
        description={t("console.enrollment.offers.declineHint")}
        isOpen={declining !== null}
        label={t("console.enrollment.offers.reasonOptional")}
        title={t("console.enrollment.offers.declinedTitle", {
          guardian: declining?.guardianName ?? t("console.enrollment.offers.theFamily"),
        })}
        onOpenChange={(v) => !v && setDeclining(null)}
        onSubmit={(reason) =>
          runWithToast(
            () =>
              respond.mutateAsync({
                offerId: declining!.id as OfferId,
                accept: false,
                reason: reason || undefined,
              }),
            t("console.enrollment.offers.declineRecorded"),
          )
        }
      />
    </div>
  );
}
