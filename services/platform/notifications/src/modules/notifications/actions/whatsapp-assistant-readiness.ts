import { presentSecret } from "../../../../../service-kit/secret-sentinel";
import type { WhatsAppCredentials } from "../../providers/functions/whatsapp.function";

/*
 * Whether the Academorix Assistant's WhatsApp sender is ready here, and what an operator must set
 * when it isn't (ACA-2736). Pure: no Encore import (whatsapp-interactive.ts reads the settings and
 * calls these; the unit tests inject them).
 *
 * The access token (`WhatsAppAssistantAccessToken`) and the app secret (`WhatsAppAppSecret`) are
 * given as read; no value, an empty one or the reserved `"unset"` (lib/secret-sentinel.ts) is
 * missing, so a sender whose secrets still read "unset" is never used. The academies'
 * `ai.channels.whatsapp` is not an input: a flag that is on never stands in for a secret.
 * Names only: never a token, a secret or a number in what these return.
 */

/**
 * The assistant sender's credentials, or null: no number id, no token, no app secret (each as the
 * sentinel says), or a number id equal to the messaging number's (one number is never both senders).
 */
export function assistantCredentialsFrom(
  settings: WhatsAppCredentials,
  messagingPhoneNumberId: string,
): WhatsAppCredentials | null {
  const accessToken = presentSecret(settings.accessToken);
  const appSecret = presentSecret(settings.appSecret);
  if (!settings.phoneNumberId || !accessToken || !appSecret) return null;
  if (settings.phoneNumberId === messagingPhoneNumberId) return null;
  return { accessToken, appSecret, phoneNumberId: settings.phoneNumberId };
}

/** What an operator must set before the assistant sender works here (names only). */
export function assistantMissingFrom(
  settings: WhatsAppCredentials,
  messagingPhoneNumberId: string,
): string[] {
  if (assistantCredentialsFrom(settings, messagingPhoneNumberId)) return [];
  const id = settings.phoneNumberId;
  return [
    ...(id ? [] : ["WhatsApp assistant phone number id (env-config)"]),
    ...(id && id === messagingPhoneNumberId
      ? ["a WhatsApp assistant phone number id other than the messaging number's (env-config)"]
      : []),
    ...(presentSecret(settings.accessToken) ? [] : ["WhatsAppAssistantAccessToken"]),
    ...(presentSecret(settings.appSecret) ? [] : ["WhatsAppAppSecret"]),
  ];
}
