import { ASSISTANT_KINDS, ASSISTANT_MAX_PROMPT, isDeniedAssistantKind } from "@academorix/domain";
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { api, type Header, type Query } from "encore.dev/api";
import { randomUUID } from "node:crypto";
import { ai } from "~encore/clients";

import { tenantCaller } from "../../lib/authz";
import { guard, coded } from "../../lib/errors";
import { idempotent } from "../../lib/idempotency";
import { idempotencyStore } from "./cache";
import { studioOn, webSearchOn } from "./chat-agent";
import { AssistantRequestRow, AssistantWaitlistRow } from "./entities";
import { callerIsMinorAthlete } from "./minors";
import { getOrm } from "./orm";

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
        { tenant: a.tenantID, op: "assistantInterest", key: req.idempotencyKey },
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
  { expose: true, auth: true, method: "GET", path: "/assistant/waitlist" },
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
 * never gets it; otherwise the platform kill switch and the academy's switch decide. The apps
 * hide their AI entry points from this answer; every AI endpoint still checks on its own.
 */
export interface AssistantAvailabilityWire {
  available: boolean;
  reason: "minor_athlete" | "platform_off" | "academy_off" | null;
  /**
   * Optional assistant features the academy turned on (plan items 11 and 13), so the apps show
   * their entry points (the "Search the web" choice). Present only when at least one is on; with
   * every such flag off the answer is exactly as before. The server still checks on every use.
   */
  features?: AssistantFeaturesWire;
}

export interface AssistantFeaturesWire {
  /** Web questions in the no-record mode (`ai.webSearch` + the operator's domains). */
  webSearch?: boolean;
  /** Coach Studio proposals from the assistant (`ai.studio.agent`, staff only; item 13). */
  studio?: boolean;
}

/** The optional features on for the caller, or null when none is (nothing added to the answer). */
async function featuresFor(
  a: ReturnType<typeof tenantCaller>,
): Promise<AssistantFeaturesWire | null> {
  const f: AssistantFeaturesWire = {};
  if (await webSearchOn(a as Parameters<typeof webSearchOn>[0])) f.webSearch = true;
  if (await studioOn(a as Parameters<typeof studioOn>[0])) f.studio = true;
  return Object.keys(f).length ? f : null;
}

export const assistantAvailability = api(
  { expose: true, auth: true, method: "GET", path: "/assistant/availability" },
  async (): Promise<AssistantAvailabilityWire> =>
    guard(async () => {
      const a = tenantCaller();
      if (await callerIsMinorAthlete()) return { available: false, reason: "minor_athlete" };
      const on = await ai.availability();
      const features = on.on && a.userID ? await featuresFor(a) : null;
      return { available: on.on, reason: on.reason, ...(features ? { features } : {}) };
    }),
);
