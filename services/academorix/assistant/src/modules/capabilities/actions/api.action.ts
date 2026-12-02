import { ASSISTANT_KINDS, ASSISTANT_MAX_PROMPT, isDeniedAssistantKind } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { error as logError } from "encore.dev/log";
import { randomUUID } from "node:crypto";
import { ai, config } from "~encore/clients";

import { tenantCaller } from "#lib/authz";
import { guard, coded } from "#lib/errors";
import { idempotent, idempotencyActor } from "#lib/idempotency";
import { envConfig } from "../../../../../../platform/service-kit/env-config";
import { oauthDiscoveryOn } from "../../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { idempotencyStore } from "../../../infra/cache";
import { profileOf } from "../../chat/functions/profile.function";
import { videoAskOn } from "../../agent/functions/video-ask.function";
import { attachmentsOn } from "../../assistant/functions/attachments.function";
import {
  CAPABILITY,
  studioOn,
  webProviderOn,
  webSearchOn,
} from "../../chat/services/chat-agent.service";
import { AssistantRequestRow, AssistantWaitlistRow } from "../../../database/entities/entities";
import { callerIsMinorAthlete } from "../../ai_consent/functions/minors.function";
import { aiRoleExcluded } from "../../ai_consent/functions/role-rule.function";
import { getOrm } from "../../../database/orm";

/*
 * Interest capture for the ✨ assistant (nothing answers a prompt):
 *
 *   POST /assistant/interest   record an ask (route + record kind + id + the prompt as typed),
 *                              optionally joining the launch list. A safeguarding / medical
 *                              kind is refused — the assistant never receives those records,
 *                              not even their ids (the console's registry drops them first).
 *   GET  /assistant/waitlist   whether the caller is on the launch list.
 *   GET  /assistant/requests   the caller's own saved prompts, newest first (never anyone
 *                              else's, never a plain "notify me").
 *
 * Any signed-in member of the tenant may ask; every read is the caller's own rows.
 */

interface InterestRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  context: { route: string; kind?: string | null; recordId?: string | null };
  prompt?: string;
  assistant?: string | null;
  notify: boolean;
}

export interface AssistantInterestWire {
  id: string;
  savedAt: string;
  notifying: boolean;
}

export const assistantInterest = api(
  { expose: true, auth: true, method: "POST", path: "/assistant/interest", sensitive: true },
  async (req: InterestRequest): Promise<AssistantInterestWire> =>
    guard(async () => {
      const a = tenantCaller();
      const kind = req.context.kind?.trim() || null;
      if (isDeniedAssistantKind(kind))
        throw coded.invalidArgument(
          "assistant_assistant_never_receives_safeguarding_or_medical",
          "The assistant never receives safeguarding or medical records",
        );
      const route = req.context.route?.split(/[?#]/)[0]?.trim() ?? "";
      if (!route.startsWith("/") || route.length > 300)
        throw coded.invalidArgument("assistant_route_is_required", "route is required");
      const prompt = (req.prompt ?? "").trim();
      if (prompt.length > ASSISTANT_MAX_PROMPT)
        throw coded.invalidArgument(
          "assistant_keep_request_under",
          `Keep the request under ${ASSISTANT_MAX_PROMPT} characters`,
        );
      const assistant = req.assistant ?? null;
      if (assistant !== null && !ASSISTANT_KINDS.some((k) => k === assistant))
        throw coded.invalidArgument("assistant_unknown_assistant", "unknown assistant");
      const recordId = req.context.recordId?.trim() || null;
      if (recordId && recordId.length > 64)
        throw coded.invalidArgument("assistant_recordid_is_too_long", "recordId is too long");
      return idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: "assistantInterest",
          key: req.idempotencyKey,
        },
        async () =>
          withTenant(await getOrm(), a, async (em) => {
            // The prompt purge (retention.ts) visits every academy that saved something.
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            const now = new Date();
            const row = em.create(AssistantRequestRow, {
              id: newPublicId("assistantRequest"),
              tenantId: a.tenantID,
              userId: a.userID,
              route,
              kind: kind ? kind.slice(0, 40) : null,
              recordId: kind ? recordId : null,
              prompt,
              assistant,
              notify: req.notify,
              createdAt: now,
            });
            if (req.notify && !(await em.findOne(AssistantWaitlistRow, { userId: a.userID })))
              em.create(AssistantWaitlistRow, {
                id: randomUUID(),
                tenantId: a.tenantID,
                userId: a.userID,
                createdAt: now,
              });
            await em.flush();
            const notifying = !!(await em.findOne(AssistantWaitlistRow, { userId: a.userID }));
            return { id: row.id, savedAt: now.toISOString(), notifying };
          }),
      );
    }),
);

export const assistantWaitlist = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/waitlist" },
  async (): Promise<{ notifying: boolean }> =>
    guard(async () => {
      const a = tenantCaller();
      return withTenant(await getOrm(), a, async (em) => ({
        notifying: !!(await em.findOne(AssistantWaitlistRow, { userId: a.userID })),
      }));
    }),
);

export interface AssistantSavedRequestWire {
  id: string;
  savedAt: string;
  prompt: string;
  route: string;
  kind: string | null;
}

export const assistantRequests = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/requests", sensitive: true },
  async (q: {
    limit?: Query<number, "limit">;
  }): Promise<{
    requests: AssistantSavedRequestWire[];
  }> =>
    guard(async () => {
      const a = tenantCaller();
      const limit = Math.min(Math.max(1, Math.trunc(q.limit ?? 10)), 50);
      return withTenant(await getOrm(), a, async (em) => ({
        requests: (
          await em.find(
            AssistantRequestRow,
            { userId: a.userID, prompt: { $ne: "" } },
            { orderBy: { createdAt: "desc" }, limit },
          )
        ).map((r) => ({
          id: r.id,
          savedAt: r.createdAt.toISOString(),
          prompt: r.prompt,
          route: r.route,
          kind: r.kind ?? null,
        })),
      }));
    }),
);

/**
 * Whether Academorix AI is available to the caller, and why not (DPIA C10): an athlete under 18
 * and a member whose only roles are medical or safeguarding staff never get it (plan
 * ai-full-scope §2, "none, stated in the product"); otherwise the platform kill switch and the
 * academy's switch decide. The apps hide their AI entry points from this answer and show the
 * "not available for this role" line for `minor_athlete` / `role_excluded`; every AI endpoint
 * still checks on its own.
 */
export interface AssistantAvailabilityWire {
  available: boolean;
  reason: "minor_athlete" | "role_excluded" | "platform_off" | "academy_off" | null;
  /**
   * The optional assistant features on for the caller, read from the capability flags on the
   * server (every one off by default). Present whenever `available` is true; absent otherwise.
   * The server still checks each flag on every use.
   */
  features?: AssistantFeaturesWire;
}

export interface AssistantFeaturesWire {
  /** The tool-calling agent, chat protocol v2 (`ai.agent`). */
  agent: boolean;
  /** Saved conversations (`ai.threads`). */
  threads: boolean;
  /** Web questions in the no-record mode (`ai.webSearch` + the operator's domains). */
  webSearch: boolean;
  /** Coach Studio proposals from the assistant (`ai.studio.agent`, staff only; item 13). */
  studio: boolean;
  /** Credits priced from tokens (`ai.credits.tokenPriced`, ADR 0038). */
  credits: boolean;
  /** The Sidekick settings drawer behind the panel's gear (`ai.sidekick.settings`). */
  settings: boolean;
  /** Answer preferences: tone, length, language (`ai.preferences`). */
  preferences: boolean;
  /** "Let AI draft this" hints (`ai.hints`). */
  hints: boolean;
  /** Dictation in the mobile composer, on device (`ai.dictation`). */
  dictation: boolean;
  /** What Academorix AI may do for me (`ai.permissions`). */
  permissions: boolean;
  /**
   * Outside assistant consent and Connected apps (`ai.connectors.consent`, or `ai.oauth` where this
   * environment serves the OAuth server: Connected apps then lists the OAuth grants, ACA-2726).
   */
  connectors: boolean;
  /** AI drives the interface through the UI registry (`ai.uiTools`, ADR 0037). */
  uiTools: boolean;
  /** AI guides from guide anchors (`ai.guides`). */
  guides: boolean;
  /** Academorix AI as a Live Board participant (`ai.studio.liveParticipant`, staff only). */
  liveBoard: boolean;
  /** The Coach Studio redesign (`studio.layout.v2`, staff only). */
  studioV2: boolean;
  /** Match Day: the match event log (`match.eventLog`). */
  matchDay: boolean;
  /** Auto story drafts (`stories.auto`). */
  stories: boolean;
  /** Video match analysis (`video.analysis`). */
  video: boolean;
  /**
   * "Ask about this match" (`ai.video.ask`, staff only): on only for a US-region academy, the
   * same rule that offers the chat agent its `video_match_events` tool.
   */
  videoAsk: boolean;
  /**
   * Attach images and PDFs to a question (`ai.attachments`, ACA-1513): on only while the provider
   * in effect reads them (the Claude API; never Bedrock). The server checks every file again.
   */
  attachments: boolean;
  /**
   * Assistant quality as named modes (`ai.assistant.qualityModes`, ACA-1515): the composer shows
   * the Fast / Balanced / Smart picker (`GET /ai/quality-modes` says the academy's default and
   * lock). On only while the operator's `ai.routing.smallModel` is on too. The engine decides the
   * mode of every question again.
   */
  qualityModes: boolean;
}

/** The boolean flag behind each simple feature (webSearch and studio have their own rules). */
const FEATURE_FLAG = {
  agent: "ai.agent",
  threads: "ai.threads",
  credits: "ai.credits.tokenPriced",
  settings: "ai.sidekick.settings",
  preferences: "ai.preferences",
  hints: "ai.hints",
  dictation: "ai.dictation",
  permissions: "ai.permissions",
  connectors: "ai.connectors.consent",
  uiTools: "ai.uiTools",
  guides: "ai.guides",
  liveBoard: "ai.studio.liveParticipant",
  studioV2: "studio.layout.v2",
  matchDay: "match.eventLog",
  stories: "stories.auto",
  video: "video.analysis",
} as const satisfies Record<
  Exclude<
    keyof AssistantFeaturesWire,
    "webSearch" | "studio" | "videoAsk" | "attachments" | "qualityModes"
  >,
  string
>;

/** Features only staff see (Coach Studio is staff-only). */
const STAFF_ONLY = new Set<keyof AssistantFeaturesWire>(["liveBoard", "studioV2"]);

/** The features on for the caller: one batch flag read, then the rules for web and Studio. */
async function featuresFor(a: ReturnType<typeof tenantCaller>): Promise<AssistantFeaturesWire> {
  // Literal keys, so the flag catalogue coverage test sees each read.
  const { on } = await config.capabilityFlags({
    keys: [
      "ai.agent",
      "ai.threads",
      "ai.credits.tokenPriced",
      "ai.sidekick.settings",
      "ai.preferences",
      "ai.hints",
      "ai.dictation",
      "ai.permissions",
      "ai.connectors.consent",
      "ai.uiTools",
      "ai.guides",
      "ai.studio.liveParticipant",
      "studio.layout.v2",
      "match.eventLog",
      "stories.auto",
      "video.analysis",
      "ai.oauth",
      "ai.assistant.qualityModes",
      "ai.routing.smallModel",
    ],
  });
  const staff = profileOf(a).staff;
  const f = {} as AssistantFeaturesWire;
  for (const [feature, key] of Object.entries(FEATURE_FLAG) as [
    keyof typeof FEATURE_FLAG,
    string,
  ][])
    f[feature] = on[key] === true && (staff || !STAFF_ONLY.has(feature));
  // ACA-2726: where outside assistants connect with OAuth, Connected apps lists those grants too.
  f.connectors = f.connectors || (oauthDiscoveryOn(envConfig()) && on["ai.oauth"] === true);
  // The web choice needs the flags AND a provider with web search (not Bedrock).
  f.webSearch =
    (await webSearchOn(a as Parameters<typeof webSearchOn>[0])) &&
    (await webProviderOn(a as Parameters<typeof webProviderOn>[0]));
  f.studio = await studioOn(a as Parameters<typeof studioOn>[0]);
  f.videoAsk = staff && (await videoAskOn(a));
  f.attachments = await attachmentsOn(a, CAPABILITY);
  // ACA-1515: modes are in effect only with the deep and fast tiers on (the engine's rule too).
  f.qualityModes = on["ai.assistant.qualityModes"] === true && on["ai.routing.smallModel"] === true;
  return f;
}

export const assistantAvailability = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/availability" },
  async (): Promise<AssistantAvailabilityWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (aiRoleExcluded(a.grants)) return { available: false, reason: "role_excluded" };
      try {
        return await availabilityFor(a);
      } catch (e) {
        // ACA-3108: a read that fails (the minor check, the AI switch, a capability flag) closes
        // the assistant for this call: fail closed, never open on an error. No new word on the
        // wire: `reason` stays null; the cause is logged without the caller.
        logError("assistant availability read failed, answering unavailable", {
          error: e instanceof Error ? e.name : "unknown",
        });
        return { available: false, reason: null };
      }
    }),
);

/** The caller's availability and features (any read that throws is answered by the endpoint). */
async function availabilityFor(
  a: ReturnType<typeof tenantCaller>,
): Promise<AssistantAvailabilityWire> {
  if (await callerIsMinorAthlete()) return { available: false, reason: "minor_athlete" };
  const on = await ai.availability();
  if (!on.on || !a.userID) return { available: on.on, reason: on.reason };
  return { available: true, reason: on.reason, features: await featuresFor(a) };
}
