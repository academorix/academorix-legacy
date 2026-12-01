import {
  DATA_REGION_REGISTRY,
  LEGAL_VERSION,
  PROCESSOR_CATALOGUE,
  type DataRegion,
  type ErrorCode,
  type ProcessorEntry,
} from "@academorix/domain";

import {
  approvedRoutes,
  legalVersionKnown,
  LEGAL_AI_ROUTES,
  type ApprovedRoute,
} from "./bedrock-route-gate.function";
import type { AiProviderId } from "../../provider/functions/provider-policy.function";

/*
 * Data residency for every AI surface (ACA-2747, legal v2.2 as the owner ruled it on ACA-2623:
 * "AI processing by our approved AI providers in the EU or US, with consent"). ONE pure function,
 * `aiResidencyVerdict`, decides for every model call the engine makes for an academy and for every
 * chat turn, card run, tool call (in-app and MCP), channel message and scheduled brief whether the
 * academy's data may go where the call would send it. Callers read the inputs (the academy's region
 * from tenancy, the cell's region, the academy's recorded channel providers) and act on the answer;
 * nobody keeps a copy of these rules.
 *
 * It lives here, in the os-tier AI service, so both sides ask the same function (CTO ruling D3,
 * 29 Nov): the engine's own generate path (`residency-gate.ts`: `ai.generate`, `ai.stream`,
 * `ai.step` and `ai.generatePlatform` about an academy) covers every product caller, whoever it is,
 * and the assistant re-exports it (insights/assistant/residency.ts, policy/residency-api.ts) for
 * the checks only it can make (channels, MCP, children). Pure: no I/O, no Encore.
 *
 * In order, the first that fails refuses:
 *   1. the academy's data region is a registry id (`tenants.data_region`); anything else, an
 *      unreadable answer included, is UNKNOWN and refused: nothing is sent anywhere;
 *   2. the region is open (status `live`, with a hosting place): storage in our region;
 *   3. the cell serving the call is the academy's own region: whatever the AI surface keeps
 *      (threads, drafts, transcripts, the channel conversation) is stored in that region only;
 *   4. our own model runs (every surface but MCP, where the person's outside assistant runs its
 *      own): the legal version in force names approved routes (`LEGAL_AI_ROUTES`, the route gate's
 *      one allow-list, read here, never copied) AND the region's processor policy lets that
 *      provider process there at that place (`processors.anthropic` / `processors.bedrock`, not
 *      `off`, same location). A known route must be one of them;
 *   5. a channel message: the channel's provider (Meta for WhatsApp, Telegram, the Apple messaging
 *      service provider, the inbound mail provider) is on the processor register
 *      (`PROCESSOR_CATALOGUE`, the single source of the Data residency page), its place is
 *      confirmed (never `unconfirmed`), and the academy recorded THAT provider at THAT place
 *      (`assistant_channel_providers`). A provider or place that changed since the record pauses
 *      the channel until the academy records it again;
 *   6. children: a call carrying a child's data needs the academy's AI switch on, and every child
 *      in it needs their guardian's AI consent (a child without it is counted, never sent).
 */

/** Where an AI call comes from. `mcp`: the person's outside assistant runs the model, not us. */
export type AiSurface = "chat" | "capability" | "mcp" | "channel" | "brief" | "workflow";

/** Surfaces on which our own model (an approved provider) runs. */
export const OWN_INFERENCE_SURFACES: readonly AiSurface[] = [
  "chat",
  "capability",
  "channel",
  "brief",
  "workflow",
];

/** The AI providers an approved route can name (`AiProviderId`). */
export type AiInferenceProvider = AiProviderId;

/** Why a call may not go ahead, in the order the rules run. */
export type ResidencyRefusal =
  | "region_unknown"
  | "region_not_open"
  | "storage_elsewhere"
  | "legal_version_unknown"
  | "no_approved_provider"
  | "provider_not_approved"
  | "channel_provider_not_in_register"
  | "channel_location_unconfirmed"
  | "channel_provider_not_recorded"
  | "channel_provider_changed"
  | "children_switch_off"
  | "children_consent_missing";

export const RESIDENCY_REFUSALS: readonly ResidencyRefusal[] = [
  "region_unknown",
  "region_not_open",
  "storage_elsewhere",
  "legal_version_unknown",
  "no_approved_provider",
  "provider_not_approved",
  "channel_provider_not_in_register",
  "channel_location_unconfirmed",
  "channel_provider_not_recorded",
  "channel_provider_changed",
  "children_switch_off",
  "children_consent_missing",
];

/** The assistant's stable error code of each refusal (error-codes-services.ts). */
export const RESIDENCY_CODE: Readonly<Record<ResidencyRefusal, ErrorCode>> = {
  region_unknown: "assistant_residency_region_unknown",
  region_not_open: "assistant_residency_region_not_open",
  storage_elsewhere: "assistant_residency_storage_elsewhere",
  legal_version_unknown: "assistant_residency_legal_version_unknown",
  no_approved_provider: "assistant_residency_no_approved_provider",
  provider_not_approved: "assistant_residency_provider_not_approved",
  channel_provider_not_in_register: "assistant_residency_channel_provider_not_in_register",
  channel_location_unconfirmed: "assistant_residency_channel_location_unconfirmed",
  channel_provider_not_recorded: "assistant_residency_channel_provider_not_recorded",
  channel_provider_changed: "assistant_residency_channel_provider_changed",
  children_switch_off: "assistant_residency_children_switch_off",
  children_consent_missing: "assistant_residency_children_consent_missing",
};

/**
 * The engine's stable error code of each refusal (error-codes-platform.ts): what `ai.generate`,
 * `ai.stream`, `ai.step` and `ai.generatePlatform` answer, so every caller sees the same code.
 */
export const AI_RESIDENCY_CODE: Readonly<Record<ResidencyRefusal, ErrorCode>> = {
  region_unknown: "ai_residency_region_unknown",
  region_not_open: "ai_residency_region_not_open",
  storage_elsewhere: "ai_residency_storage_elsewhere",
  legal_version_unknown: "ai_residency_legal_version_unknown",
  no_approved_provider: "ai_residency_no_approved_provider",
  provider_not_approved: "ai_residency_provider_not_approved",
  channel_provider_not_in_register: "ai_residency_channel_provider_not_in_register",
  channel_location_unconfirmed: "ai_residency_channel_location_unconfirmed",
  channel_provider_not_recorded: "ai_residency_channel_provider_not_recorded",
  channel_provider_changed: "ai_residency_channel_provider_changed",
  children_switch_off: "ai_residency_children_switch_off",
  children_consent_missing: "ai_residency_children_consent_missing",
};

/** One clear English sentence per refusal (no academy, person or record in it). */
export const RESIDENCY_MESSAGE: Readonly<Record<ResidencyRefusal, string>> = {
  region_unknown:
    "Academorix AI is stopped for this academy: its data region can't be read, so nothing is sent anywhere",
  region_not_open: "Academorix AI is not available in this academy's data region yet",
  storage_elsewhere:
    "Academorix AI is stopped: this academy's data is held in another region, and AI data is stored only in the academy's own region",
  legal_version_unknown:
    "Academorix AI is stopped: the legal terms in force have no approved list of AI providers and Regions",
  no_approved_provider:
    "Academorix AI is not available in this academy's data region: no approved AI provider processes for it",
  provider_not_approved:
    "This AI provider can't process for this academy: only approved providers in approved Regions do",
  channel_provider_not_in_register:
    "This chat channel isn't available: its provider is not on the list of processors yet",
  channel_location_unconfirmed:
    "This chat channel isn't available: where its provider processes messages is not confirmed yet",
  channel_provider_not_recorded:
    "This chat channel isn't available: the academy hasn't recorded its provider in Settings → AI",
  channel_provider_changed:
    "This chat channel is paused: its provider or where it processes changed, so the academy records it again in Settings → AI",
  children_switch_off:
    "Children's data goes to Academorix AI only while the academy's AI switch is on",
  children_consent_missing:
    "Children's data goes to Academorix AI only with their guardian's consent",
};

/**
 * An assistant chat channel: the same four as the assistant's `AssistantChannel`
 * (insights/assistant/security/channel-rules.ts). This tier never imports a product service, so
 * the assistant proves the two are the same union at compile time (its residency.ts).
 */
export type AiAssistantChannel = "whatsapp" | "telegram" | "email" | "apple";

export const ASSISTANT_CHANNELS: readonly AiAssistantChannel[] = [
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

export const isAssistantChannel = (v: unknown): v is AiAssistantChannel =>
  typeof v === "string" && ASSISTANT_CHANNELS.some((c) => c === v);

/** The provider every message of one assistant channel passes through. */
export interface ChannelProviderSpec {
  channel: AiAssistantChannel;
  /** Its key on the processor register (`PROCESSOR_CATALOGUE`); a missing row refuses the channel. */
  processorKey: string;
  /** The provider as the legal draft names it (apps/academorix/docs/src/internal/policies/legal/drafts/v1.0.2-…), for the admin page. */
  name: string;
  /** What has to happen before its place is known (an owner step, a provider read). */
  pending: string;
}

/**
 * The channel → provider catalogue (ACA-2753 legal draft P4, sub-processor rows). A provider joins
 * the register (processors.ts) in the commit that turns its channel's code on (ACA-2735, 2737,
 * 2738, 2739); until then, and until its place is confirmed (ACA-1088), its channel is refused.
 */
export const AI_CHANNEL_PROVIDERS: Readonly<Record<AiAssistantChannel, ChannelProviderSpec>> = {
  whatsapp: {
    channel: "whatsapp",
    processorKey: "whatsapp",
    name: "Meta Platforms (WhatsApp Business Platform, Cloud API)",
    pending: "ACA-1088: Meta's processing location for the Cloud API",
  },
  telegram: {
    channel: "telegram",
    processorKey: "telegram",
    name: "Telegram (Bot API)",
    pending: "ACA-1088 and counsel question 2: Telegram's location and terms",
  },
  email: {
    channel: "email",
    processorKey: "assistantInboundMail",
    name: "The inbound mail provider",
    pending: "ACA-2738: the inbound mail provider is chosen, then ACA-1088",
  },
  apple: {
    channel: "apple",
    processorKey: "appleMessagesForBusiness",
    name: "Apple Messages for Business, through a messaging service provider",
    pending: "ACA-2757: the owner chooses the messaging service provider, then ACA-1088",
  },
};

/** The academy's record of the provider one channel passes through (assistant_channel_providers). */
export interface ChannelProviderRecord {
  channel: AiAssistantChannel;
  /** The register key recorded. */
  processorKey: string;
  /** The register's place when it was recorded (`placeOf`). */
  place: string;
  /** ISO time it was recorded. */
  recordedAt: string;
}

/** A register row's place as one comparable word: `where`, plus `:location` when it has one. */
export const placeOf = (p: Pick<ProcessorEntry, "where" | "location">): string =>
  p.location ? `${p.where}:${p.location}` : p.where;

/** The register row for a key, or null when the provider is not on the register. */
export function registerRow(
  key: string,
  catalogue: readonly ProcessorEntry[] = PROCESSOR_CATALOGUE,
): ProcessorEntry | null {
  return catalogue.find((p) => p.key === key) ?? null;
}

/** Why one channel may not carry AI messages for the academy, or null when it may. */
export function channelRefusal(
  channel: string,
  record: ChannelProviderRecord | null,
  catalogue: readonly ProcessorEntry[] = PROCESSOR_CATALOGUE,
): ResidencyRefusal | null {
  if (!isAssistantChannel(channel)) return "channel_provider_not_in_register";
  const spec = AI_CHANNEL_PROVIDERS[channel];
  const row = registerRow(spec.processorKey, catalogue);
  if (!row) return "channel_provider_not_in_register";
  if (row.where === "unconfirmed") return "channel_location_unconfirmed";
  if (!record || record.channel !== channel) return "channel_provider_not_recorded";
  if (record.processorKey !== spec.processorKey || record.place !== placeOf(row))
    return "channel_provider_changed";
  return null;
}

/**
 * The approved routes for an academy in `region` under `legalVersion`: the legal allow-list
 * (`LEGAL_AI_ROUTES`, compared in full) narrowed to the providers the region's processor policy
 * lets process at that exact place.
 */
export function regionInferenceRoutes(
  region: DataRegion,
  legalVersion: string | null | undefined,
  table: Readonly<Record<string, readonly ApprovedRoute[]>> = LEGAL_AI_ROUTES,
): ApprovedRoute[] {
  return approvedRoutes(legalVersion, table).filter((r) => {
    const policy = region.processors[r.provider];
    return policy.use !== "off" && policy.location === r.location;
  });
}

/** What one call would send, as the caller knows it. */
export interface ResidencyInput {
  surface: AiSurface;
  /** The academy's data region as tenancy answers it (`tenants.data_region`); null = unreadable. */
  academyRegion: string | null | undefined;
  /** The region id of the cell serving the call (`currentRegion().id`). */
  servedRegion: string;
  /** The route the call will use, when the caller knows it (provider + Region or inference geo). */
  inference?: { provider: AiInferenceProvider; location: string } | null;
  /** A channel message: the channel and the academy's record for it (null = none recorded). */
  channel?: { channel: string; record: ChannelProviderRecord | null } | null;
  /**
   * Children whose data the call carries: `sent` children in all, `withoutConsent` of them with no
   * AI consent from a guardian; omitted = none.
   */
  children?: { sent: number; withoutConsent: number; academySwitchOn: boolean } | null;
}

export interface ResidencyContext {
  /** The legal version in force (default `LEGAL_VERSION`). */
  legalVersion?: string | null;
  registry?: readonly DataRegion[];
  catalogue?: readonly ProcessorEntry[];
  routes?: Readonly<Record<string, readonly ApprovedRoute[]>>;
  /** The error codes the refusal carries (default the assistant's `RESIDENCY_CODE`). */
  codes?: Readonly<Record<ResidencyRefusal, ErrorCode>>;
}

export type ResidencyVerdict =
  | { allowed: true; region: DataRegion; routes: readonly ApprovedRoute[] }
  | { allowed: false; reason: ResidencyRefusal; code: ErrorCode; message: string };

const refuse = (
  reason: ResidencyRefusal,
  codes: Readonly<Record<ResidencyRefusal, ErrorCode>> = RESIDENCY_CODE,
): ResidencyVerdict => ({
  allowed: false,
  reason,
  code: codes[reason],
  message: RESIDENCY_MESSAGE[reason],
});

/** The academy's region entry: null when the id is not in the registry (unknown). */
export function knownRegion(
  id: string | null | undefined,
  registry: readonly DataRegion[] = DATA_REGION_REGISTRY,
): DataRegion | null {
  if (typeof id !== "string" || !id) return null;
  return registry.find((r) => r.id === id) ?? null;
}

/** THE residency decision for one AI call. Pure; see the rules at the top of this file. */
export function aiResidencyVerdict(
  input: ResidencyInput,
  ctx: ResidencyContext = {},
): ResidencyVerdict {
  const registry = ctx.registry ?? DATA_REGION_REGISTRY;
  const table = ctx.routes ?? LEGAL_AI_ROUTES;
  const legalVersion = ctx.legalVersion === undefined ? LEGAL_VERSION : ctx.legalVersion;
  const no = (reason: ResidencyRefusal) => refuse(reason, ctx.codes);
  // 1. Region: unknown (not in the registry, unreadable, blank) is refused.
  const region = knownRegion(input.academyRegion, registry);
  if (!region) return no("region_unknown");
  // 2. Storage in our region: the region must be open and have a hosting place.
  if (region.status !== "live" || region.hosting === null) return no("region_not_open");
  // 3. The serving cell is the academy's own region.
  if (input.servedRegion !== region.id) return no("storage_elsewhere");
  // 4. Inference only with approved providers in approved Regions.
  let routes: readonly ApprovedRoute[] = [];
  if (OWN_INFERENCE_SURFACES.includes(input.surface)) {
    if (!legalVersionKnown(legalVersion, table)) return no("legal_version_unknown");
    routes = regionInferenceRoutes(region, legalVersion, table);
    if (!routes.length) return no("no_approved_provider");
    const want = input.inference;
    if (
      want &&
      !routes.some((r) => r.provider === want.provider && r.location === want.location.trim())
    )
      return no("provider_not_approved");
  }
  // 5. Channels: a provider on the register, at a confirmed place, recorded by the academy.
  if (input.surface === "channel" && !input.channel) return no("channel_provider_not_recorded");
  if (input.channel) {
    const why = channelRefusal(input.channel.channel, input.channel.record, ctx.catalogue);
    if (why) return no(why);
  }
  // 6. Children: the academy's switch, then each child's guardian consent.
  const kids = input.children;
  if (kids && (kids.sent > 0 || kids.withoutConsent > 0)) {
    if (!kids.academySwitchOn) return no("children_switch_off");
    if (kids.withoutConsent > 0) return no("children_consent_missing");
  }
  return { allowed: true, region, routes };
}

/** One model call as the engine sees it: the academy's region, the serving cell, the route picked. */
export interface EngineResidencyInput {
  /** The academy's data region as tenancy answers it; null or `unknown` = unreadable. */
  academyRegion: string | null | undefined;
  /** The region id of the cell serving the call (`currentRegion().id`). */
  servedRegion: string;
  /** The provider and place the call would run on (`routeOf`: Bedrock's Region, Claude's geo). */
  route: { provider: AiInferenceProvider; location: string };
}

/**
 * The engine's question to `aiResidencyVerdict` for one model call made for an academy (own
 * inference, the route the engine picked), answered with the engine's own codes
 * (`AI_RESIDENCY_CODE`). Every caller of `ai.generate`, `ai.stream`, `ai.step` and an academy's
 * `ai.generatePlatform` meets it (residency-gate.ts), so no product can forget it. Pure.
 */
export function engineResidency(
  input: EngineResidencyInput,
  ctx: ResidencyContext = {},
): ResidencyVerdict {
  return aiResidencyVerdict(
    {
      surface: "capability",
      academyRegion: input.academyRegion,
      servedRegion: input.servedRegion,
      inference: input.route,
    },
    { ...ctx, codes: ctx.codes ?? AI_RESIDENCY_CODE },
  );
}
