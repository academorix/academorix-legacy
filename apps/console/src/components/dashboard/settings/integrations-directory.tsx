import {
  calendarIntegrationState,
  footbarIntegrationState,
  INTEGRATIONS,
  smsIntegrationStates,
  stripeIntegrationState,
  unlockedCapabilities,
  type IntegrationId,
  type IntegrationState,
  type IntegrationStates,
} from "@academorix/domain";
import {
  useCalendarSync,
  useConnectStatus,
  useFootbarIntegration,
  useSmsProvider,
} from "@academorix/api/react";

import { AttentionChip, LifecycleChip } from "@/components/platform";
import { useI18n } from "@/lib/i18n";

import { SettingsRow, SettingsRows } from "./kit";

/*
 * Settings → Integrations → Connected apps (backlog 12.8): one row per app in the domain
 * catalogue, its state from the owning service's status answer and what it unlocks. The row
 * opens the app's own install / configure page. A status the server refuses to show means the
 * caller lacks that app's permission ("No access") — never recomputed here.
 */

type RowState = IntegrationState | "no_access" | "loading";

const PRODUCT_NAMES: Partial<Record<IntegrationId, string>> = {
  stripe: "Stripe", // i18n-ignore: product name
  unifonic: "Unifonic", // i18n-ignore: product name
  twilio: "Twilio", // i18n-ignore: product name
  footbar: "Footbar", // i18n-ignore: product name
};

export function IntegrationsDirectory() {
  const { t } = useI18n();
  const stripe = useConnectStatus();
  const sms = useSmsProvider();
  const calendar = useCalendarSync();
  const footbar = useFootbarIntegration();

  const smsStates = sms.data ? smsIntegrationStates(sms.data) : undefined;
  const states: IntegrationStates = {
    stripe: stripe.data ? stripeIntegrationState(stripe.data) : undefined,
    unifonic: smsStates?.unifonic,
    twilio: smsStates?.twilio,
    calendar: calendar.data ? calendarIntegrationState(calendar.data) : undefined,
    footbar: footbar.data ? footbarIntegrationState(footbar.data) : undefined,
  };
  const queries = {
    stripe,
    unifonic: sms,
    twilio: sms,
    calendar,
    footbar,
  } as const;
  const rowState = (id: IntegrationId): RowState =>
    states[id] ?? (queries[id].isError ? "no_access" : "loading");

  const unlocked = unlockedCapabilities(states);

  return (
    <div>
      <p className="type-small border-b border-separator px-4 py-3 text-muted sm:px-5" role="status">
        {unlocked.length
          ? t("console.settings.integrations.unlocked", {
              list: unlocked
                .map((c) => t.dynamic(`console.settings.integrations.capability.${c}`, c))
                .join(" · "),
            })
          : t("console.settings.integrations.noneUnlocked")}
      </p>
      <SettingsRows>
        {INTEGRATIONS.map((i) => (
          <SettingsRow
            key={i.id}
            label={PRODUCT_NAMES[i.id] ?? t("console.settings.specs.integrations.calendarLabel")}
            description={t.dynamic(`console.settings.integrations.unlocks.${i.id}`, "")}
            trailing={<StateChip state={rowState(i.id)} />}
            to={i.configurePath}
          />
        ))}
      </SettingsRows>
    </div>
  );
}

function StateChip({ state }: { state: RowState }) {
  const { t } = useI18n();
  const label = (k: string) => t.dynamic(`console.settings.integrations.state.${k}`, k);
  switch (state) {
    case "connected":
      return <LifecycleChip status="active" label={label("connected")} />;
    case "attention":
      return <AttentionChip status="action_required" label={label("attention")} />;
    case "available":
      return <LifecycleChip status="inactive" label={label("available")} />;
    case "no_access":
      return <AttentionChip status="blocked" label={label("noAccess")} />;
    case "loading":
      return null;
  }
}
