import type { ConnectStatus } from "@academorix/api";
import { useConnectStatus } from "@academorix/api/react";
import { isCapabilityUnlocked, stripeIntegrationState } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo, CircleXmark, Clock } from "@gravity-ui/icons";
import { Stepper } from "@heroui-pro/react/stepper";
import { Button, Chip } from "@heroui/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/components/i18n/i18n";

import {
  HERO_VIEW,
  heroOf,
  onOffView,
  currentStepOf,
  payoutView,
  setupSteps,
  STEP_IDS,
  STEP_VIEW,
  type BankShown,
  type StatusIconName,
  type StatusView,
} from "./pay-model";
import { SettingsRow, SettingsRows } from "./kit";

/*
 * Pieces shared by the Academorix Pay page, the Stripe rows and Settings → Payments. Display only:
 * each reads a state already worked out by the server and words it with an icon beside the colour.
 */

const ICONS: Record<StatusIconName, typeof CircleInfo> = {
  check: CircleCheck,
  alert: CircleExclamation,
  clock: Clock,
  info: CircleInfo,
  cancelled: CircleXmark,
};

/** A status chip from a view (tone + icon name) and its word. */
export function ViewChip({ view, label }: { view: StatusView; label: string }) {
  return <StatusChip icon={ICONS[view.icon]} label={label} tone={view.tone} />;
}

/** "On" / "Off" as an icon and a word: on is success, off a warning, never a bare grey word. */
export function OnOffChip({ on }: { on: boolean }) {
  const t = useT();
  return (
    <ViewChip
      label={on ? t("console.settings.connect.on") : t("console.settings.connect.off")}
      view={onOffView(on)}
    />
  );
}

/** The Academorix Pay status: Active, Not active, In review or Needs information (N). */
export function HeroChip({ status }: { status: ConnectStatus }) {
  const t = useT();
  const hero = heroOf(status, cardPaymentsOn(status.state));
  return (
    <ViewChip
      label={t.dynamic(`console.pay.hero.${hero}`, hero, { count: status.currentlyDue.length })}
      view={HERO_VIEW[hero]}
    />
  );
}

/** The "Recommended" mark. The accent colour, with a word, marks the suggestion, not a state. */
export function RecommendedChip() {
  const t = useT();
  return (
    <Chip color="accent" size="sm" variant="soft">
      <Chip.Label>{t("console.pay.recommended")}</Chip.Label>
    </Chip>
  );
}

/**
 * Settings → Payments, first card: Academorix Pay, recommended, with its live status. The status is
 * the same read the page below uses; where the person may not read it (or it has not loaded) the
 * chip is left out and the row still opens the page, which says why.
 */
export function PayEntryRows() {
  const t = useT();
  const status = useConnectStatus();
  return (
    <SettingsRows>
      <SettingsRow
        description={t("console.pay.openDescription")}
        label={t("console.pay.open")}
        to="/settings/pay"
        trailing={
          <span className="flex flex-wrap items-center justify-end gap-2">
            <RecommendedChip />
            {status.data ? <HeroChip status={status.data} /> : null}
          </span>
        }
      />
    </SettingsRows>
  );
}

/**
 * Card payments are on: the shared integrations rule (`@academorix/domain` capability unlock, the
 * same answer the integrations directory gives), never a check of the Pay page's own.
 */
export const cardPaymentsOn = (state: ConnectStatus["state"]): boolean =>
  isCapabilityUnlocked({ stripe: stripeIntegrationState({ state }) }, "card_payments");

const PAYOUT_STATUSES = new Set(["paid", "pending", "in_transit", "failed", "canceled"]);

/** A payout's status as an icon and a word (Paid, On the way, Failed, Cancelled ...). */
export function PayoutStatusChip({ status }: { status: string }) {
  const t = useT();
  return (
    <ViewChip
      label={
        PAYOUT_STATUSES.has(status)
          ? t.dynamic(`console.settings.connect.payoutStatus.${status}`, status)
          : status
      }
      view={payoutView(status)}
    />
  );
}

/**
 * Reads that carry the payout bank (`connect-status`, and `connect-payouts` which holds the same
 * status) are dropped from the query cache as soon as no screen uses them. The hooks do not take a
 * `gcTime`, so this does it from the screen: a deferred removal of the inactive queries on leave.
 */
export function useForgetBankReads() {
  const qc = useQueryClient();
  useEffect(
    () => () => {
      // Deferred a tick: the screen's own observers unsubscribe after this cleanup, and only an
      // inactive query is removed.
      setTimeout(() => {
        qc.removeQueries({
          type: "inactive",
          predicate: (q) =>
            q.queryKey[0] === "admin" &&
            (q.queryKey[1] === "connect-status" || q.queryKey[1] === "connect-payouts"),
        });
      }, 0);
    },
    [qc],
  );
}

/**
 * The four set-up steps as a vertical Stepper, each with its status in words (Not active, In review,
 * Needs information, Active) in a chip with an icon, never colour alone. Read only: the buttons that
 * start or continue Stripe's onboarding live in the Stripe account rows below.
 */
export function SetupSteps({ status }: { status: ConnectStatus }) {
  const t = useT();
  const steps = setupSteps(status, cardPaymentsOn(status.state));
  const current = currentStepOf(steps);
  return (
    <div className="space-y-3 px-4 py-4 sm:px-5">
      <Stepper
        aria-label={t("console.money.r117.setup.stepsLabel")}
        currentStep={current === -1 ? steps.length : current}
        orientation="vertical"
      >
        {STEP_IDS.map((id, i) => {
          const st = steps[i] ?? "not_active";
          const name = t.dynamic(`console.money.r117.step.${id}`, id);
          const word = t.dynamic(`console.money.r117.status.${st}`, st);
          return (
            <Stepper.Step key={id} data-state={st}>
              <Stepper.Indicator>
                <span aria-hidden>{i + 1}</span>
              </Stepper.Indicator>
              <Stepper.Content>
                <Stepper.Title>
                  {name}
                  <span className="sr-only"> — {word}</span>
                </Stepper.Title>
                <Stepper.Description>
                  {t.dynamic(`console.money.r117.step.${id}.body`, "")}
                </Stepper.Description>
                <span className="mt-1 inline-flex">
                  <ViewChip label={word} view={STEP_VIEW[st]} />
                </span>
              </Stepper.Content>
              <Stepper.Separator />
            </Stepper.Step>
          );
        })}
      </Stepper>
      <p className="type-small text-muted">
        {current === -1
          ? t("console.money.r117.setup.allDone")
          : t("console.money.r117.setup.next", {
              step: t.dynamic(`console.money.r117.step.${STEP_IDS[current]}`, ""),
            })}
      </p>
    </div>
  );
}

/**
 * The payout bank as Stripe reported it, or why it is not shown (CN-17, ACA-1067): a failed read
 * says so with a retry (never "no bank"), a withheld one says a second factor is needed or a
 * support session hides it. `row` words "none" for one payout's currency.
 */
export function PayoutBankText({
  shown,
  onRetry,
  row = false,
}: {
  shown: BankShown;
  onRetry?: () => void;
  row?: boolean;
}) {
  const t = useT();
  switch (shown.kind) {
    case "bank":
      return (
        <span className="inline-flex flex-wrap items-baseline gap-x-2">
          <span className="type-data font-medium" dir="ltr">
            {t("console.money.r117.bank.masked", { last4: shown.last4 })}
          </span>
          {shown.bankName ? <span className="text-muted">{shown.bankName}</span> : null}
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-danger">
            <CircleExclamation aria-hidden className="size-4 shrink-0" />
            {t("console.money.payoutBank.failed")}
          </span>
          {onRetry ? (
            <Button size="sm" variant="secondary" onPress={onRetry}>
              {t("console.money.payoutBank.retry")}
            </Button>
          ) : null}
        </span>
      );
    case "withheld":
      return <span className="text-muted">{t("console.money.payoutBank.withheld")}</span>;
    case "none":
      return (
        <span className="text-muted">
          {row ? t("console.money.payoutBank.rowNone") : t("console.money.payoutBank.none")}
        </span>
      );
    default:
      return <span className="text-muted">{t("console.money.r117.notRead")}</span>;
  }
}
