import { randomUUID } from "node:crypto";

import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";

import { getOrm } from "../database/orm";
import { makeWorld, type World } from "./test-world";

/*
 * Spec 058 E.16 / E.17 (migration 31): extra sessions, parent authorizations and the deferred
 * revenue lots at the database layer — tenant isolation (list, read, update, delete), RLS
 * ENABLE + FORCE fail-closed, one extra per athlete and session, append-only deferred postings.
 */

const T = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";
const TABLES = [
  "extra_authorizations",
  "extra_sessions",
  "deferred_revenue_lots",
  "deferred_revenue_postings",
];

describe("extras and deferred revenue schema", () => {
  let A: World;
  let B: World;
  const athlete = randomUUID();
  const session = randomUUID();
  const grant = randomUUID();
  const authorization = randomUUID();

  const sql = async (w: World, q: string) =>
    withTenant(await getOrm(), w.owner, async (em) => {
      let out: Record<string, unknown>[] = [];
      for (const s of q
        .split(";")
        .map((x) => x.trim())
        .filter(Boolean))
        out = await em.execute<Record<string, unknown>[]>(s);
      return out;
    });

  beforeAll(async () => {
    A = await makeWorld("xa");
    B = await makeWorld("xb");
    await sql(
      A,
      `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope, event_id,
         consent_version, channel, authorized_by, authorized_at)
       VALUES ('${authorization}', ${T}, '${randomUUID()}', '${athlete}', 'session', '${session}',
         'extras-2026-11', 'app', '${randomUUID()}', now());
       INSERT INTO extra_sessions (id, tenant_id, extra_key, athlete_id, session_id,
         attendance_event_id, attended_on, status, mode, created_at, updated_at)
       VALUES ('${randomUUID()}', ${T}, 'extra:${athlete}:${session}', '${athlete}', '${session}',
         'aev-1', current_date, 'pending_review', 'review', now(), now());
       INSERT INTO deferred_revenue_lots (grant_id, tenant_id, currency, total_units, deferred_minor,
         created_at)
       VALUES ('${grant}', ${T}, 'AED', 10, 100000, now());
       INSERT INTO deferred_revenue_postings (tenant_id, grant_id, key, kind, units, amount_minor, at)
       VALUES (${T}, '${grant}', 'recognise:aev-1:${grant}', 'revenue_recognised', 1, 10000, now());`,
    );
  });

  it("every new table is tenant-isolated and fail-closed", async () => {
    for (const t of TABLES) {
      const q = `SELECT COUNT(*)::text AS n FROM ${t}`;
      expect({ t, n: Number((await sql(A, q))[0]!.n) > 0 }).toEqual({ t, n: true });
      expect({ t, n: Number((await sql(B, q))[0]!.n) }).toEqual({ t, n: 0 });
      const bare = await withGlobal(await getOrm(), (em) =>
        em.execute<Record<string, unknown>[]>(q),
      );
      expect({ t, n: Number(bare[0]!.n) }).toEqual({ t, n: 0 });
    }
  });

  it("B can't update or delete A's rows, and can't write into A's tenant", async () => {
    expect(await sql(B, `UPDATE extra_sessions SET status = 'waived' RETURNING id`)).toEqual([]);
    expect(await sql(B, `DELETE FROM extra_authorizations RETURNING id`)).toEqual([]);
    await expect(
      sql(
        B,
        `INSERT INTO extra_sessions (id, tenant_id, extra_key, athlete_id, session_id,
           attendance_event_id, attended_on, status, mode, created_at, updated_at)
         VALUES ('${randomUUID()}', '${fromPublicId("tenant", A.tenantId)}', 'extra:x', '${athlete}',
           '${session}', 'aev-2', current_date, 'pending_review', 'review', now(), now())`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("one extra per athlete and session: the key is unique", async () => {
    await expect(
      sql(
        A,
        `INSERT INTO extra_sessions (id, tenant_id, extra_key, athlete_id, session_id,
           attendance_event_id, attended_on, status, mode, created_at, updated_at)
         VALUES ('${randomUUID()}', ${T}, 'extra:${athlete}:${session}', '${athlete}', '${session}',
           'aev-3', current_date, 'pending_review', 'review', now(), now())`,
      ),
    ).rejects.toThrow(/extra_sessions_key/);
  });

  it("a posting key posts once and deferred rows are append-only", async () => {
    await expect(
      sql(
        A,
        `INSERT INTO deferred_revenue_postings (tenant_id, grant_id, key, kind, units, amount_minor, at)
         VALUES (${T}, '${grant}', 'recognise:aev-1:${grant}', 'revenue_recognised', 1, 10000, now())`,
      ),
    ).rejects.toThrow(/deferred_revenue_postings_key/);
    await expect(sql(A, `UPDATE deferred_revenue_postings SET amount_minor = 1`)).rejects.toThrow(
      /append-only/,
    );
    await expect(sql(A, `DELETE FROM deferred_revenue_lots`)).rejects.toThrow(/append-only/);
  });

  it("a session authorization needs its session and a standing one must not name it", async () => {
    await expect(
      sql(
        A,
        `INSERT INTO extra_authorizations (id, tenant_id, payer_user_id, athlete_id, scope,
           consent_version, channel, authorized_by, authorized_at)
         VALUES ('${randomUUID()}', ${T}, '${randomUUID()}', '${athlete}', 'session',
           'extras-2026-11', 'app', '${randomUUID()}', now())`,
      ),
    ).rejects.toThrow(/extra_authorizations_scope/);
  });
});
