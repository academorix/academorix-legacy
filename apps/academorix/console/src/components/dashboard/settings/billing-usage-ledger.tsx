import type { AcademyUsageLedger, AcademyUsageMeterKey, AcademyUsageState } from "@academorix/api";
import { useAcademyUsageLedger } from "@academorix/api/react";
import { formatMoney, money } from "@academorix/domain";
import { CircleCheck, CircleExclamation } from "@gravity-ui/icons";

import { PageState } from "@/components/platform/page-states";
import { StatusChip, type StatusTone } from "@/components/platform/status";
import { useI18n } from "@/components/i18n/i18n";

import { formatNumber } from "../format";
import { SettingsCard, SettingsRow, SettingsRows } from "./kit";

/*
 * Billing and usage → usage this month (R1-73, ACA-840): every metered allowance of the plan from
 * the one usage ledger (`GET /tenancy/billing/usage`): managed SMS and WhatsApp sends, Sidekick
 * credits and Video Analytics videos (while they are metered) and storage. Each row: what was used
 * of the plan's allowance, the meter's alert level in words (a chip with an icon, never colour
 * alone), and what happens past the allowance — the usage price, the packs left, or uploads
 * stopping — then the month's estimate. Every figure is the server's (integer minor units in the
 * academy's currency, shown with `formatMoney`), never worked out here. Only for billing managers
 * on an active self-serve plan: otherwise the server answers no ledger and nothing draws. While
 * it loads the card shows a skeleton, and a failed read shows the error with a retry.
 */
type Line = AcademyUsageLedger["lines"][number];

const METER_LABEL = {
  sms: "console.billing.ledger.meter.sms",
  whatsapp: "console.billing.ledger.meter.whatsapp",
  ai_credits: "console.billing.ledger.meter.ai_credits",
  video: "console.billing.ledger.meter.video",
  storage: "console.billing.ledger.meter.storage",
} as const satisfies Record<AcademyUsageMeterKey, string>;

const STATE = {
  ok: { label: "console.billing.ledger.state.ok", tone: "success" },
  near: { label: "console.billing.ledger.state.near", tone: "warning" },
  used_up: { label: "console.billing.ledger.state.used_up", tone: "warning" },
  over: { label: "console.billing.ledger.state.over", tone: "warning" },
  at_cap: { label: "console.billing.ledger.state.at_cap", tone: "danger" },
} as const satisfies Record<AcademyUsageState, { label: string; tone: StatusTone }>;

const GB = 1024 ** 3;

export function UsageLedgerCard({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const q = useAcademyUsageLedger(enabled);
  // The server answered "no ledger" (not a self-serve plan): nothing to draw. While the ledger
  // loads the card shows a skeleton; when the read fails it says so with a retry (ui.md §5).
  if (!enabled || q.data?.ledger === null) return null;
  const ledger = q.data?.ledger;
  return (
    <SettingsCard
      flush
      helper={t("console.billing.ledger.helper")}
      title={t("console.billing.ledger.title")}
    >
      <PageState
        error={q.error}
        isPending={!ledger}
        label={t("console.settings.loading")}
        onRetry={() => void q.refetch()}
        rows={3}
      >
        {ledger ? <UsageLedgerRows ledger={ledger} /> : null}
      </PageState>
    </SettingsCard>
  );
}

function UsageLedgerRows({ ledger }: { ledger: AcademyUsageLedger }) {
  const { t, locale } = useI18n();
  const price = (minor: number) => formatMoney(money(minor, ledger.currency), locale);
  const amount = (l: Line, n: number) =>
    l.unit === "bytes"
      ? t("console.billing.ledger.gb", {
          count: formatNumber(n / GB, { maximumFractionDigits: 1 }),
        })
      : formatNumber(n);
  const billed = ledger.lines.some((l) => l.amountMinor > 0);

  const pastText = (l: Line): string => {
    if (l.past === "refused") return t("console.billing.ledger.refused");
    if (l.past === "packs") {
      const left =
        l.packsLeft === null
          ? null
          : t("console.billing.ledger.packsLeft", { count: amount(l, l.packsLeft) });
      // At the academy's own cap (a cap of 0 included) nothing more is used, packs or not.
      if (l.state === "at_cap" && l.cap !== null)
        return [t("console.billing.ledger.capReached", { count: amount(l, l.cap) }), left]
          .filter((x): x is string => x !== null)
          .join(" ");
      const head =
        l.over > 0
          ? t("console.billing.ledger.fromPacks", { count: amount(l, l.over) })
          : t("console.billing.ledger.packsNext");
      const cap =
        l.cap === null ? null : t("console.billing.ledger.cap", { count: amount(l, l.cap) });
      return [head, left, cap].filter((x): x is string => x !== null).join(" ");
    }
    const unit = l.perUnitMinor === null ? null : price(l.perUnitMinor);
    if (unit === null) return "";
    return l.over > 0
      ? t("console.billing.ledger.over", { count: amount(l, l.over), price: unit })
      : t("console.billing.ledger.inside", { price: unit });
  };

  return (
    <SettingsRows>
      {ledger.lines.map((l) => {
        const parts = l.unread
          ? [t("console.billing.ledger.notReadBody")]
          : [
              pastText(l),
              l.notCounted
                ? t("console.billing.ledger.notCounted", { count: formatNumber(l.notCounted) })
                : null,
            ].filter((x): x is string => x !== null && x !== "");
        const state = l.state === null ? null : STATE[l.state];
        return (
          <SettingsRow
            key={l.key}
            description={parts.join(" ")}
            label={t(METER_LABEL[l.key])}
            trailing={
              state ? (
                <StatusChip
                  icon={l.state === "ok" ? CircleCheck : CircleExclamation}
                  label={t(state.label)}
                  tone={state.tone}
                />
              ) : undefined
            }
            value={
              l.used === null
                ? t("console.billing.ledger.notRead")
                : l.included === null
                  ? t("console.billing.ledger.usedNoLimit", { used: amount(l, l.used) })
                  : t("console.billing.ledger.used", {
                      used: amount(l, l.used),
                      included: amount(l, l.included),
                    })
            }
          />
        );
      })}
      <SettingsRow
        description={
          billed ? t("console.billing.ledger.estimateBody") : t("console.billing.ledger.noneBody")
        }
        label={t("console.billing.ledger.estimate")}
        value={billed ? price(ledger.totalMinor) : t("console.billing.ledger.none")}
      />
    </SettingsRows>
  );
}
