import { fromPublicId, newPublicId, withGlobal, withTenant } from "@academorix/db";
import type { MikroORM } from "@mikro-orm/postgresql";
import { beforeAll, describe, expect, it } from "vitest";

import type { TenantErasureRequestedV1 } from "../../../../../../platform/tenancy/src/infra/topics";
import { onTenantErasure } from "../listeners/erasure.listener";
import { getOrm } from "../../../database/orm";

/*
 * video-analysis' tenant-erasure handler (video DPIA section 8): `due` hard-deletes the academy's
 * matches, track identities, metrics, spoken notes, skills challenges and attempts, and its `known_tenants` row
 * (and only that academy's); `requested` / `cancelled` change nothing; a redelivery is a no-op.
 */
const A = newPublicId("tenant");
const B = newPublicId("tenant");
let orm: MikroORM;

const msg = (tenantId: string, kind: TenantErasureRequestedV1["kind"]) => ({
  version: 1 as const,
  dedupeKey: `erasure:${tenantId}:test:${kind}`,
  tenantId,
  kind,
  source: "owner",
  eraseAfter: null,
  occurredAt: new Date().toISOString(),
});

const u = (kind: Parameters<typeof newPublicId>[0]) => fromPublicId(kind, newPublicId(kind));

async function seed(tenantId: string) {
  const t = fromPublicId("tenant", tenantId);
  const match = u("videoMatch");
  const challenge = u("skillChallenge");
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    await em.execute(
      `INSERT INTO known_tenants (tenant_id, first_seen_at) VALUES (?::uuid, now())
       ON CONFLICT DO NOTHING`,
      [t],
    );
    await em.execute(
      `INSERT INTO video_matches (id, tenant_id, fixture_id, team_id, sport_key, team_side,
         starts_at, status, video_state, created_by, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 'football', 'home', now(), 'review', 'none',
         ?::uuid, now())`,
      [match, t, u("fixture"), u("team"), u("user")],
    );
    await em.execute(
      `INSERT INTO video_track_identities (id, tenant_id, match_id, track_id, team_side, role,
         shirt_number, number_confidence, avg_x_m, avg_y_m, athlete_id)
       VALUES (?::uuid, ?::uuid, ?::uuid, 't1', 'home', 'player', 4, 0.9, 1, 1, ?::uuid)`,
      [u("videoTrackIdentity"), t, match, u("athlete")],
    );
    await em.execute(
      `INSERT INTO video_player_metrics (id, tenant_id, match_id, job_id, track_id, metric, value,
         confidence)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 't1', 'distance_m', 1200, 0.9)`,
      [u("videoMetric"), t, match, u("videoJob")],
    );
    // A coach's spoken note (ACA-1430): its row goes with the academy (the file is files' part).
    await em.execute(
      `INSERT INTO video_match_notes (id, tenant_id, match_id, file_id, duration_s, recorded_by,
         recorded_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, 30, ?::uuid, now())`,
      [u("videoMatchNote"), t, match, u("file"), u("user")],
    );
    await em.execute(
      `INSERT INTO skill_challenges (id, tenant_id, team_id, sport_key, kind, status, created_by,
         created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, 'football', 'keepups', 'open', ?::uuid, now())`,
      [challenge, t, u("team"), u("user")],
    );
    await em.execute(
      `INSERT INTO skill_attempts (id, tenant_id, challenge_id, athlete_id, recorded_by, status,
         clip_state, value, created_at)
       VALUES (?::uuid, ?::uuid, ?::uuid, ?::uuid, ?::uuid, 'scored', 'purged', 12, now())`,
      [u("skillAttempt"), t, challenge, u("athlete"), u("user")],
    );
  });
}

const TABLES = [
  "video_matches",
  "video_track_identities",
  "video_player_metrics",
  "video_match_notes",
  "skill_challenges",
  "skill_attempts",
] as const;

const counts = async (tenantId: string) => {
  const out: Record<string, number> = {};
  await withTenant(orm, { tenantID: tenantId }, async (em) => {
    for (const table of TABLES) {
      const [r] = await em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM ${table}`);
      out[table] = r!.n;
    }
  });
  const [k] = await withGlobal(orm, (em) =>
    em.execute<{ n: number }[]>(
      `SELECT count(*)::int AS n FROM known_tenants WHERE tenant_id = ?::uuid`,
      [fromPublicId("tenant", tenantId)],
    ),
  );
  out.known_tenants = k!.n;
  return out;
};

const all = (n: number) => ({
  ...Object.fromEntries(TABLES.map((t) => [t, n])),
  known_tenants: n,
});

beforeAll(async () => {
  orm = await getOrm();
  await seed(A);
  await seed(B);
});

describe("video-analysis tenant erasure", () => {
  it("requested and cancelled delete nothing", async () => {
    await onTenantErasure(msg(A, "requested"));
    await onTenantErasure(msg(A, "cancelled"));
    expect(await counts(A)).toEqual(all(1));
  });

  it("due erases this academy only (rows and known_tenants), and a redelivery is a no-op", async () => {
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual(all(0));
    await onTenantErasure(msg(A, "due"));
    expect(await counts(A)).toEqual(all(0));
    expect(await counts(B)).toEqual(all(1));
  });
});
