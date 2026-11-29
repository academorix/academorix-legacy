import type { DeliveryPlan, NotificationChannel } from "./notifications";

/*
 * Channel router (backlog 13.1): from the delivery plan (which already applied preferences,
 * marketing consent, per-academy availability and push permission) pick ONE primary external
 * channel and the ordered fallbacks, by message kind and country. Pure; the notifications
 * service stores the result as the send's decision record.
 */

export type MessageKind = "transactional" | "otp" | "marketing";

type External = Exclude<NotificationChannel, "in_app">;

/** Default order per kind: OTP never goes to push / email; marketing prefers the cheap channels. */
const ORDER: Record<MessageKind, External[]> = {
  transactional: ["push", "whatsapp", "sms", "email"],
  otp: ["whatsapp", "sms"],
  marketing: ["email", "push", "whatsapp", "sms"],
};

/** Per-country override (ISO 3166-1 alpha-2). KSA: sender-ID SMS via Unifonic leads (backlog 13). */
const COUNTRY_ORDER: Record<string, Partial<Record<MessageKind, External[]>>> = {
  SA: { transactional: ["push", "sms", "whatsapp", "email"] },
};

export interface ChannelRoute {
  kind: MessageKind;
  country: string | null;
  chosen: External | null;
  fallbacks: External[];
  considered: { channel: External; eligible: boolean; reason: string }[];
}

export function routeChannels(
  plan: DeliveryPlan,
  kind: MessageKind,
  country: string | null = null,
): ChannelRoute {
  const order = (country && COUNTRY_ORDER[country.toUpperCase()]?.[kind]) || ORDER[kind];
  const considered = order.map((channel) => {
    const d = plan.decisions.find((x) => x.channel === channel);
    return {
      channel,
      eligible: !!d && d.action !== "skip",
      reason: d?.reason ?? "not_requested",
    };
  });
  const eligible = considered.filter((c) => c.eligible).map((c) => c.channel);
  return { kind, country, chosen: eligible[0] ?? null, fallbacks: eligible.slice(1), considered };
}
