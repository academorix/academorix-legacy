import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import type { InferEntity } from "@mikro-orm/core";
import { api } from "encore.dev/api";
import { ai, config, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../../platform/service-kit/auth-data";
import {
  can,
  requirePermission,
  tenantCaller,
} from "../../../../../../../platform/service-kit/authz";
import {
  currentRegion,
  currentRegistry,
} from "../../../../../../../platform/service-kit/env-config";
import { coded, guard } from "../../../../../../../platform/service-kit/errors";
import {
  idempotent,
  idempotencyActor,
} from "../../../../../../../platform/service-kit/idempotency";
import { recordAudit } from "../../../assistant/functions/audit-publish.function";
import { idempotencyStore } from "../../../../infra/cache";
import { AssistantChannelProviderRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import {
  AI_CHANNEL_PROVIDERS,
  aiDataFlow,
  aiResidencyVerdict,
  isAssistantChannel,
  placeOf,
  registerRow,
  type AiDataFlowView,
  type AiSurface,
  type ChannelProviderRecord,
  type RecordChannelProviderRequest,
  type ResidencyInput,
  type ResidencyVerdict,
} from "../residency";

/*
 * The I/O side of AI data residency (ACA-2747): it reads the inputs of the ONE pure decision
 * (`aiResidencyVerdict`, residency.ts) and acts on it. Nothing here decides on its own.
 *
 *   assistant code      `assertAiResidency(a, surface)` before a chat turn, a card run, an MCP
 *                       message, a match report run; `residencyRefusal(a, surface)` before each
 *                       chat-agent tool call (the refusal becomes the tool's error, never a crash),
 *                       each story caption, scheduled workflow and term report run (refused = the
 *                       template caption or a skipped run, no read, no model call); a channel
 *                       adapter or the brief passes `{ channel }` and the record is read here.
 *   GET    /assistant/ai/data-flow               where this academy's AI data goes (owners /
 *                                                admins: settings.tenant.view or .edit)
 *   POST   /assistant/ai/channel-providers       record the provider a channel passes through
 *                                                (settings.tenant.edit; audited)
 *   DELETE /assistant/ai/channel-providers/:channel   remove that record (the channel stops)
 *
 * The three endpoints are behind `ai.policies` (off in every environment, out of every all-on
 * list): off = not_found. The residency check itself is never behind a flag.
 *
 * The academy is the session's (AGENTS.md rule 10): the region is tenancy's answer for the caller's
 * own tenant, the records are read under RLS for that tenant, and no endpoint takes a tenant or a
 * region. An unreadable region is `unknown`, which the verdict refuses; a failed read is never kept.
 */

const REGION_TTL_MS = 60_000;
const regionCache = new Map<string, { at: number; region: string }>();

/** Tests: forget the cached regions. */
export function resetResidencyCache(): void {
  regionCache.clear();
}

/** Stand-ins for the reads (tests); the live reads are used for anything left out. */
export interface ResidencyDeps {
  region?: (a: AuthData) => Promise<string>;
  servedRegion?: () => string;
  records?: (a: AuthData & { tenantID: string }) => Promise<ChannelProviderRecord[]>;
}

type TenantCaller = AuthData & { tenantID: string };

/**
 * The live read of the academy's region (tenancy, for the session's tenant). One object so the
 * Encore tests of the surfaces that can't take `deps` (an endpoint, a cron, a subscriber) can
 * stand in for it with `vi.spyOn(residencyReads, "region")`; production code never replaces it.
 */
export const residencyReads = {
  region: async (a: AuthData): Promise<string> =>
    (await tenancy.academyDataRegion({ authData: a })).region,
};

/** The caller's academy's data region: cached a minute per tenant; unreadable = `unknown`. */
export async function academyRegion(a: TenantCaller, deps: ResidencyDeps = {}): Promise<string> {
  if (deps.region) return deps.region(a).catch(() => "unknown");
  const hit = regionCache.get(a.tenantID);
  if (hit && Date.now() - hit.at < REGION_TTL_MS) return hit.region;
  try {
    const region = await residencyReads.region(a);
    regionCache.set(a.tenantID, { at: Date.now(), region });
    return region;
  } catch {
    return "unknown";
  }
}

const servedRegionId = (deps: ResidencyDeps): string =>
  deps.servedRegion ? deps.servedRegion() : currentRegion().id;

type ProviderRow = InferEntity<typeof AssistantChannelProviderRow>;

const recordOf = (r: ProviderRow): ChannelProviderRecord | null =>
  isAssistantChannel(r.channel)
    ? {
        channel: r.channel,
        processorKey: r.processorKey,
        place: r.place,
        recordedAt: r.recordedAt.toISOString(),
      }
    : null;

/** The academy's channel provider records (RLS: the caller's tenant only). */
async function liveRecords(a: TenantCaller): Promise<ChannelProviderRecord[]> {
  const rows = await withTenant(await getOrm(), { tenantID: a.tenantID }, (em) =>
    em.find(AssistantChannelProviderRow, {}, { orderBy: { channel: "asc" } }),
  );
  return rows.map(recordOf).filter((r): r is ChannelProviderRecord => r !== null);
}

const readRecords = (a: TenantCaller, deps: ResidencyDeps) =>
  deps.records ? deps.records(a) : liveRecords(a);

export interface ResidencyOptions {
  /** A channel message: the channel it arrives on or leaves by (its record is read here). */
  channel?: string;
  inference?: ResidencyInput["inference"];
  children?: ResidencyInput["children"];
  deps?: ResidencyDeps;
}

/** The residency verdict for one AI call by the caller (the session's academy). */
export async function residencyFor(
  a: AuthData,
  surface: AiSurface,
  opts: ResidencyOptions = {},
): Promise<ResidencyVerdict> {
  const deps = opts.deps ?? {};
  if (!a.tenantID)
    return aiResidencyVerdict({ surface, academyRegion: null, servedRegion: servedRegionId(deps) });
  const caller: TenantCaller = { ...a, tenantID: a.tenantID };
  const channel = opts.channel;
  const [region, records] = await Promise.all([
    academyRegion(caller, deps),
    channel === undefined ? Promise.resolve([]) : readRecords(caller, deps),
  ]);
  return aiResidencyVerdict({
    surface,
    academyRegion: region,
    servedRegion: servedRegionId(deps),
    inference: opts.inference ?? null,
    channel:
      channel === undefined
        ? null
        : { channel, record: records.find((r) => r.channel === channel) ?? null },
    children: opts.children ?? null,
  });
}

/** Refuse the call with the verdict's code and sentence (failed_precondition). */
export async function assertAiResidency(
  a: AuthData,
  surface: AiSurface,
  opts: ResidencyOptions = {},
): Promise<void> {
  const v = await residencyFor(a, surface, opts);
  if (!v.allowed) throw coded.failedPrecondition(v.code, v.message);
}

/** The refusal sentence for a tool result, or null when the call may go ahead. */
export async function residencyRefusal(
  a: AuthData,
  surface: AiSurface,
  opts: ResidencyOptions = {},
): Promise<string | null> {
  const v = await residencyFor(a, surface, opts);
  return v.allowed ? null : v.message;
}

// --- the academy admin's endpoints -----------------------------------------------------------

export const AI_POLICIES_FLAG = "ai.policies";

const rootOf = (a: AuthData) => a.grantedPaths[0]?.split(".")[0] ?? "academy";

/** not_found while `ai.policies` is off for the caller's academy. */
async function assertPoliciesOn(a: AuthData): Promise<void> {
  if (!(await config.capabilityFlag({ key: AI_POLICIES_FLAG }, { authData: a })).on)
    throw coded.notFound("assistant_not_found", "not found");
}

const canView = (a: AuthData) =>
  can(a, "settings.tenant.view", rootOf(a)) || can(a, "settings.tenant.edit", rootOf(a));

async function view(a: TenantCaller): Promise<AiDataFlowView> {
  const [region, records, on] = await Promise.all([
    academyRegion(a),
    liveRecords(a),
    ai.availability({ authData: a }).then(
      (r) => r.on,
      () => false,
    ),
  ]);
  return {
    ...aiDataFlow(
      {
        academyRegion: region,
        servedRegion: currentRegion().id,
        records,
        academySwitchOn: on,
      },
      // ACA-3137: the cell's own region as it reports itself, so an interim EU cell's storage place
      // reads Milan or Paris, never Doha (the registry itself on every other cell).
      { registry: currentRegistry() },
    ),
    canEdit: can(a, "settings.tenant.edit", rootOf(a)),
  };
}

function channelOf(raw: string | undefined) {
  const channel = (raw ?? "").trim().toLowerCase();
  if (!isAssistantChannel(channel))
    throw coded.invalidArgument("invalid_input", "channel is whatsapp, telegram, email or apple");
  return channel;
}

export const aiDataFlowView = api(
  { expose: true, sensitive: true, auth: true, method: "GET", path: "/assistant/ai/data-flow" },
  async (): Promise<AiDataFlowView> =>
    guard(async () => {
      const a = tenantCaller();
      await assertPoliciesOn(a);
      if (!canView(a))
        throw coded.permissionDenied(
          "missing_permission",
          "missing permission settings.tenant.view",
        );
      return view(a);
    }),
);

export const recordAiChannelProvider = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/assistant/ai/channel-providers",
  },
  async (req: RecordChannelProviderRequest): Promise<AiDataFlowView> =>
    guard(async () => {
      const a = tenantCaller();
      await assertPoliciesOn(a);
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      const channel = channelOf(req.channel);
      const spec = AI_CHANNEL_PROVIDERS[channel];
      const row = registerRow(spec.processorKey);
      // A provider joins the processor register before an academy can record it.
      if (!row)
        throw coded.failedPrecondition(
          "assistant_residency_channel_provider_not_in_register",
          "This chat channel's provider is not on the list of processors yet",
        );
      const place = placeOf(row);
      await idempotent(
        idempotencyStore,
        {
          tenant: a.tenantID,
          actor: idempotencyActor(a),
          op: `channelProvider:${channel}`,
          key: req.idempotencyKey,
        },
        async () => {
          const now = new Date();
          const before = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
            const found = await em.findOne(AssistantChannelProviderRow, { channel });
            const was = found ? { processorKey: found.processorKey, place: found.place } : null;
            if (found) {
              found.processorKey = spec.processorKey;
              found.place = place;
              found.recordedBy = a.userID ?? null;
              found.recordedAt = now;
            } else {
              em.create(AssistantChannelProviderRow, {
                id: newPublicId("aiChannelProvider"),
                tenantId: a.tenantID,
                channel,
                processorKey: spec.processorKey,
                place,
                recordedBy: a.userID ?? null,
                recordedAt: now,
              });
            }
            // Tenant erasure and member erasure visit every academy listed here.
            await em.execute(
              "INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?, now()) ON CONFLICT DO NOTHING",
              [fromPublicId("tenant", a.tenantID)],
            );
            await em.flush();
            return was;
          });
          await recordAudit(a, a.tenantID, {
            action: "assistant.channel_provider_recorded",
            scopePath: rootOf(a),
            target: { type: "ai_settings", id: channel, label: row.name },
            changes: [
              {
                field: "provider",
                ...(before ? { before: before.processorKey } : {}),
                after: spec.processorKey,
                class: "internal",
              },
              {
                field: "place",
                ...(before ? { before: before.place } : {}),
                after: place,
                class: "internal",
              },
            ],
            idempotencyKey: req.idempotencyKey,
          });
          return { channel };
        },
      );
      return view(a);
    }),
);

export const removeAiChannelProvider = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "DELETE",
    path: "/assistant/ai/channel-providers/:channel",
  },
  async (req: { channel: string }): Promise<AiDataFlowView> =>
    guard(async () => {
      const a = tenantCaller();
      await assertPoliciesOn(a);
      requirePermission(a, "settings.tenant.edit", rootOf(a));
      const channel = channelOf(req.channel);
      const removed = await withTenant(await getOrm(), { tenantID: a.tenantID }, async (em) => {
        const found = await em.findOne(AssistantChannelProviderRow, { channel });
        if (!found) return null;
        const was = { processorKey: found.processorKey, place: found.place };
        em.remove(found);
        await em.flush();
        return was;
      });
      if (removed)
        await recordAudit(a, a.tenantID, {
          action: "assistant.channel_provider_removed",
          scopePath: rootOf(a),
          target: { type: "ai_settings", id: channel, label: AI_CHANNEL_PROVIDERS[channel].name },
          changes: [
            { field: "provider", before: removed.processorKey, class: "internal" },
            { field: "place", before: removed.place, class: "internal" },
          ],
        });
      return view(a);
    }),
);
