import type { ConnectStatus } from "@academorix/api";
import { useConnectStatus } from "@academorix/api/react";
import { isCapabilityUnlocked, stripeIntegrationState } from "@academorix/domain";
import { CircleCheck, CircleExclamation, CircleInfo, CircleXmark, Clock } from "@gravity-ui/icons";
import { Chip } from "@heroui/react";

import { StatusChip } from "@/components/platform/status";
import { useT } from "@/lib/i18n";

import { HERO_VIEW, heroOf, onOffView, type StatusIconName, type StatusView } from "./pay-model";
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
