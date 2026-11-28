// Academorix file contract:
// Purpose: integration, part of this unit.
// Boundary: what integration declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import { fromPublicId, toPublicId, withGlobal } from "@academorix/db";
import { EPTS_PRICE_MINOR, WEARABLE_PROVIDERS } from "@academorix/domain";
import { scheduling } from "~encore/clients";

import type { ActionContext } from "../../lib/kit/action";
import { gate } from "./gate";
import {
  footbarConfig,
  footbarWebhookToken,
  type FootbarConfig,
} from "./src/modules/wearables/services/footbar-config.service";
import { PlacementRow, type Placement } from "./entities";
import { budgetNow } from "./src/modules/wearables/services/footbar-client.service";
import { getOrm } from "./orm";
import { names } from "./sessions";

export interface FootbarIntegrationWire {
  provider: string;
  appName: string;
  scope: string;
  tier: string;
  sandbox: boolean;
  /** Academy-owned tracker fleet. Not modelled yet: reported as unregistered. */
  fleet: { registered: boolean; trackers: number; note: string };
  connections: {
    athleteId: string;
    athleteName: string;
    teamName: string | null;
    status: string;
    connectedAt: string;
    lastSyncAt: string | null;
    sessions: number;
    statusReason: string | null;
  }[];
  /** Every status, zero-filled (connected · needs_reconnect · revoked). */
  counts: Record<string, number>;
  budget: {
    used: number;
    cap: number | null;
    ratio: number | null;
    level: string;
    resetsAt: string;
    alertAt: number;
  };
  webhook: {
    status: "not_configured" | "healthy" | "failing";
    lastDeliveryAt: string | null;
    note: string;
  };
  eptsPricePerUnit: { amountMinor: number; currency: string };
}

const APP_NAME = "Academorix";

const WEBHOOK_NOTE = {
  not_configured:
    "The webhook isn't configured for this environment; sessions are imported when a family connects and on each sync.",
  healthy: "Footbar notifies Academorix of new sessions; each one is re-fetched through the API.",
  failing:
    "Some webhook deliveries in the last week weren't processed within an hour — they are retried automatically.",
} as const;

/** Team names for the connection list (scheduling's teams, the caller's tenant). */
async function teamNames(teamIds: string[]): Promise<Map<string, string>> {
  if (!teamIds.length) return new Map();
  try {
    const r = await scheduling.teamsInfo({ teamIds });
    return new Map(r.teams.map((t) => [t.id, t.name]));
  } catch {
    return new Map();
  }
}

/** What `footbarIntegrationHandler` reads inside the transaction. */
export interface IntegrationRead {
  tenantId: string;
  cfg: FootbarConfig;
  conns: {
    athlete_id: string;
    status: string;
    connected_at: Date | null;
    created_at: Date;
    last_sync_at: Date | null;
    status_reason: string | null;
    sessions: number;
  }[];
  placements: Placement[];
}

/** Settings → Integrations → Footbar: the connection rows and the football placements. */
export async function footbarIntegrationHandler({
  a,
  em,
}: ActionContext): Promise<IntegrationRead> {
  await gate.requireModule("wearables", a.tenantID);
  const cfg = footbarConfig();
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const conns = await em.execute<IntegrationRead["conns"]>(
    `SELECT c.athlete_id::text AS athlete_id, c.status, c.connected_at, c.created_at,
              c.last_sync_at, c.status_reason,
              (SELECT count(*)::int FROM wearable_sessions s WHERE s.tenant_id = ?::uuid AND s.athlete_id = c.athlete_id) AS sessions
         FROM connections c
        WHERE c.tenant_id = ?::uuid AND c.provider = 'footbar' AND c.status <> 'pending'
        ORDER BY c.connected_at DESC NULLS LAST
        LIMIT 500`,
    [tenantUuid, tenantUuid],
  );
  const ids = conns.map((c) => toPublicId("athlete", c.athlete_id) as string);
  const placements = ids.length
    ? await em.find(
        PlacementRow,
        { athleteId: { $in: ids as never[] }, active: true, sportKey: "football" },
        { filters: { scope: false } },
      )
    : [];
  return { tenantId: a.tenantID, cfg, conns, placements };
}

/** After the transaction: names, team names, the webhook health and the weekly meter. */
export async function finishFootbarIntegration(
  read: IntegrationRead,
): Promise<FootbarIntegrationWire> {
  const { tenantId, cfg, conns, placements } = read;
  const orm = await getOrm();
  const athleteIds = conns.map((c) => toPublicId("athlete", c.athlete_id) as string);
  const teamOf = new Map(placements.map((p) => [p.athleteId as string, p.teamId as string]));
  const [athleteNames, teams] = await Promise.all([
    names(tenantId, athleteIds),
    teamNames([...new Set(teamOf.values())]),
  ]);
  const counts: Record<string, number> = { connected: 0, needs_reconnect: 0, revoked: 0 };
  for (const c of conns) counts[c.status] = (counts[c.status] ?? 0) + 1;
  const last = await withGlobal(orm, (em) =>
    em.execute<{ at: Date | null; failed: number }[]>(
      `SELECT max(received_at) AS at,
              count(*) FILTER (WHERE processed_at IS NULL AND received_at < now() - interval '1 hour')::int AS failed
         FROM webhook_deliveries WHERE received_at > now() - interval '7 days'`,
    ),
  );
  const b = await budgetNow();
  const lastAt = last[0]?.at ? new Date(last[0].at).toISOString() : null;
  const webhookStatus = !footbarWebhookToken()
    ? "not_configured"
    : (last[0]?.failed ?? 0) > 0
      ? "failing"
      : "healthy";
  return {
    provider: "footbar",
    appName: APP_NAME,
    scope: WEARABLE_PROVIDERS.footbar.scope,
    tier: cfg.tier,
    sandbox: cfg.sandbox,
    fleet: {
      registered: false,
      trackers: 0,
      note: "Academy tracker fleets aren't registered in Academorix yet; sessions arrive from each player's own Footbar account once a family connects it.",
    },
    connections: conns.map((c) => {
      const athleteId = toPublicId("athlete", c.athlete_id) as string;
      const teamId = teamOf.get(athleteId);
      return {
        athleteId,
        athleteName: athleteNames.get(athleteId) ?? "",
        teamName: teamId ? (teams.get(teamId) ?? null) : null,
        status: c.status,
        connectedAt: new Date(c.connected_at ?? c.created_at).toISOString(),
        lastSyncAt: c.last_sync_at ? new Date(c.last_sync_at).toISOString() : null,
        sessions: c.sessions,
        statusReason: c.status_reason,
      };
    }),
    counts,
    budget: {
      used: b.used,
      cap: b.cap,
      ratio: b.ratio,
      level: b.level,
      resetsAt: b.resetsAt,
      alertAt: 0.7,
    },
    webhook: {
      status: webhookStatus,
      lastDeliveryAt: lastAt,
      note: WEBHOOK_NOTE[webhookStatus],
    },
    eptsPricePerUnit: { amountMinor: EPTS_PRICE_MINOR[cfg.tier], currency: "EUR" },
  };
}
