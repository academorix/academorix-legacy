import type { SmsProviderId } from "@academorix/domain";

import { assertFakesAllowed, fakeProvidersSelected, onRestore } from "../../../lib/fakes";
import { previewSms } from "./preview-sms";
import type { SmsProvider } from "./sms";
import { twilio } from "./twilio";
import { unifonic } from "./unifonic";

/** The Provider Registry for SMS (WhatsApp joins in Phase 2 behind the same port). */
export const SMS_REGISTRY: Readonly<Record<SmsProviderId, SmsProvider>> = { unifonic, twilio };

const overrides = new Map<SmsProviderId, SmsProvider>();

/**
 * The one test seam (docs/plans/provider-fakes.md): swap a provider for a fake. Refuses outside
 * `encore test` and PR previews. Undone by `restoreSmsProviders` / `restoreAllFakes`.
 */
export function overrideSmsProvider(id: SmsProviderId, impl: SmsProvider) {
  assertFakesAllowed("overrideSmsProvider");
  overrides.set(id, impl);
  onRestore(restoreSmsProviders);
}

/** Restore every override (`fakeSms().restore` and `restoreAllFakes` do the same). */
export const restoreSmsProviders = () => overrides.clear();

/** An override, else (PR preview) the `fake` provider, else the real adapter. */
export const smsProvider = (id: SmsProviderId): SmsProvider =>
  overrides.get(id) ?? (fakeProvidersSelected() ? previewSms(SMS_REGISTRY[id]) : SMS_REGISTRY[id]);
