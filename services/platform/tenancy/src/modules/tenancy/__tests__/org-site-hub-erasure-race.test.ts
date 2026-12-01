import { emptySite, upgradeSite } from "@academorix/domain";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import type { EntityManager, MikroORM } from "@mikro-orm/postgresql";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, idem, testSlug } from "../../../../../service-kit/testing";
import { getOrm as marketingOrm } from "../../../../../../academorix/marketing/src/database/orm";
import { keepOrganisationHub } from "../../erasure/listeners/erasure-handlers.listener";
import { getOrm } from "../../../database/orm";

/*
 * ACA-931 (SITE-T04): two academies of one organisation closing at once. When an academy is erased,
 * keepOrganisationHub moves the organisation's hub row and the hub's own domains to an heir academy.
 * Threat model, one test (or more) per point:
 *
 *   1. The cross-tenant move of the hub row and its custom domains (moveHubDomains) runs inside the
 *      SAME transaction as the heir's FOR SHARE re-check: while the move is in flight the heir's
 *      close (a FOR UPDATE of its registry row, erasure.ts) cannot take the row, and nothing of the
 *      move is visible before it commits.
 *   2. The heir cannot change between the check and the move: a close of the heir that commits
 *      first is seen under the lock and the heir is passed over (the next active academy of the
 *      organisation is tried; with none left, nothing moves).
 *   3. No cross-tenant write outside that transaction: if it fails part-way, the hub row, the domain
 *      rows and the routing index are all left as they were; two academies erased at once, and a
 *      redelivery racing the first delivery, end in one consistent place; another organisation's
 *      academy is never the heir and its rows are never touched.
 *
 * The races are made deterministic with a second connection that holds a row lock the move needs
 * (the hub domain's routing-index row) and pg_blocking_pids to see the move wait on it. Encore
 * suites are not run on the build box; these run in CI. No credential or secret is involved.
 */

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

async function settle<T>(p: Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await p };
  } catch (error) {
    return { ok: false, error };
  }
}

/** The Postgres SQLSTATE of a failed statement (MikroORM copies the driver's `code`). */
const sqlState = (e: unknown): string =>
  e instanceof Error && "code" in e && typeof e.code === "string" ? e.code : String(e);

const tid = (id: string) => fromPublicId("tenant", id);

async function person(label: string) {
  const u = await identity.createUser({
    email: `${testSlug(label)}@example.test`,
    name: `${label} Haddad`,
    password: null,
    givenName: label,
    familyName: "Haddad",
    verified: true,
  });
  return authAs({ tenantID: null, userID: u.userId, name: label });
}

const academy = (slug: string, name: string) => ({
  idempotencyKey: idem(),
  name,
  sports: ["football"],
  country: "AE",
  language: "en",
  slug,
});

/** A plain published v2 site (marketing's table, as a publish leaves it). */
async function publish(tenantId: string) {
  const doc = upgradeSite(emptySite("Academy"));
  await withTenant(await marketingOrm(), { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO site_documents (tenant_id, draft, published, version, updated_by, updated_at,
                                   published_at, published_renderer)
       VALUES (?::uuid, ?::jsonb, ?::jsonb, 1, ?::uuid, now(), now(), 'v2')
       ON CONFLICT (tenant_id) DO UPDATE SET published = EXCLUDED.published`,
      [tid(tenantId), JSON.stringify(doc), JSON.stringify(doc), randomUUID()],
    ),
  );
}

/** A hub domain row stamped with `tenantId`, and its routing entry. */
async function hubDomain(orm: MikroORM, tenantId: string, tag: string) {
  const id = randomUUID();
  const hostname = `${testSlug(tag)}.horizon.example`;
  await withTenant(orm, { tenantID: tenantId }, (em) =>
    em.execute(
      `INSERT INTO custom_domains (id, tenant_id, hostname, verification_token, status, created_by,
                                   created_by_name, purpose, hub_account_id)
       VALUES (?::uuid, ?::uuid, ?, 'token', 'pending', 'usr_test', 'A Member Name', 'hub',
               (SELECT account_id FROM tenants WHERE id = ?::uuid))`,
      [id, tid(tenantId), hostname, tid(tenantId)],
    ),
  );
  await withGlobal(orm, (em) =>
    em.execute(
      `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname) VALUES (?::uuid, ?::uuid, ?)`,
      [id, tid(tenantId), hostname],
    ),
  );
  return id;
}

interface Org {
  /** The organisation's academies, in address order: [0] saved the hub last and holds its domain. */
  academies: string[];
  slug: string;
  domainId: string;
}

/**
 * An organisation with `count` academies (addresses sort in creation order), a saved hub listing
 * all of them, stamped with the first academy, and one hub domain held by the first academy.
 */
async function organisation(orm: MikroORM, tag: string, count: 2 | 3): Promise<Org> {
  const owner = await person(`${tag}owner`);
  const first = (
    await tenancy.createAcademy(academy(testSlug(`${tag}a`), "Alpha Academy"), { authData: owner })
  ).tenantId;
  const orgs = (await tenancy.myOrganizations({ authData: owner })).organizations;
  const orgId = orgs[0]?.id ?? "";
  expect(orgId).not.toBe("");
  const academies = [first];
  for (const letter of ["b", "c"].slice(0, count - 1))
    academies.push(
      (
        await tenancy.createOrganizationAcademy(
          { ...academy(testSlug(`${tag}${letter}`), `Academy ${letter}`), id: orgId },
          { authData: owner },
        )
      ).tenantId,
    );
  for (const a of academies) await publish(a);
  const slug = testSlug(`${tag}hub`);
  await tenancy.saveOrgSiteHub(
    { id: orgId, idempotencyKey: idem(), enabled: true, slug, academyIds: academies },
    { authData: owner },
  );
  await withTenant(orm, { tenantID: first }, (em) =>
    em.execute(`UPDATE org_site_hubs SET tenant_id = ?::uuid WHERE slug = ?`, [tid(first), slug]),
  );
  return { academies, slug, domainId: await hubDomain(orm, first, tag) };
}

/** Set an academy's registry status, as a close (`closing`) or a sweep leaves it. */
async function setStatus(orm: MikroORM, tenantId: string, status: "active" | "closing") {
  await withGlobal(orm, (em) =>
    em.execute(`UPDATE tenants SET status = ? WHERE id = ?::uuid`, [status, tid(tenantId)]),
  );
}

/** Where the hub and one hub domain are, as committed: hub owner, its list, domain holders, index. */
async function where(orm: MikroORM, f: Org, domainId = f.domainId) {
  const reader = f.academies[f.academies.length - 1] ?? "";
  const hubs = await withTenant(orm, { tenantID: reader }, (em) =>
    em.execute<{ tenant_id: string; academy_ids: string[] }[]>(
      `SELECT tenant_id::text AS tenant_id, academy_ids::text[] AS academy_ids
         FROM org_site_hubs WHERE slug = ?`,
      [f.slug],
    ),
  );
  const holders: string[] = [];
  for (const a of f.academies) {
    const held = await withTenant(orm, { tenantID: a }, (em) =>
      em.execute(`SELECT 1 FROM custom_domains WHERE id = ?::uuid`, [domainId]),
    );
    if (held.length) holders.push(tid(a));
  }
  const index = await withGlobal(orm, (em) =>
    em.execute<{ tenant_id: string }[]>(
      `SELECT tenant_id::text AS tenant_id FROM custom_domain_index WHERE domain_id = ?::uuid`,
      [domainId],
    ),
  );
  return {
    hub: hubs[0]?.tenant_id ?? null,
    listed: hubs[0]?.academy_ids ?? [],
    domainIn: holders,
    index: index[0]?.tenant_id ?? null,
  };
}

type Step = (em: EntityManager) => Promise<unknown>;

/**
 * A transaction on its own connection that takes what `lock` takes and keeps it until `end`, which
 * runs a last step in the same transaction (a throw rolls it back).
 */
async function hold(orm: MikroORM, lock: Step) {
  let finish: (last: Step) => void = () => {};
  const gate = new Promise<Step>((r) => {
    finish = r;
  });
  let ready: (pid: number) => void = () => {};
  const held = new Promise<number>((r) => {
    ready = r;
  });
  const done = withGlobal(orm, async (em) => {
    const me = await em.execute<{ pid: number }[]>(`SELECT pg_backend_pid() AS pid`);
    await lock(em);
    ready(me[0]?.pid ?? 0);
    const last = await gate;
    await last(em);
  });
  const pid = await Promise.race([held, done.then(() => 0)]);
  expect(pid).toBeGreaterThan(0);
  return {
    pid,
    end: (last: Step = async () => null) => {
      finish(last);
      return done;
    },
  };
}

/** Waits until some statement is blocked by the backend `pid` (its row lock). */
async function blockedBy(orm: MikroORM, pid: number) {
  for (let i = 0; i < 300; i++) {
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM pg_stat_activity a WHERE ?::int = ANY(pg_blocking_pids(a.pid))`,
        [pid],
      ),
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("nothing waited on the held lock");
}

/** The close of an academy takes its registry row FOR UPDATE (erasure.ts); bounded by a lock timeout. */
const tryClose = (orm: MikroORM, tenantId: string) =>
  settle(
    withGlobal(orm, async (em) => {
      await em.execute(`SET LOCAL lock_timeout = '300ms'`);
      await em.execute(`SELECT 1 FROM tenants WHERE id = ?::uuid FOR UPDATE`, [tid(tenantId)]);
    }),
  );

/** The hub domain's routing-index row: the last row the move writes. */
const lockIndexRow = (domainId: string) => (em: EntityManager) =>
  em.execute(`SELECT 1 FROM custom_domain_index WHERE domain_id = ?::uuid FOR UPDATE`, [domainId]);

describe("an academy's erasure keeps the hub under the heir's lock (ACA-931)", () => {
  it("1: the heir's close waits while the hub row and its domain move, and nothing shows before the commit", async () => {
    const orm = await getOrm();
    const f = await organisation(orm, "hra", 2);
    const [erased = "", heir = ""] = f.academies;
    await setStatus(orm, erased, "closing");
    const blocker = await hold(orm, lockIndexRow(f.domainId));
    const run = settle(keepOrganisationHub(orm, erased));
    await blockedBy(orm, blocker.pid);
    // The move has re-checked the heir, moved the hub row and re-written the domain row, and waits on
    // the index row. None of it is visible yet: the committed state is still all with the erased one.
    expect(await where(orm, f)).toEqual({
      hub: tid(erased),
      listed: [tid(erased), tid(heir)],
      domainIn: [tid(erased)],
      index: tid(erased),
    });
    // The heir's share lock is still held by that same transaction: its close cannot take the row.
    const close = await tryClose(orm, heir);
    expect(close.ok ? "ok" : sqlState(close.error)).toBe("55P03");
    await blocker.end();
    const done = await run;
    expect(done).toEqual({ ok: true, value: { unlisted: 1, heir: tid(heir) } });
    // Hub row, domain and routing entry moved together.
    expect(await where(orm, f)).toEqual({
      hub: tid(heir),
      listed: [tid(heir)],
      domainIn: [tid(heir)],
      index: tid(heir),
    });
    // Once the move has committed the heir's close goes ahead.
    expect((await tryClose(orm, heir)).ok).toBe(true);
  }, 240_000);

  it("2: a close of the heir that commits first is seen under the lock; the next active academy inherits", async () => {
    const orm = await getOrm();
    const f = await organisation(orm, "hrb", 3);
    const [erased = "", first = "", next = ""] = f.academies;
    await setStatus(orm, erased, "closing");
    // The heir's close is in flight (its row taken FOR UPDATE and set `closing`, not yet committed):
    // the pick still reads it as active, so the move must wait for it and then re-check it.
    const closing = await hold(orm, async (em) => {
      await em.execute(`SELECT 1 FROM tenants WHERE id = ?::uuid FOR UPDATE`, [tid(first)]);
      await em.execute(`UPDATE tenants SET status = 'closing' WHERE id = ?::uuid`, [tid(first)]);
    });
    const run = settle(keepOrganisationHub(orm, erased));
    await blockedBy(orm, closing.pid);
    await closing.end();
    const done = await run;
    // The closed heir was passed over: nothing landed on it, everything moved to the next one.
    expect(done).toEqual({ ok: true, value: { unlisted: 1, heir: tid(next) } });
    expect(await where(orm, f)).toEqual({
      hub: tid(next),
      listed: [tid(first), tid(next)],
      domainIn: [tid(next)],
      index: tid(next),
    });
  }, 240_000);

  it("2: with no active academy left after the heir's close, nothing moves (the generic erasure has it)", async () => {
    const orm = await getOrm();
    const f = await organisation(orm, "hrc", 2);
    const [erased = "", heir = ""] = f.academies;
    await setStatus(orm, erased, "closing");
    const closing = await hold(orm, async (em) => {
      await em.execute(`SELECT 1 FROM tenants WHERE id = ?::uuid FOR UPDATE`, [tid(heir)]);
      await em.execute(`UPDATE tenants SET status = 'closing' WHERE id = ?::uuid`, [tid(heir)]);
    });
    const run = settle(keepOrganisationHub(orm, erased));
    await blockedBy(orm, closing.pid);
    await closing.end();
    const done = await run;
    expect(done).toEqual({ ok: true, value: { unlisted: 0, heir: null } });
    expect(await where(orm, f)).toEqual({
      hub: tid(erased),
      listed: [tid(erased), tid(heir)],
      domainIn: [tid(erased)],
      index: tid(erased),
    });
  }, 240_000);

  it("3: a move that fails part-way leaves the hub row, the domain and the index all where they were", async () => {
    const orm = await getOrm();
    const f = await organisation(orm, "hrd", 2);
    const [erased = "", heir = ""] = f.academies;
    await setStatus(orm, erased, "closing");
    const blocker = await hold(orm, lockIndexRow(f.domainId));
    const run = settle(keepOrganisationHub(orm, erased));
    await blockedBy(orm, blocker.pid);
    // The blocker now wants the heir's row for a close while the move holds its share lock and waits on
    // the blocker: a deadlock only if the heir check and the domain move share one transaction. Postgres
    // aborts one side; the blocker always rolls back after.
    let blockerState = "ok";
    const rolledBack = await settle(
      blocker.end(async (em) => {
        try {
          await em.execute(`UPDATE tenants SET status = 'closing' WHERE id = ?::uuid`, [tid(heir)]);
        } catch (e) {
          blockerState = sqlState(e);
        }
        throw new Error("roll back the blocker");
      }),
    );
    expect(rolledBack.ok).toBe(false);
    const done = await run;
    const runState = done.ok ? "ok" : sqlState(done.error);
    expect([runState, blockerState].filter((s) => s === "40P01")).toHaveLength(1);
    // All or nothing: never the hub row on one academy and its domain or routing entry on another.
    const moved = {
      hub: tid(heir),
      listed: [tid(heir)],
      domainIn: [tid(heir)],
      index: tid(heir),
    };
    const untouched = {
      hub: tid(erased),
      listed: [tid(erased), tid(heir)],
      domainIn: [tid(erased)],
      index: tid(erased),
    };
    expect(await where(orm, f)).toEqual(done.ok ? moved : untouched);
    // The redelivery finishes it.
    expect((await keepOrganisationHub(orm, erased)).heir).toBe(tid(heir));
    expect(await where(orm, f)).toEqual(moved);
  }, 240_000);

  it("3: two academies erased at once, and a redelivery racing it, end with everything on the one heir", async () => {
    const orm = await getOrm();
    const f = await organisation(orm, "hre", 3);
    const [one = "", two = "", heir = ""] = f.academies;
    const second = await hubDomain(orm, two, "hre2");
    await setStatus(orm, one, "closing");
    await setStatus(orm, two, "closing");
    const [a, b, again] = await Promise.all([
      keepOrganisationHub(orm, one),
      keepOrganisationHub(orm, two),
      keepOrganisationHub(orm, one),
    ]);
    expect([a.heir, b.heir, again.heir]).toEqual([tid(heir), tid(heir), tid(heir)]);
    for (const domainId of [f.domainId, second])
      expect(await where(orm, f, domainId)).toEqual({
        hub: tid(heir),
        listed: [tid(heir)],
        domainIn: [tid(heir)],
        index: tid(heir),
      });
  }, 240_000);

  it("3: another organisation's academy is never the heir and its hub rows are never touched", async () => {
    const orm = await getOrm();
    // Its address sorts before every academy below: a pick that ignored the organisation would take it.
    const stranger = await person("stranger");
    const foreign = (
      await tenancy.createAcademy(academy(testSlug("aaa"), "Foreign Academy"), {
        authData: stranger,
      })
    ).tenantId;
    const foreignDomain = await hubDomain(orm, foreign, "foreign");
    const f = await organisation(orm, "hrf", 2);
    const [erased = "", heir = ""] = f.academies;
    const foreignState = async () => {
      const rows = await withTenant(orm, { tenantID: foreign }, (em) =>
        em.execute<{ tenant_id: string; name: string | null }[]>(
          `SELECT tenant_id::text AS tenant_id, created_by_name AS name FROM custom_domains WHERE id = ?::uuid`,
          [foreignDomain],
        ),
      );
      const index = await withGlobal(orm, (em) =>
        em.execute<{ tenant_id: string }[]>(
          `SELECT tenant_id::text AS tenant_id FROM custom_domain_index WHERE domain_id = ?::uuid`,
          [foreignDomain],
        ),
      );
      return { rows, index };
    };
    const before = await foreignState();
    expect(before.rows).toEqual([{ tenant_id: tid(foreign), name: "A Member Name" }]);
    // The only sibling is closing: no heir, although the foreign academy is active.
    await setStatus(orm, erased, "closing");
    await setStatus(orm, heir, "closing");
    expect(await keepOrganisationHub(orm, erased)).toEqual({ unlisted: 0, heir: null });
    expect(await foreignState()).toEqual(before);
    // With the sibling open again the hub goes to it, and the foreign rows stay as they were.
    await setStatus(orm, heir, "active");
    expect((await keepOrganisationHub(orm, erased)).heir).toBe(tid(heir));
    expect(await foreignState()).toEqual(before);
    // The foreign academy's own erasure has no heir in its organisation and moves nothing of ours.
    expect(await keepOrganisationHub(orm, foreign)).toEqual({ unlisted: 0, heir: null });
    expect((await where(orm, f)).hub).toBe(tid(heir));
  }, 240_000);
});
