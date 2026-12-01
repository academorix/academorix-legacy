import type { BoostDetail, BoostSummary } from "@academorix/api";
import { useApproveBoost, useBoost, useReturnBoost } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/components/i18n/i18n";

import { ConfirmDialog, ResourceDetail, type DetailSection } from "../../crud";
import { formatDate, formatNumber } from "../../format";
import { DetailSkeleton, ErrorNote } from "../../ui";
import { detailApprovalNote, mayDecide, pictureGate } from "./ads-model";
import { useOwnApproval } from "./approve-own";
import { BoostStatusChip } from "./status-chip";

/*
 * One boost (760 px drawer): what it promotes, its picture's consent check now, who sees it (the
 * server's audience), the area and the fixed floor of 18 the server answers, the budget and who
 * pays, and Meta's figures as Meta reports them. A boost waiting for approval offers Approve and
 * Send back only when the server's `canApprove` says this member may; approving names the amount.
 * Round 2: when the server says this member made or sent it (`approveNeedsStepUp`), approving asks
 * "Confirm it's you" after the question ("You submit it, so you approve it"); while the academy
 * requires a second approver the server answers `canApprove: false` for them and the note says
 * another member approves.
 */

/** The approval note's words, by the server's answers (ads-model `detailApprovalNote`). */
const NOTE_KEY = {
  self: "marketing.ads.detail.approveNoteSelf",
  second_approver: "marketing.ads.detail.approveNote",
  approver: "marketing.ads.detail.approveNoteApprover",
} as const;

type Translate = ReturnType<typeof useT>;

function sectionsOf(t: Translate, b: BoostDetail): DetailSection[] {
  const gate = pictureGate(b.picture);
  const out: DetailSection[] = [
    {
      title: t("marketing.ads.detail.advert"),
      fields: [
        {
          label: t("marketing.ads.detail.promote"),
          value: b.promote ? t(`marketing.ads.promote.${b.promote}`) : t("marketing.ads.row.boost"),
        },
        ...(b.meta
          ? [
              {
                label: t("marketing.ads.flow.headline"),
                value: <span dir="auto">{b.meta.headline}</span>,
                wide: true,
              },
              {
                label: t("marketing.ads.flow.text"),
                value: <span dir="auto">{b.meta.primaryText}</span>,
                wide: true,
              },
              {
                label: t("marketing.ads.flow.link"),
                value: (
                  <span className="break-all" dir="ltr" translate="no">
                    {b.meta.link}
                  </span>
                ),
                wide: true,
              },
            ]
          : []),
        {
          label: t("marketing.ads.detail.picture"),
          value: !b.picture
            ? t("marketing.ads.detail.noPicture")
            : gate.ok
              ? t("marketing.ads.detail.pictureOk")
              : t("marketing.ads.detail.pictureBlocked"),
        },
      ],
    },
  ];
  if (b.meta)
    out.push({
      title: t("marketing.ads.detail.audienceBudget"),
      fields: [
        {
          label: t("marketing.ads.flow.audienceWho"),
          value: b.meta.audience
            ? t(`marketing.ads.audience.${b.meta.audience}`)
            : t("marketing.ads.detail.audienceNotChosen"),
        },
        {
          label: t("marketing.ads.detail.audience"),
          value: t("marketing.ads.detail.audienceValue", {
            km: formatNumber(b.meta.area.radiusKm),
            // The server's floor for this advert (18 for every audience), never worked out here.
            age: b.meta.ageMin,
          }),
        },
        {
          label: t("marketing.ads.detail.budget"),
          value: t("marketing.ads.detail.budgetValue", {
            amount: formatMoney({ amountMinor: b.meta.maxSpendMinor, currency: b.meta.currency }),
            start: formatDate(b.startsAt),
            end: formatDate(b.endsAt),
          }),
        },
        { label: t("marketing.ads.detail.paidBy"), value: t("marketing.ads.detail.paidByValue") },
      ],
    });
  if (b.results)
    out.push({
      title: t("marketing.ads.kpi.label"),
      fields: [
        { label: t("marketing.ads.kpi.reach"), value: formatNumber(b.results.reach) },
        { label: t("marketing.ads.kpi.clicks"), value: formatNumber(b.results.clicks) },
        {
          label: t("marketing.ads.kpi.signUps"),
          value:
            b.results.signUps === null
              ? t("marketing.ads.figures.none")
              : formatNumber(b.results.signUps),
        },
        {
          label: t("marketing.ads.kpi.spent"),
          value: formatMoney({ amountMinor: b.results.spendMinor, currency: b.results.currency }),
        },
      ],
    });
  const why = b.pauseReason
    ? t(`marketing.ads.pauseReason.${b.pauseReason}`)
    : b.failureReason
      ? b.failureReason
      : null;
  out.push({
    title: t("marketing.ads.detail.people"),
    fields: [
      { label: t("marketing.ads.detail.madeBy"), value: b.createdByName },
      ...(b.submittedByName
        ? [{ label: t("marketing.ads.detail.sentBy"), value: b.submittedByName }]
        : []),
      ...(b.approvedByName
        ? [{ label: t("marketing.ads.detail.approvedBy"), value: b.approvedByName }]
        : []),
      ...(why ? [{ label: t("marketing.ads.detail.why"), value: why, wide: true }] : []),
    ],
  });
  return out;
}

export function BoostDetailDrawer({
  boostId,
  onClose,
}: {
  boostId: BoostSummary["id"] | null;
  onClose: () => void;
}) {
  const t = useT();
  const q = useBoost(boostId);
  const approve = useApproveBoost();
  const sendBack = useReturnBoost();
  const own = useOwnApproval();
  const [asking, setAsking] = useState(false);
  const b = q.data && q.data.id === boostId ? q.data : null;
  const decide = b ? mayDecide(b.state, b.canApprove) : false;
  const note = b ? detailApprovalNote(b) : null;
  const amount =
    b?.meta && formatMoney({ amountMinor: b.meta.maxSpendMinor, currency: b.meta.currency });

  const doApprove = async () => {
    if (!b) return;
    try {
      if (b.approveNeedsStepUp) {
        // The question is answered: close it, then "Confirm it's you" before the approval goes.
        setAsking(false);
        const done = await own.approveOwn(
          {
            what: t("marketing.ads.stepUp.what", { name: b.name }),
            detail: amount
              ? t("marketing.ads.stepUp.detail", { amount })
              : t("marketing.ads.stepUp.detailOwn"),
          },
          (idempotencyKey) =>
            approve.mutateAsync({ boostId: b.id, version: b.version, idempotencyKey }),
        );
        if (done) notify.success(t("marketing.ads.done.approve"));
        return;
      }
      await approve.mutateAsync({ boostId: b.id, version: b.version });
      notify.success(t("marketing.ads.done.approve"));
      setAsking(false);
    } catch (e) {
      notify.apiError(e);
    }
  };

  const doReturn = async () => {
    if (!b) return;
    try {
      await sendBack.mutateAsync({ boostId: b.id, version: b.version });
      notify.success(t("marketing.ads.done.return"));
    } catch (e) {
      notify.apiError(e);
    }
  };

  return (
    <>
      <ResourceDetail
        actions={
          decide && b ? (
            <>
              <Button
                isPending={sendBack.isPending}
                variant="secondary"
                onPress={() => void doReturn()}
              >
                {t("marketing.ads.action.return")}
              </Button>
              <Button onPress={() => setAsking(true)}>{t("marketing.ads.action.approve")}</Button>
            </>
          ) : null
        }
        isOpen={!!boostId}
        sections={
          b
            ? [
                ...(note
                  ? [
                      {
                        title: t("marketing.ads.detail.approval"),
                        content: <Notice kind="info">{t(NOTE_KEY[note])}</Notice>,
                      },
                    ]
                  : []),
                ...sectionsOf(t, b),
              ]
            : [
                {
                  title: t("marketing.ads.loading"),
                  content: q.isError ? (
                    <ErrorNote error={q.error} onRetry={() => void q.refetch()} />
                  ) : (
                    <DetailSkeleton label={t("marketing.ads.loading")} />
                  ),
                },
              ]
        }
        subtitle={b ? <BoostStatusChip status={b.shownStatus} /> : undefined}
        title={b?.name ?? t("marketing.ads.noun")}
        onOpenChange={(open) => !open && onClose()}
      />
      <ConfirmDialog
        isOpen={asking}
        spec={
          b
            ? amount
              ? {
                  title: t("marketing.ads.approve.title", { amount }),
                  body: b.approveNeedsStepUp
                    ? t("marketing.ads.approve.bodySelf", { amount, name: b.name })
                    : t("marketing.ads.approve.body", { amount, name: b.name }),
                  confirmLabel: t("marketing.ads.action.approve"),
                }
              : {
                  title: t("marketing.ads.approve.titleOwn", { name: b.name }),
                  body: b.approveNeedsStepUp
                    ? t("marketing.ads.approve.bodyOwnSelf")
                    : t("marketing.ads.approve.bodyOwn"),
                  confirmLabel: t("marketing.ads.action.approveOwn"),
                }
            : null
        }
        onConfirm={doApprove}
        onOpenChange={setAsking}
      />
      {own.dialog}
    </>
  );
}
