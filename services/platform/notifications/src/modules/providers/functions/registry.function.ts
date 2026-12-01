import type { SmsProviderId } from "@academorix/domain";

import { assertFakesAllowed, fakeProviders } from "#lib/provider-mode";
import { previewSms } from "./preview.function";
import type { SmsProvider } from "../services/sms.service";
import { twilio } from "./twilio.function";
import { unifonic } from "./unifonic.function";

/** The Provider Registry for SMS (WhatsApp joins in Phase 2 behind the same port). */
export const SMS_REGISTRY: Readonly<Record<SmsProviderId, SmsProvider>> = { unifonic, twilio };

const overrides = new Map<SmsProviderId, SmsProvider>();

/** Preview environments (services/platform/service-kit/provider-mode.ts): each adapter with its send recorded. */
const PREVIEW: Readonly<Record<SmsProviderId, SmsProvider>> = {
  unifonic: previewSms(unifonic),
  twilio: previewSms(twilio),
};

/**
 * The one test seam (provider-fakes brief): swap a provider for a fake. Refuses outside `encore
 * test` and previews.
 */
export function overrideSmsProvider(id: SmsProviderId, impl: SmsProvider) {
  assertFakesAllowed("overrideSmsProvider");
  overrides.set(id, impl);
}

/** Restore every override (call in `afterEach`; `fakeSms().restore` does the same). */
export const restoreSmsProviders = () => overrides.clear();

export const smsProvider = (id: SmsProviderId): SmsProvider =>
  overrides.get(id) ?? (fakeProviders() ? PREVIEW[id] : SMS_REGISTRY[id]);
