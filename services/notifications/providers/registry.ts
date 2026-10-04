import type { SmsProviderId } from "@academorix/domain";

import type { SmsProvider } from "./sms";
import { twilio } from "./twilio";
import { unifonic } from "./unifonic";

/** The Provider Registry for SMS (WhatsApp joins in Phase 2 behind the same port). */
export const SMS_REGISTRY: Readonly<Record<SmsProviderId, SmsProvider>> = { unifonic, twilio };

export const smsProvider = (id: SmsProviderId): SmsProvider => SMS_REGISTRY[id];
