import { DATA_REGION_REGISTRY, LEGAL_VERSION } from "@academorix/domain";

import {
  fullLegalVersion,
  LEGAL_AI_ROUTES,
} from "../../../../../../platform/ai/src/modules/ai/functions/bedrock-route-gate.function";
import {
  AI_CHANNEL_PROVIDERS,
  ASSISTANT_CHANNELS,
  aiResidencyVerdict,
  knownRegion,
  regionInferenceRoutes,
  registerRow,
  type AiAssistantChannel as RuleChannel,
  type AiInferenceProvider as RuleProvider,
  type ChannelProviderRecord,
  type ResidencyContext,
  type ResidencyRefusal as RuleRefusal,
} from "../../../../../../platform/ai/src/modules/ai/functions/residency-rule";
import type { AssistantChannel } from "./security/channel-rules";

/*
 * Data residency for every AI surface (ACA-2747, threat RS). The ONE pure decision,
 * `aiResidencyVerdict`, and its rules live in the os-tier AI service
 * (services/platform/ai/src/modules/ai/functions/residency-rule.ts), because the engine's own generate path asks it on
 * every model call made for an academy, whoever the caller is (CTO ruling D3, 29 Nov); this tier
 * may import it, the AI service never imports the assistant. This file re-exports it for the
 * assistant's own checks (chat turns, tool calls, MCP, channels, children: policy/residency-api.ts)
 * and holds the admin's "where AI data goes" wire types, so the generated client keeps them in
 * `assistant`. Nothing here decides on its own.
 */
export {
  AI_CHANNEL_PROVIDERS,
  AI_RESIDENCY_CODE,
  ASSISTANT_CHANNELS,
  aiResidencyVerdict,
  channelRefusal,
  isAssistantChannel,
  knownRegion,
  OWN_INFERENCE_SURFACES,
  placeOf,
  regionInferenceRoutes,
  registerRow,
  RESIDENCY_CODE,
  RESIDENCY_MESSAGE,
  RESIDENCY_REFUSALS,
  type AiSurface,
  type ChannelProviderRecord,
  type ChannelProviderSpec,
  type ResidencyContext,
  type ResidencyInput,
  type ResidencyVerdict,
} from "../../../../../../platform/ai/src/modules/ai/functions/residency-rule";

/** Why a call may not go ahead (the rule's `ResidencyRefusal`, declared here for the wire). */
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

/** An assistant chat channel on the wire (the rule's and `AssistantChannel`, member for member). */
export type AiAssistantChannel = "whatsapp" | "telegram" | "email" | "apple";

/** The AI providers an approved route can name, on the wire (the rule's `AiInferenceProvider`). */
export type AiInferenceProvider = "anthropic" | "bedrock";

/** True only when A and B are the same union, member for member. */
type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/**
 * Compile time: the wire unions above are the rule's, and the rule's channels are the assistant's
 * `AssistantChannel` (security/channel-rules.ts). A member added on one side only fails `tsc`.
 */
export const RESIDENCY_WIRE_MATCHES_RULE: SameUnion<ResidencyRefusal, RuleRefusal> &
  SameUnion<AiAssistantChannel, RuleChannel> &
  SameUnion<AiAssistantChannel, AssistantChannel> &
  SameUnion<AiInferenceProvider, RuleProvider> = true;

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
