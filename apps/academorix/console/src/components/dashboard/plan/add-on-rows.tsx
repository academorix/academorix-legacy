import type { BillingAddOn } from "@academorix/api";
import {
  useAcademyBilling,
  useBillingAddOns,
  useBuyAddOn,
  useCancelAddOn,
} from "@academorix/api/react";
import {
  addOnComingFeatures,
  formatMoney,
  money,
  type AddOnComingFeature,
  type AddOnId,
} from "@academorix/domain";
import { CircleCheck, CircleInfo, Clock } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import { useState } from "react";

import { notify } from "@/components/platform/notify";
import { PageState } from "@/components/platform/page-states";
import { StatusChip } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";

import { ConfirmDialog } from "../crud/confirm-dialog";
import { formatDate } from "../format";
import { SettingsRow, SettingsRows } from "../settings/kit";
import { CartStackingNotice } from "./stacking-notice";

/*
 * Add-ons on Settings > Plan and Billing (ACA-750, row 0.14: the own domain is a priced add-on on
 * every plan below Business; D28 self-serve). The server lists every catalogue add-on with its price
 * on the academy's plan and interval (`GET /tenancy/billing/add-ons`, integer minor units shown with
 * formatMoney) and says what the academy may do (`canBuy`, `canCancel`); nothing is computed here.
 * Shown: the add-ons sold here and the ones the academy runs. Buying asks first (it is charged now
 * on the plan's card); stopping runs to the end of the paid period, and buying again before then
 * keeps it. Only for people who manage billing (the server checks it again).
 *
 * The cart (ACA-2492 AC3): the Buy confirmation passes the add-on about to be bought to the stacking
 * read (`CartStackingNotice`), so before the charge the academy sees when a higher self-serve plan
 * includes it and what that costs against the add-ons. The figures are the server's.
 */

const SHOWN = (a: BillingAddOn) => a.amountMinor !== null || a.active;

/**
 * The line an add-on on sale shows for each feature that is not ready yet (ACA-3030: Showcase sells
 * with still pictures while its video is Coming, ACA-3162). The domain says which features; the words
 * are the console `billing` namespace's.
 */
const COMING_FEATURE_KEY = {
  video: "console.billing.addOns.comingFeature.video",
} as const satisfies Record<AddOnComingFeature, string>;

const comingFeatures = (a: BillingAddOn): readonly AddOnComingFeature[] =>
  // The server lists catalogue ids only; an unknown id has no Coming feature.
  addOnComingFeatures(a.id as AddOnId);

export function AddOnRows() {
  const { t } = useI18n();
  // The server's answer decides who manages billing; the list is only asked for then.
  const billing = useAcademyBilling();
  const canManage = billing.data?.canManage === true;
  const addOns = useBillingAddOns(canManage);
  if (billing.data && !canManage)
    return <p className="type-small px-4 py-4 text-muted sm:px-5">{t("console.plan.ownerOnly")}</p>;
  return (
    <PageState
      error={billing.error ?? addOns.error}
      isPending={billing.isPending || (canManage && addOns.isPending)}
      label={t("console.settings.loading")}
      rows={2}
      onRetry={() => void (billing.isError ? billing.refetch() : addOns.refetch())}
    >
      {addOns.data ? (
        <AddOnList
          currentPlan={billing.data?.subscription?.plan ?? null}
          list={addOns.data.addOns.filter(SHOWN)}
          subscribed={addOns.data.subscribed}
        />
      ) : null}
    </PageState>
  );
}

function AddOnList({
  list,
  subscribed,
  currentPlan,
}: {
  list: readonly BillingAddOn[];
  subscribed: boolean;
  /** The academy's plan now (billing's subscription), or null. */
  currentPlan: string | null;
}) {
  const { t, locale } = useI18n();
  const buy = useBuyAddOn();
  const cancel = useCancelAddOn();
  const [asking, setAsking] = useState<BillingAddOn | null>(null);
  const busy = buy.isPending || cancel.isPending;
  const name = (a: BillingAddOn) => t.dynamic(`console.billing.addOns.name.${a.id}`, a.id);
  const date = formatDate;
  const price = (a: BillingAddOn) =>
    a.amountMinor !== null && a.currency
      ? t(
          a.interval === "year"
            ? "console.billing.addOns.pricePerYear"
            : "console.billing.addOns.pricePerMonth",
          { price: formatMoney(money(a.amountMinor, a.currency), locale) },
        )
      : null;

  const purchase = async (a: BillingAddOn) => {
    try {
      await buy.mutateAsync({ addOn: a.id });
      notify.success(t("console.billing.addOns.bought", { name: name(a) }));
    } catch (e) {
      notify.apiError(e);
      throw e;
    }
  };
  const stop = async (a: BillingAddOn) => {
    try {
      const r = await cancel.mutateAsync({ addOn: a.id });
      notify.success(
        r.addOn.endsAt
          ? t("console.billing.addOns.stopped", { name: name(a), date: date(r.addOn.endsAt) })
          : t("console.billing.addOns.stoppedNow", { name: name(a) }),
      );
    } catch (e) {
      notify.apiError(e);
    }
  };

  const status = (a: BillingAddOn) => {
    if (!a.active) return null;
    if (a.source === "purchase" && a.endsAt)
      return (
        <StatusChip
          icon={Clock}
          label={t("console.billing.addOns.endsOn", { date: date(a.endsAt) })}
          tone="warning"
        />
      );
    if (a.source === "trial")
      return (
        <StatusChip
          icon={Clock}
          label={
            a.endsAt
              ? t("console.billing.addOns.trialUntil", { date: date(a.endsAt) })
              : t("console.billing.addOns.trial")
          }
          tone="accent"
        />
      );
    return (
      <StatusChip
        icon={CircleCheck}
        label={
          a.source === "operator"
            ? t("console.billing.addOns.granted")
            : a.source === "contract"
              ? t("console.billing.addOns.contract")
              : t("console.billing.addOns.active")
        }
        tone="success"
      />
    );
  };

  return (
    <>
      <SettingsRows>
        {subscribed ? null : (
          <SettingsRow
            description={t("console.billing.addOns.needsPlan")}
            icon={<CircleInfo aria-hidden className="size-4 text-muted" />}
            label={t("console.billing.addOns.needsPlanTitle")}
          />
        )}
        {list.length === 0 ? (
          <SettingsRow label={t("console.billing.addOns.none")} />
        ) : (
          list.map((a) => {
            const label = name(a);
            const stopping = a.active && a.source === "purchase" && !!a.endsAt;
            const shownPrice = price(a);
            return (
              <SettingsRow
                key={a.id}
                description={
                  a.notSold === "included"
                    ? t("console.billing.addOns.included")
                    : comingFeatures(a)
                        .map((f) => t(COMING_FEATURE_KEY[f]))
                        .join(" ") || undefined
                }
                label={label}
                trailing={
                  <span className="flex flex-wrap items-center justify-end gap-3">
                    {status(a)}
                    {shownPrice ? (
                      <span className="type-data tabular-nums">{shownPrice}</span>
                    ) : null}
                    {a.canBuy ? (
                      <Button
                        aria-label={
                          stopping
                            ? t("console.billing.addOns.keepLabel", { name: label })
                            : t("console.billing.addOns.buyLabel", {
                                name: label,
                                price: shownPrice ?? "",
                              })
                        }
                        isDisabled={busy}
                        size="sm"
                        variant={stopping ? "secondary" : "primary"}
                        onPress={() => setAsking(a)}
                      >
                        {stopping
                          ? t("console.billing.addOns.keep")
                          : t("console.billing.addOns.buy")}
                      </Button>
                    ) : null}
                    {a.canCancel ? (
                      <Button
                        aria-label={t("console.billing.addOns.stopLabel", { name: label })}
                        isDisabled={busy}
                        size="sm"
                        variant="tertiary"
                        onPress={() => void stop(a)}
                      >
                        {t("console.billing.addOns.stop")}
                      </Button>
                    ) : null}
                  </span>
                }
              />
            );
          })
        )}
      </SettingsRows>
      <ConfirmDialog
        isOpen={asking !== null}
        spec={
          asking
            ? asking.active && asking.endsAt
              ? {
                  title: t("console.billing.addOns.keepTitle", { name: name(asking) }),
                  body: t("console.billing.addOns.keepBody"),
                  confirmLabel: t("console.billing.addOns.keep"),
                  tone: "default",
                }
              : {
                  title: t("console.billing.addOns.buyTitle", { name: name(asking) }),
                  body: (
                    <>
                      {t("console.billing.addOns.buyBody", { price: price(asking) ?? "" })}
                      <CartStackingNotice addOn={asking.id} currentPlan={currentPlan} />
                    </>
                  ),
                  confirmLabel: t("console.billing.addOns.buy"),
                  tone: "default",
                }
            : null
        }
        onConfirm={() => (asking ? purchase(asking) : undefined)}
        onOpenChange={(open) => {
          if (!open) setAsking(null);
        }}
      />
    </>
  );
}
