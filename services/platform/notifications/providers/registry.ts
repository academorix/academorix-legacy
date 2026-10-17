import type { SmsProviderId } from "@academorix/domain";
import { appMeta } from "encore.dev";

import type { SmsProvider } from "./sms";
import { twilio } from "./twilio";
import { unifonic } from "./unifonic";

/** The Provider Registry for SMS (WhatsApp joins in Phase 2 behind the same port). */
export const SMS_REGISTRY: Readonly<Record<SmsProviderId, SmsProvider>> = { unifonic, twilio };

const overrides = new Map<SmsProviderId, SmsProvider>();

/** The one test seam (provider-fakes brief): swap a provider for a fake. Refuses outside `test`. */
export function overrideSmsProvider(id: SmsProviderId, impl: SmsProvider) {
  if (appMeta().environment.type !== "test")
    throw new Error("overrideSmsProvider is for tests only");
  overrides.set(id, impl);
}

/** Restore every override (call in `afterEach`; `fakeSms().restore` does the same). */
export const restoreSmsProviders = () => overrides.clear();

export const smsProvider = (id: SmsProviderId): SmsProvider =>
  overrides.get(id) ?? SMS_REGISTRY[id];
