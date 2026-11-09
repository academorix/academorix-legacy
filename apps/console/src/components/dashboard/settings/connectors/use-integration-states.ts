import {
  useCalendarSync,
  useConnectStatus,
  useFootbarIntegration,
  useSmsProvider,
} from "@academorix/api/react";
import {
  calendarIntegrationState,
  footbarIntegrationState,
  isCapabilityUnlocked,
  smsIntegrationStates,
  stripeIntegrationState,
  type IntegrationCapability,
  type IntegrationId,
  type IntegrationStates,
} from "@academorix/domain";
import { useMemo } from "react";

/*
 * The server's status answers mapped to the domain's `IntegrationStates` (row 12.8). A feature
 * names the integrations it depends on, so only their queries run, then asks
 * `isCapabilityUnlocked` (see `useCapabilityUnlocked`). Until an answer arrives its integration
 * is absent from the map, i.e. not unlocked.
 */
export function useIntegrationStates(only: readonly IntegrationId[]): {
  states: IntegrationStates;
  isPending: boolean;
} {
  const want = (id: IntegrationId) => only.includes(id);
  const wantSms = want("unifonic") || want("twilio");
  const stripe = useConnectStatus(want("stripe"));
  const sms = useSmsProvider({ enabled: wantSms });
  const calendar = useCalendarSync({ enabled: want("calendar") });
  const footbar = useFootbarIntegration({ enabled: want("footbar") });

  const key = only.join(",");
  const states = useMemo<IntegrationStates>(() => {
    const ids = key.split(",");
    const out: IntegrationStates = {};
    if (ids.includes("stripe") && stripe.data) out.stripe = stripeIntegrationState(stripe.data);
    if (sms.data) {
      const s = smsIntegrationStates(sms.data);
      if (ids.includes("unifonic")) out.unifonic = s.unifonic;
      if (ids.includes("twilio")) out.twilio = s.twilio;
    }
    if (ids.includes("calendar") && calendar.data)
      out.calendar = calendarIntegrationState(calendar.data);
    if (ids.includes("footbar") && footbar.data)
      out.footbar = footbarIntegrationState(footbar.data);
    return out;
  }, [key, stripe.data, sms.data, calendar.data, footbar.data]);

  const loading = (q: { isPending: boolean; fetchStatus: string }) =>
    q.isPending && q.fetchStatus !== "idle";
  const isPending =
    (want("stripe") && loading(stripe)) ||
    (wantSms && loading(sms)) ||
    (want("calendar") && loading(calendar)) ||
    (want("footbar") && loading(footbar));
  return { states, isPending };
}

/** The integrations whose connection unlocks each capability (the catalogue's `unlocks`, inverted). */
const DEPENDS: Partial<Record<IntegrationCapability, readonly IntegrationId[]>> = {
  card_payments: ["stripe"],
  payouts: ["stripe"],
  sms_channel: ["unifonic", "twilio"],
  calendar_sync: ["calendar"],
  wearable_data: ["footbar"],
};

/** Is a capability unlocked right now? Runs only the queries that capability depends on. */
export function useCapabilityUnlocked(capability: IntegrationCapability): {
  unlocked: boolean;
  isPending: boolean;
} {
  const { states, isPending } = useIntegrationStates(DEPENDS[capability] ?? []);
  return { unlocked: isCapabilityUnlocked(states, capability), isPending };
}
