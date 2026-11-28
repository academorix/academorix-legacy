import {
  useBusinessVerification,
  useConnectBalance,
  useConnectStatus,
  useFlag,
} from "@academorix/api/react";
import type { ConnectStatus } from "@academorix/api";
import { ACADEMY_PLANS } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import { useActiveScope, useTenant } from "@academorix/tenancy";
import { CreditCard, Wallet } from "@gravity-ui/icons";
import { Button } from "@heroui/react";
import type { ReactNode } from "react";
import { useParams } from "react-router";

import { Notice } from "@/components/platform";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { FormSkeleton } from "../ui";
import {
  BalanceAndPayoutsEntry,
  StripeConnectRows,
  useFeeLabel,
  useGoToBusinessCheck,
} from "./connect-card";
import {
  ReadOnlyNote,
  SettingsCard,
  SettingsErrorNote,
  SettingsPage,
  SettingsRow,
  SettingsRows,
} from "./kit";
import { MoneyFrameworkSections, MoneyTabs, useMoneyTabEdited, useMoneyTabsOn } from "./money-tabs";
import { paymentsAccountLine } from "./payments-scope-model";
import {
  heroOf,
  isBusinessVerified,
  payoutBankShown,
  scheduleParts,
  weekdayKey,
} from "./pay-model";
import {
  cardPaymentsOn,
  HeroChip,
  OnOffChip,
  PayoutBankText,
  SetupSteps,
  useForgetBankReads,
} from "./pay-parts";

/*
 * Academorix Pay (feedback #49, backlog S6): a financial page, top to bottom. Status (Active ·
 * Not active · In review · Needs information) in a status colour with an icon, the wallet balance
 * per currency with what was collected, charged in fees, refunded and paid out, payouts, payment
 * methods, the fee, what Stripe still needs and the Stripe account. Everything comes from
 * `GET /commerce/admin/connect` (`finance.manage`, refreshed from Stripe on every read) and the
 * balance and payouts reads; nothing is worked out here beyond how to word the state. Nothing on
 * this page switches Academorix Pay on: only the owner pressing a Stripe button does.
 *
 * The account is the academy's in the session (ACA-2645): the header switcher picks the academy, and
 * with it the account read here. At a branch the page says the branch takes payments through the
 * academy's account; a branch has none of its own.
 */

/** `individual.verification.document` → "Individual verification document". */
const humanise = (key: string) => {
  const words = key.replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const MAX_DUE = 12;

/**
 * `/settings/:page` for `payments`: under `console.shell.v2` the Payments tab of Money, otherwise the
 * page the old shell has always drawn (`children`).
 */
export function PaymentsTabGate({ children }: { children: ReactNode }) {
  const { page } = useParams();
  const v2 = useMoneyTabsOn();
  return page === "payments" && v2 ? <PayPage /> : children;
}

export function PayPage() {
  const { t } = useI18n();
  const v2 = useMoneyTabsOn();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const allowed = roleCan(role, "finance.manage");
  const status = useConnectStatus(allowed);
  useForgetBankReads();
  // A sub-page of Payments: the sidebar keeps Payments selected, and this goes back to it.
  const back = v2 ? undefined : { to: "/settings/payments", label: t("settings.item.payments") };
  const title = v2 ? t("console.money.r119.tab.payments") : t("console.pay.title");
  // What the page saves to (ACA-2645 r3): under the new shell the scope the Payments tab's sections
  // follow; the old shell's page (`/settings/pay`) is the academy's Stripe account only
  // (`/commerce/admin/connect`, no scope): academy-wide.
  const sections = useMoneyTabEdited("payments");
  const editing = v2 ? sections : "academy-wide";

  if (!allowed)
    return (
      <SettingsPage
        back={back}
        editing={editing}
        itemId={v2 ? "payments" : undefined}
        title={title}
      >
        {v2 ? <MoneyTabs tab="payments" /> : null}
        <ReadOnlyNote>{t("console.pay.financeOnly")}</ReadOnlyNote>
      </SettingsPage>
    );

  return (
    <SettingsPage
      back={back}
      description={t("console.pay.description")}
      editing={editing}
      itemId={v2 ? "payments" : undefined}
      title={title}
    >
      {v2 ? <MoneyTabs tab="payments" /> : null}
      {status.isPending ? (
        <FormSkeleton label={t("console.settings.connect.loading")} rows={4} />
      ) : status.isError ? (
        <SettingsErrorNote error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <PayBody status={status.data} onRetry={() => void status.refetch()} />
      )}
      {v2 ? <MoneyFrameworkSections tab="payments" /> : null}
    </SettingsPage>
  );
}

function PayBody({ status: s, onRetry }: { status: ConnectStatus; onRetry: () => void }) {
  const { t } = useI18n();
  const v2 = useMoneyTabsOn();
  const hero = heroOf(s, cardPaymentsOn(s.state));
  const fee = useFeeLabel(useConnectBalance().data?.feeBps ?? ACADEMY_PLANS.starter.payFeeBps);
  const goToCheck = useGoToBusinessCheck();
  // Read only to say the business check comes first. Unknown (not read, not allowed): no note.
  // The server asks for it only while `pay.requireBusinessVerification` is on, and only before a
  // connected account exists (commerce `kybGate`), so the note says so in exactly that case.
  const business = useBusinessVerification();
  const kybRequired = useFlag("pay.requireBusinessVerification");
  const checkFirst =
    kybRequired &&
    business.data !== undefined &&
    !isBusinessVerified(business.data.businessCase?.status) &&
    s.state === "not_started";
  const due = s.currentlyDue.slice(0, MAX_DUE);
  const { tenant } = useTenant();
  const { scope } = useActiveScope();
  const owner = paymentsAccountLine({
    academy: tenant?.name ?? t("common.academy"),
    node: scope ? { name: scope.name } : null,
    connected: s.connected,
  });

  return (
    <>
      {/* (1) Status header. */}
      <SettingsCard
        action={<HeroChip status={s} />}
        helper={t(`console.pay.heroBody.${hero}`)}
        title={t("console.pay.status")}
      />

      {s.cardsAvailable === false && !s.connected ? (
        <Notice
          data-testid="pay-cards-unavailable"
          kind="info"
          title={t("console.money.cardsUnavailable.title")}
        >
          {t("console.money.cardsUnavailable.body")}
        </Notice>
      ) : null}

      {s.paused ? (
        <Notice
          data-testid="pay-paused"
          kind="warning"
          role="alert"
          title={t("console.pay.paused.title")}
        >
          {t("console.pay.paused.body")}
        </Notice>
      ) : null}

      {checkFirst ? (
        <Notice
          actions={
            <Button size="sm" variant="secondary" onPress={goToCheck}>
              {t("console.pay.businessFirst.go")}
            </Button>
          }
          data-testid="pay-business-first"
          kind="info"
          title={t("console.pay.businessFirst.title")}
        >
          {t("console.pay.businessFirst.body")}
        </Notice>
      ) : null}

      {/* (2) The four set-up steps, each with its status in words. */}
      <SettingsCard
        flush
        helper={t("console.money.r117.setup.helper")}
        title={t("console.money.r117.setup.title")}
      >
        <SetupSteps status={s} />
      </SettingsCard>

      {/* (3) Balance and payouts live on their own page; under the old shell the rows stay here. */}
      <SettingsCard flush title={t("console.money.r117.title")}>
        <BalanceAndPayoutsEntry />
      </SettingsCard>

      {/* (3b) Under the new shell: the masked bank account and the schedule, as Stripe reports them. */}
      {v2 ? <PayoutAccountCard status={s} onRetry={onRetry} /> : null}

      {/* (4) Payment methods. No brand marks exist in the repo, so the names are text with a neutral icon. */}
      <SettingsCard flush title={t("console.pay.methods")}>
        <SettingsRows>
          <SettingsRow
            description={t("console.pay.methods.cardBrands")}
            icon={<CreditCard aria-hidden className="size-5" />}
            label={t("console.pay.methods.card")}
            trailing={<OnOffChip on={s.chargesEnabled} />}
          />
          <SettingsRow
            description={t("console.pay.methods.walletsHint")}
            icon={<Wallet aria-hidden className="size-5" />}
            label={t("console.pay.methods.wallets")}
            trailing={<OnOffChip on={s.chargesEnabled} />}
          />
          {v2 ? null : (
            <SettingsRow
              description={t("console.pay.methods.otherHint")}
              label={t("console.pay.methods.other")}
              to="/settings/sales-billing"
            />
          )}
        </SettingsRows>
      </SettingsCard>

      {/* (5) The fee. */}
      <SettingsCard helper={t("console.pay.fees.helper", { fee })} title={t("console.pay.fees")} />

      {/* (6) What Stripe still needs, then the Stripe account. */}
      {due.length ? (
        <SettingsCard title={t("console.pay.due.title")}>
          <section aria-label={t("console.pay.due.title")} className="space-y-2">
            <ul className="type-small list-disc space-y-0.5 ps-5 text-muted">
              {due.map((k) => (
                <li key={k}>{humanise(k)}</li>
              ))}
            </ul>
            {s.currentlyDue.length > MAX_DUE ? (
              <p className="type-small text-muted">
                {t("console.pay.due.more", { count: s.currentlyDue.length - MAX_DUE })}
              </p>
            ) : null}
          </section>
        </SettingsCard>
      ) : null}

      <SettingsCard flush helper={t(owner.key, owner.values)} title={t("console.pay.account")}>
        <StripeConnectRows />
      </SettingsCard>
    </>
  );
}

/** The payout bank (last four digits, bank name) and the schedule, both read from Stripe, never stored. */
function PayoutAccountCard({ status: s, onRetry }: { status: ConnectStatus; onRetry: () => void }) {
  const { t } = useI18n();
  const parts = scheduleParts(s.payoutSchedule);
  const delay = parts ? t("console.money.r117.schedule.delay", { days: parts.days }) : "";
  const weekday = parts ? weekdayKey(parts.weekday) : null;
  const schedule = !parts
    ? t("console.money.r119.payouts.noSchedule")
    : parts.kind === "manual"
      ? t("console.money.r117.schedule.manual")
      : parts.kind === "daily"
        ? t("console.money.r117.schedule.daily", { delay })
        : parts.kind === "weekly"
          ? t("console.money.r117.schedule.weekly", {
              weekday: weekday
                ? t.dynamic(`console.money.r117.weekday.${weekday}`, weekday)
                : (parts.weekday ?? "—"),
              delay,
            })
          : t("console.money.r117.schedule.monthly", { day: parts.day ?? "—", delay });
  return (
    <SettingsCard
      flush
      helper={t("console.money.r117.bank.helper")}
      title={t("console.money.r119.payouts.title")}
    >
      <SettingsRows>
        <SettingsRow
          label={t("console.money.r117.bank.title")}
          value={
            // CN-17: failed offers a retry, withheld says why, read with no bank says none is attached.
            <PayoutBankText shown={payoutBankShown(s)} onRetry={onRetry} />
          }
        />
        <SettingsRow label={t("console.money.r117.schedule.title")} value={schedule} />
      </SettingsRows>
    </SettingsCard>
  );
}
