import { newPublicId, withGlobal } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { person_registry } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { rlsState } from "@academorix/backend-kit/schema-checks";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { getOrm } from "./orm";
import { expireLinks, setRegistryRelationsForTests } from "./registry";

/*
 * The Academorix ID registry against the real service (enabled in tests; blocked elsewhere
 * until `personRegistryEnabled` is true). Relationships are answered by a test override.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const DOB = "2014-03-02";
let homeOwner: AuthData;
let guardian: AuthData;
let otherGuardian: AuthData;
let requester: AuthData;
let athleteId: string;
let pid: string;

beforeAll(async () => {
  const home = newPublicId("tenant");
  const req = newPublicId("tenant");
  const hr = testSlug("prh");
  const rr = testSlug("prr");
  athleteId = newPublicId("athlete");
  homeOwner = authAs({ tenantID: home, grants: [grant("owner", hr)], name: "Home Owner" });
  guardian = authAs({ tenantID: home, grants: [grant("guardian", hr)], name: "Guardian" });
  otherGuardian = authAs({
    tenantID: home,
    grants: [grant("guardian", hr)],
    name: "Other Guardian",
  });
  requester = authAs({ tenantID: req, grants: [grant("owner", rr)], name: "Requester" });
  setRegistryRelationsForTests((a) =>
    a.userID === guardian.userID ? { childIds: [athleteId] } : { childIds: [] },
  );
});
afterAll(() => setRegistryRelationsForTests(null));

describe("registry", () => {
  it("the home academy issues an ID once per athlete; only a DOB hash is stored", async () => {
    const r = await person_registry.registerPerson(
      { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
      { authData: homeOwner },
    );
    expect(r.academorixId).toMatch(/^per_[0-9A-Z]{12}$/);
    expect(r.created).toBe(true);
    pid = r.academorixId;
    const again = await person_registry.registerPerson(
      { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
      { authData: homeOwner },
    );
    expect(again).toEqual({ academorixId: pid, created: false });
    expect(
      await code(
        person_registry.registerPerson(
          { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
          { authData: guardian },
        ),
      ),
    ).toBe("permission_denied");
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute("SELECT * FROM persons WHERE id = ?", [pid]),
    );
    expect(Object.keys(rows[0]!).sort()).toEqual([
      "created_at",
      "dob_hash",
      "home_athlete_id",
      "home_tenant_id",
      "id",
    ]);
    expect(JSON.stringify(rows)).not.toContain(DOB);
  });

  it("lookup answers exactly { found } and needs the ID AND the DOB", async () => {
    const hit = await person_registry.lookupPerson(
      { academorixId: pid, dateOfBirth: DOB },
      { authData: requester },
    );
    expect(hit).toEqual({ found: true });
    const formatted = `${pid.slice(4, 8)}-${pid.slice(8, 12)}-${pid.slice(12)}`.toLowerCase();
    expect(
      (
        await person_registry.lookupPerson(
          { academorixId: formatted, dateOfBirth: DOB },
          { authData: requester },
        )
      ).found,
    ).toBe(true);
    expect(
      (
        await person_registry.lookupPerson(
          { academorixId: pid, dateOfBirth: "2014-03-03" },
          { authData: requester },
        )
      ).found,
    ).toBe(false);
    expect(
      (
        await person_registry.lookupPerson(
          { academorixId: "per_ZZZZZZZZZZZZ", dateOfBirth: DOB },
          { authData: requester },
        )
      ).found,
    ).toBe(false);
    expect(
      await code(
        person_registry.lookupPerson(
          { academorixId: pid, dateOfBirth: DOB },
          { authData: guardian },
        ),
      ),
    ).toBe("permission_denied");
  });

  it("the lookup log keeps the last 4 characters only", async () => {
    const orm = await getOrm();
    const rows = await withGlobal(orm, (em) =>
      em.execute<{ queried_hint: string }[]>("SELECT queried_hint FROM lookup_log"),
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(pid.slice(4));
    expect(rows.some((r) => r.queried_hint === `…${pid.slice(-4)}`)).toBe(true);
  });

  it("rate limits lookups per caller (10 / hour), and logs the refusals", async () => {
    const caller = { ...requester, userID: newPublicId("user") };
    for (let i = 0; i < 10; i++)
      await person_registry.lookupPerson(
        { academorixId: "per_ZZZZZZZZZZZZ", dateOfBirth: DOB },
        { authData: caller },
      );
    expect(
      await code(
        person_registry.lookupPerson({ academorixId: pid, dateOfBirth: DOB }, { authData: caller }),
      ),
    ).toBe("resource_exhausted");
    const orm = await getOrm();
    const limited = await withGlobal(orm, (em) =>
      em.execute<{ n: number }[]>("SELECT count(*)::int AS n FROM lookup_log WHERE limited"),
    );
    expect(limited[0]!.n).toBeGreaterThanOrEqual(1);
  });
});

describe("link requests + consent", () => {
  let linkId: string;

  it("refuses medical / safeguarding, a DOB miss and the home academy itself", async () => {
    const base = {
      academorixId: pid,
      dateOfBirth: DOB,
      purpose: "Joining our U12 squad next term",
    };
    expect(
      await code(
        person_registry.requestLink(
          { idempotencyKey: idem(), ...base, fields: ["name", "medical"] },
          { authData: requester },
        ),
      ),
    ).toBe("failed_precondition");
    expect(
      await code(
        person_registry.requestLink(
          { idempotencyKey: idem(), ...base, dateOfBirth: "2010-01-01", fields: ["name"] },
          { authData: requester },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        person_registry.requestLink(
          { idempotencyKey: idem(), ...base, fields: ["name"] },
          { authData: homeOwner },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("a request is pending; a second open one is refused", async () => {
    const l = await person_registry.requestLink(
      {
        idempotencyKey: idem(),
        academorixId: pid,
        dateOfBirth: DOB,
        fields: ["name", "sportHistory"],
        purpose: "Joining our U12 squad next term",
      },
      { authData: requester },
    );
    expect(l.status).toBe("pending");
    expect(l.personHint).toBe(`…${pid.slice(-4)}`);
    expect(JSON.stringify(l)).not.toContain(pid);
    linkId = l.id;
    expect(
      await code(
        person_registry.requestLink(
          {
            idempotencyKey: idem(),
            academorixId: pid,
            dateOfBirth: DOB,
            fields: ["name"],
            purpose: "Joining our U12 squad next term",
          },
          { authData: requester },
        ),
      ),
    ).toBe("failed_precondition");
    const sent = await person_registry.sentLinks({ authData: requester });
    expect(sent.links.map((x) => x.id)).toContain(linkId);
  });

  it("only the child's guardian at the home academy sees and decides it", async () => {
    expect(
      (await person_registry.receivedLinks({ authData: guardian })).links.map((l) => l.id),
    ).toContain(linkId);
    expect((await person_registry.receivedLinks({ authData: otherGuardian })).links).toHaveLength(
      0,
    );
    expect((await person_registry.receivedLinks({ authData: requester })).links).toHaveLength(0);
    expect(
      await code(
        person_registry.decideLinkRequest(
          { idempotencyKey: idem(), id: linkId, approve: true, fields: ["name"] },
          { authData: requester },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        person_registry.decideLinkRequest(
          { idempotencyKey: idem(), id: linkId, approve: true, fields: ["name"] },
          { authData: otherGuardian },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        person_registry.decideLinkRequest(
          { idempotencyKey: idem(), id: linkId, approve: true, fields: ["photo"] },
          { authData: guardian },
        ),
      ),
    ).toBe("failed_precondition");
  });

  it("the guardian approves a subset, then revokes", async () => {
    const d = await person_registry.decideLinkRequest(
      { idempotencyKey: idem(), id: linkId, approve: true, fields: ["name"] },
      { authData: guardian },
    );
    expect(d.status).toBe("approved");
    expect(d.grantedFields).toEqual(["name"]);
    const e = await person_registry.endLinkRequest(
      { idempotencyKey: idem(), id: linkId },
      { authData: guardian },
    );
    expect(e.status).toBe("revoked");
    expect(e.grantedFields).toEqual([]);
  });

  it("unanswered requests expire after 14 days (cron)", async () => {
    const l = await person_registry.requestLink(
      {
        idempotencyKey: idem(),
        academorixId: pid,
        dateOfBirth: DOB,
        fields: ["certificates"],
        purpose: "Checking coaching certificates",
      },
      { authData: requester },
    );
    const r = await expireLinks(new Date(Date.now() + 15 * 86_400_000));
    expect(r.expired).toBeGreaterThanOrEqual(1);
    const sent = await person_registry.sentLinks({ authData: requester });
    expect(sent.links.find((x) => x.id === l.id)?.status).toBe("expired");
  });

  // Ported from the retired fixture adapter's person-links tests.
  it("the requester can withdraw a pending request; a coach can't look people up", async () => {
    const l = await person_registry.requestLink(
      {
        idempotencyKey: idem(),
        academorixId: pid,
        dateOfBirth: DOB,
        fields: ["name"],
        purpose: "Joining our U12 squad next term",
      },
      { authData: requester },
    );
    expect(l.status).toBe("pending");
    const overview = await person_registry.linksOverview({ authData: requester });
    expect(overview.sent.find((x) => x.id === l.id)?.canWithdraw).toBe(true);
    const w = await person_registry.endLinkRequest(
      { idempotencyKey: idem(), id: l.id },
      { authData: requester },
    );
    expect(w.status).toBe("withdrawn");
    const coach = authAs({
      tenantID: requester.tenantID,
      grants: [grant("coach", requester.grantedPaths[0]!)],
    });
    expect(
      await code(
        person_registry.lookupPerson({ academorixId: pid, dateOfBirth: DOB }, { authData: coach }),
      ),
    ).toBe("permission_denied");
  });
});

describe("person-registry migrations", () => {
  it("platform-level: no table carries tenant RLS; exactly the known tables", async () => {
    const s = await rlsState(await getOrm());
    expect([...s.keys()].sort()).toEqual(["link_requests", "lookup_log", "persons"]);
    for (const t of s.values()) expect(t).toMatchObject({ enabled: false, has_policy: false });
  });
});
