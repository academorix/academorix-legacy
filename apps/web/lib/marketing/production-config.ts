/**
 * What the landing may not show as Live yet because production cannot run it: the add-ons the price
 * book sells whose production configuration is not set (landing truth, ACA-2971, CTO 1 Dec 2026).
 *
 * The configuration itself lives in `services/lib/env-config.ts` (non-secret values per
 * environment; an empty production value means "provider off"). The landing cannot import that file
 * (it is backend code), so this list is the landing's copy, and `scripts/live-claims.test.mjs` holds
 * it against the production values: an add-on whose production value is empty must be here (or on
 * the owner's allow-list, `scripts/live-claims-allowlist.json`). Take an id off once its production
 * value is set.
 *
 * Such an add-on stays listed with its price (owner decision, ACA-2971): every place that draws it
 * shows the Coming chip, never Live, whatever an Ops status record says, and nothing removes it.
 * Pure, with no app imports, so the documents, the share pictures and the tests can all read it.
 */
import type { AddOnId } from "./plan-facts";

/** Own WhatsApp number: `WHATSAPP_PHONE_NUMBER_ID.production` is empty. */
export const NOT_CONFIGURED_ADD_ONS: readonly AddOnId[] = ["whatsapp_number"];

/** True for a price book add-on the landing shows as Coming until production is configured for it. */
export const isAddOnNotConfigured = (id: string | null | undefined): boolean =>
  typeof id === "string" && (NOT_CONFIGURED_ADD_ONS as readonly string[]).includes(id);

/**
 * Message channels production cannot send on yet. WhatsApp: no production phone number id. Every
 * landing place that offers the channel (the plan allowance, a works-with list, a feature row)
 * shows it as Coming.
 */
export type NotConfiguredChannel = "whatsapp";

/** The channels production cannot send on yet (`NotConfiguredChannel`). */
export const NOT_CONFIGURED_CHANNELS: readonly NotConfiguredChannel[] = ["whatsapp"];

/** True when production cannot send on this channel yet. */
export const isChannelNotConfigured = (channel: NotConfiguredChannel): boolean =>
  NOT_CONFIGURED_CHANNELS.includes(channel);
