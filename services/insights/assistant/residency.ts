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
  fullLegalVersion,
  legalVersionKnown,
  LEGAL_AI_ROUTES,
  type ApprovedRoute,
} from "../../platform/ai/bedrock-route-gate";
import type { AssistantChannel } from "./security/channel-rules";

/*
 * Data residency for every AI surface (ACA-2747, legal v2.2 as the owner ruled it on ACA-2623:
 * "AI processing by our approved AI providers in the EU or US, with consent"). ONE pure function,
 * `aiResidencyVerdict`, decides for every chat turn, card run, tool call (in-app and MCP), channel
 * message and scheduled brief whether the academy's data may go where the call would send it.
 * Callers read the inputs (the academy's region from tenancy, the cell's region, the academy's
 * recorded channel providers) and act on the answer; nobody keeps a copy of these rules
 * (policy/residency-api.ts `assertAiResidency` / `residencyRefusal` are the I/O wrappers).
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

/** The AI providers an approved route can name (platform/ai `AiProviderId`). */
export type AiInferenceProvider = "anthropic" | "bedrock";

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

/** The stable error code of each refusal (error-codes-services.ts). */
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
 * An assistant chat channel on the wire: the same four as `AssistantChannel`
 * (security/channel-rules.ts); `ASSISTANT_CHANNELS` is typed by that one, so the two can't drift.
 */
export type AiAssistantChannel = "whatsapp" | "telegram" | "email" | "apple";

export const ASSISTANT_CHANNELS: readonly AssistantChannel[] = [
  "whatsapp",
  "telegram",
  "email",
  "apple",
];

export const isAssistantChannel = (v: unknown): v is AssistantChannel =>
  typeof v === "string" && ASSISTANT_CHANNELS.some((c) => c === v);

/** The provider every message of one assistant channel passes through. */
export interface ChannelProviderSpec {
  channel: AssistantChannel;
  /** Its key on the processor register (`PROCESSOR_CATALOGUE`); a missing row refuses the channel. */
  processorKey: string;
  /** The provider as the legal draft names it (docs/legal/drafts/v1.0.2-…), for the admin page. */
  name: string;
  /** What has to happen before its place is known (an owner step, a provider read). */
  pending: string;
}

/**
 * The channel → provider catalogue (ACA-2753 legal draft P4, sub-processor rows). A provider joins
 * the register (processors.ts) in the commit that turns its channel's code on (ACA-2735, 2737,
 * 2738, 2739); until then, and until its place is confirmed (ACA-1088), its channel is refused.
 */
export const AI_CHANNEL_PROVIDERS: Readonly<Record<AssistantChannel, ChannelProviderSpec>> = {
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
  channel: AssistantChannel;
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
}

export type ResidencyVerdict =
  | { allowed: true; region: DataRegion; routes: readonly ApprovedRoute[] }
  | { allowed: false; reason: ResidencyRefusal; code: ErrorCode; message: string };

const refuse = (reason: ResidencyRefusal): ResidencyVerdict => ({
  allowed: false,
  reason,
  code: RESIDENCY_CODE[reason],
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
  // 1. Region: unknown (not in the registry, unreadable, blank) is refused.
  const region = knownRegion(input.academyRegion, registry);
  if (!region) return refuse("region_unknown");
  // 2. Storage in our region: the region must be open and have a hosting place.
  if (region.status !== "live" || region.hosting === null) return refuse("region_not_open");
  // 3. The serving cell is the academy's own region.
  if (input.servedRegion !== region.id) return refuse("storage_elsewhere");
  // 4. Inference only with approved providers in approved Regions.
  let routes: readonly ApprovedRoute[] = [];
  if (OWN_INFERENCE_SURFACES.includes(input.surface)) {
    if (!legalVersionKnown(legalVersion, table)) return refuse("legal_version_unknown");
    routes = regionInferenceRoutes(region, legalVersion, table);
    if (!routes.length) return refuse("no_approved_provider");
    const want = input.inference;
    if (
      want &&
      !routes.some((r) => r.provider === want.provider && r.location === want.location.trim())
    )
      return refuse("provider_not_approved");
  }
  // 5. Channels: a provider on the register, at a confirmed place, recorded by the academy.
  if (input.surface === "channel" && !input.channel) return refuse("channel_provider_not_recorded");
  if (input.channel) {
    const why = channelRefusal(input.channel.channel, input.channel.record, ctx.catalogue);
    if (why) return refuse(why);
  }
  // 6. Children: the academy's switch, then each child's guardian consent.
  const kids = input.children;
  if (kids && (kids.sent > 0 || kids.withoutConsent > 0)) {
    if (!kids.academySwitchOn) return refuse("children_switch_off");
    if (kids.withoutConsent > 0) return refuse("children_consent_missing");
  }
  return { allowed: true, region, routes };
}

// --- Where AI data goes: the academy admin's view (Settings → AI) ------------------------------
// The wire types live here (not in policy/) so the generated client keeps them in `assistant`.

/** A display name in every catalogue locale (the registry carries them; no screen hard-codes one). */
export interface LocalisedName {
  en: string;
  ar: string;
  ru: string;
}

export interface AiDataFlowChannel {
  channel: AiAssistantChannel;
  provider: string;
  processorKey: string;
  /** The provider is on the processor register. */
  inRegister: boolean;
  /** Where it processes, as the register says (`unconfirmed` until confirmed); null = no row. */
  where: string | null;
  location: string | null;
  /** The academy's record, when one exists. */
  recordedAt: string | null;
  /** The channel may carry AI messages for this academy now (as far as residency goes). */
  allowed: boolean;
  /** Why not, when it may not. */
  refusal: ResidencyRefusal | null;
  /** What has to happen before its place is known. */
  pending: string;
}

export interface AiDataFlowRoute {
  provider: AiInferenceProvider;
  /** Amazon Bedrock: the AWS Region. The Claude API: its inference location. */
  location: string;
  /** Where the legal text says it processes, in its own words. */
  place: string;
}

/** Where an academy's AI data goes: storage, inference, chat channels and the children rule. */
export interface AiDataFlowWire {
  region: {
    id: string;
    /** The id is in the registry. */
    known: boolean;
    /** The region is open (academies live there). */
    open: boolean;
    /** The cell serving this answer is the academy's own region. */
    servedHere: boolean;
    name: LocalisedName | null;
  };
  /** Where everything the AI surface keeps is stored (the region's hosting place); null = nowhere. */
  storage: { country: string; name: LocalisedName } | null;
  /** The legal version whose approved routes apply (full major.minor.patch); null = malformed. */
  legalVersion: string | null;
  /** Where our own model may process for this academy (approved provider ∩ region policy). */
  inference: AiDataFlowRoute[];
  channels: AiDataFlowChannel[];
  children: {
    /** The academy's AI switch is on. */
    academySwitchOn: boolean;
    /** A child's data reaches AI only with the guardian's AI consent (always true; the rule). */
    guardianConsentRequired: boolean;
  };
  /** The residency answer for the in-app chat right now: allowed, or the first refusal. */
  chat: { allowed: boolean; refusal: ResidencyRefusal | null };
}

/** `GET /assistant/ai/data-flow`: where AI data goes, plus whether the caller may record providers. */
export interface AiDataFlowView extends AiDataFlowWire {
  canEdit: boolean;
}

/** `POST /assistant/ai/channel-providers`. */
export interface RecordChannelProviderRequest {
  idempotencyKey: string;
  /** whatsapp | telegram | email | apple */
  channel: string;
}

/** Builds the admin's view from the same inputs and rules as `aiResidencyVerdict`. Pure. */
export function aiDataFlow(
  input: {
    academyRegion: string | null | undefined;
    servedRegion: string;
    records: readonly ChannelProviderRecord[];
    academySwitchOn: boolean;
  },
  ctx: ResidencyContext = {},
): AiDataFlowWire {
  const registry = ctx.registry ?? DATA_REGION_REGISTRY;
  const table = ctx.routes ?? LEGAL_AI_ROUTES;
  const legalVersion = ctx.legalVersion === undefined ? LEGAL_VERSION : ctx.legalVersion;
  const region = knownRegion(input.academyRegion, registry);
  const open = !!region && region.status === "live" && region.hosting !== null;
  const chat = aiResidencyVerdict(
    { surface: "chat", academyRegion: input.academyRegion, servedRegion: input.servedRegion },
    ctx,
  );
  const inference = open && region ? regionInferenceRoutes(region, legalVersion, table) : [];
  const channels = ASSISTANT_CHANNELS.map((channel): AiDataFlowChannel => {
    const spec = AI_CHANNEL_PROVIDERS[channel];
    const row = registerRow(spec.processorKey, ctx.catalogue);
    const record = input.records.find((r) => r.channel === channel) ?? null;
    const verdict = aiResidencyVerdict(
      {
        surface: "channel",
        academyRegion: input.academyRegion,
        servedRegion: input.servedRegion,
        channel: { channel, record },
      },
      ctx,
    );
    return {
      channel,
      provider: row?.name ?? spec.name,
      processorKey: spec.processorKey,
      inRegister: !!row,
      where: row?.where ?? null,
      location: row?.location ?? null,
      recordedAt: record?.recordedAt ?? null,
      allowed: verdict.allowed,
      refusal: verdict.allowed ? null : verdict.reason,
      pending: spec.pending,
    };
  });
  return {
    region: {
      id: (input.academyRegion ?? "").slice(0, 20) || "unknown",
      known: !!region,
      open,
      servedHere: !!region && input.servedRegion === region.id,
      name: region ? { ...region.name } : null,
    },
    storage:
      open && region?.hosting
        ? { country: region.hosting.country, name: { ...region.hosting.name } }
        : null,
    legalVersion: fullLegalVersion(legalVersion),
    inference: inference.map((r) => ({
      provider: r.provider,
      location: r.location,
      place: r.place,
    })),
    channels,
    children: { academySwitchOn: input.academySwitchOn, guardianConsentRequired: true },
    chat: { allowed: chat.allowed, refusal: chat.allowed ? null : chat.reason },
  };
}
