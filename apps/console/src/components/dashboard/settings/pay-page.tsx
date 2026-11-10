import { useConnectBalance, useConnectStatus } from "@academorix/api/react";
import type { ConnectStatus } from "@academorix/api";
import { ACADEMY_PLANS } from "@academorix/domain";
import { roleCan } from "@academorix/iam";
import {
  CircleCheck,
  CircleExclamation,
  CircleInfo,
  Clock,
  TriangleExclamation,
} from "@gravity-ui/icons";

import { StatusChip } from "@/components/platform/status";
import { useConsoleSession } from "@/lib/console-session";
import { useI18n } from "@/lib/i18n";

import { FormSkeleton } from "../ui";
import { MerchantWalletRows, PayoutRows, StripeConnectRows, useFeeLabel } from "./connect-card";
import {
  ReadOnlyNote,
  SettingsCard,
  SettingsErrorNote,
  SettingsPage,
  SettingsRow,
  SettingsRows,
} from "./kit";

/*
 * Academorix Pay (feedback #49): one page for taking card payments — a status hero (Not started ·
 * In review · Needs info (N) · Live), what Stripe still needs (`requirements.currently_due`,
 * refreshed from Stripe on every read), a "capabilities paused" warning, the payment methods, the
 * fee, payouts and the merchant wallet. Everything comes from `GET /commerce/admin/connect`
 * (`finance.manage`); nothing is worked out here beyond how to word the state.
 */

type Hero = "not_started" | "in_review" | "needs_info" | "live";

const heroOf = (s: ConnectStatus): Hero =>
  s.state === "not_started"
    ? "not_started"
    : s.state === "active" && !s.paused
      ? "live"
      : s.currentlyDue.length > 0
        ? "needs_info"
        : "in_review";

/** `individual.verification.document` → "Individual verification document". */
const humanise = (key: string) => {
  const words = key.replace(/[._]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const MAX_DUE = 12;

export function PayPage() {
  const { t } = useI18n();
  const role = useConsoleSession().me?.consoleRole ?? null;
  const allowed = roleCan(role, "finance.manage");
  const status = useConnectStatus(allowed);
  // A sub-page of Payments: the sidebar keeps Payments selected, and this goes back to it.
  const back = { to: "/settings/payments", label: t("settings.item.payments") };

  if (!allowed)
    return (
      <SettingsPage back={back} title={t("console.pay.title")}>
        <ReadOnlyNote>{t("console.pay.financeOnly")}</ReadOnlyNote>
      </SettingsPage>
    );

  return (
    <SettingsPage
      back={back}
      description={t("console.pay.description")}
      title={t("console.pay.title")}
    >
      {status.isPending ? (
        <FormSkeleton label={t("console.settings.connect.loading")} rows={4} />
      ) : status.isError ? (
        <SettingsErrorNote error={status.error} onRetry={() => void status.refetch()} />
      ) : (
        <PayBody status={status.data} />
      )}
    </SettingsPage>
  );
}

function PayBody({ status: s }: { status: ConnectStatus }) {
  const { t } = useI18n();
  const hero = heroOf(s);
  const fee = useFeeLabel(useConnectBalance().data?.feeBps ?? ACADEMY_PLANS.starter.payFeeBps);
  const on = (v: boolean) =>
    v ? t("console.settings.connect.on") : t("console.settings.connect.off");
  const chip =
    hero === "live" ? (
      <StatusChip icon={CircleCheck} label={t("console.pay.hero.live")} tone="success" />
    ) : hero === "not_started" ? (
      <StatusChip icon={CircleInfo} label={t("console.pay.hero.not_started")} tone="default" />
    ) : hero === "in_review" ? (
      <StatusChip icon={Clock} label={t("console.pay.hero.in_review")} tone="warning" />
    ) : (
      <StatusChip
        icon={CircleExclamation}
        label={t("console.pay.hero.needs_info", { count: s.currentlyDue.length })}
        tone="warning"
      />
    );
  const due = s.currentlyDue.slice(0, MAX_DUE);

  return (
    <>
      {s.paused ? (
        <div
          className="flex items-start gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-warning-soft-foreground"
          data-testid="pay-paused"
          role="alert"
        >
          <TriangleExclamation aria-hidden className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0">
            <p className="font-medium">{t("console.pay.paused.title")}</p>
            <p className="type-small">{t("console.pay.paused.body")}</p>
          </div>
        </div>
      ) : null}

      <SettingsCard
        action={chip}
        helper={t(`console.pay.heroBody.${hero}`)}
        title={t("console.pay.status")}
      >
        {due.length ? (
          <section aria-label={t("console.pay.due.title")} className="space-y-2">
            <h3 className="text-sm font-medium">{t("console.pay.due.title")}</h3>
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
        ) : null}
      </SettingsCard>

      <SettingsCard flush helper={t("console.pay.account.helper")} title={t("console.pay.account")}>
        <StripeConnectRows />
      </SettingsCard>

      <SettingsCard flush title={t("console.pay.methods")}>
        <SettingsRows>
          <SettingsRow label={t("console.pay.methods.card")} value={on(s.chargesEnabled)} />
          <SettingsRow label={t("console.pay.methods.wallets")} value={on(s.chargesEnabled)} />
          <SettingsRow
            description={t("console.pay.methods.otherHint")}
            label={t("console.pay.methods.other")}
            to="/settings/sales-billing"
          />
        </SettingsRows>
      </SettingsCard>

      <SettingsCard helper={t("console.pay.fees.helper", { fee })} title={t("console.pay.fees")} />

      <SettingsCard
        flush
        helper={t("console.settings.connect.walletHelper")}
        title={t("console.settings.connect.walletTitle")}
      >
        <MerchantWalletRows />
      </SettingsCard>

      <SettingsCard flush title={t("console.settings.connect.payoutsTitle")}>
        <PayoutRows />
      </SettingsCard>
    </>
  );
}
