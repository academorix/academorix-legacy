import type { BoostDetail, BoostSummary } from "@academorix/api";
import { useApproveBoost, useBoost, useReturnBoost } from "@academorix/api/react";
import { formatMoney } from "@academorix/domain";
import { Button } from "@heroui/react";
import { useState } from "react";

import { Notice } from "@/components/platform";
import { notify } from "@/components/platform/notify";
import { useT } from "@/lib/i18n";

import { ConfirmDialog, ResourceDetail, type DetailSection } from "../../crud";
import { formatDate, formatNumber } from "../../format";
import { DetailSkeleton, ErrorNote } from "../../ui";
import { AUDIENCE_AGE_FLOOR, mayDecide, pictureGate } from "./ads-model";
import { BoostStatusChip } from "./status-chip";

/*
 * One boost (760 px drawer): what it promotes, its picture's consent check now, the area and the
 * fixed adults-only floor, the budget and who pays, and Meta's figures as Meta reports them. A
 * boost waiting for approval offers Approve and Send back only when the server's `canApprove`
 * says this member may (never the member who made or sent it); approving names the amount.
 */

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
          label: t("marketing.ads.detail.audience"),
          value: t("marketing.ads.detail.audienceValue", {
            km: formatNumber(b.meta.area.radiusKm),
            age: AUDIENCE_AGE_FLOOR,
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
  const [asking, setAsking] = useState(false);
  const b = q.data && q.data.id === boostId ? q.data : null;
  const decide = b ? mayDecide(b.state, b.canApprove) : false;
  const amount =
    b?.meta && formatMoney({ amountMinor: b.meta.maxSpendMinor, currency: b.meta.currency });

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
                ...(b.state === "submitted" && !b.canApprove
                  ? [
                      {
                        title: t("marketing.ads.detail.approval"),
                        content: (
                          <Notice kind="info">{t("marketing.ads.detail.approveNote")}</Notice>
                        ),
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
                  body: t("marketing.ads.approve.body", { amount, name: b.name }),
                  confirmLabel: t("marketing.ads.action.approve"),
                }
              : {
                  title: t("marketing.ads.approve.titleOwn", { name: b.name }),
                  body: t("marketing.ads.approve.bodyOwn"),
                  confirmLabel: t("marketing.ads.action.approveOwn"),
                }
            : null
        }
        onConfirm={async () => {
          if (!b) return;
          try {
            await approve.mutateAsync({ boostId: b.id, version: b.version });
            notify.success(t("marketing.ads.done.approve"));
            setAsking(false);
          } catch (e) {
            notify.apiError(e);
          }
        }}
        onOpenChange={setAsking}
      />
    </>
  );
}
