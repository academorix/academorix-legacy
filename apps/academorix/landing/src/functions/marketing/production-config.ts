/**
 * What the landing may not show as Live yet because production cannot run it: the add-ons the price
 * book sells whose production configuration is not set (landing truth, ACA-2971, CTO 1 Dec 2026).
 *
 * The configuration itself lives in `services/platform/service-kit/env-config.ts` (non-secret values per
 * environment; an empty production value means "provider off"). The landing cannot import that file
 * (it is backend code), so this list is the landing's copy, and `scripts/live-claims.test.mjs` holds
 * it against the production values: an add-on whose production value is empty must be here (or on
 * the owner's allow-list, `scripts/live-claims-allowlist.json`). Take an id off once its production
 * value is set.
 *
 * Such an add-on stays listed with its price (owner decision, ACA-2971): every place that draws it
 * shows the Coming chip, never Live, whatever an Ops status record says, and nothing removes it.
 * Pure, with no app imports (only the domain package), so the documents, the share pictures and
 * the tests can all read it.
 */

/**
 * The add-on list is the domain's (`@academorix/domain` add-on-availability.ts), read from the same
 * per-environment values `services/platform/service-kit/env-config.ts` selects. The landing reads PRODUCTION's list
 * (`NOT_CONFIGURED_ADD_ONS`, `PRODUCTION_ADD_ON_CONFIG`) in every environment; the Apps store and the
 * console's server (`addOnStoreStatus`) read their own environment's (`addOnEnvConfig`, ACA-2971
 * lt5), so staging can install Own WhatsApp number for testing. Own WhatsApp number:
 * `WHATSAPP_PHONE_NUMBER_ID.production` is empty.
 */
export {
  NOT_CONFIGURED_ADD_ONS,
  PRODUCTION_ADD_ON_CONFIG,
  isAddOnNotConfigured,
  type AddOnEnvConfig,
} from "@academorix/domain";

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
