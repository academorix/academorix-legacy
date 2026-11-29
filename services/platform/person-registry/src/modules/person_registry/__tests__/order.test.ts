import { createHash } from "node:crypto";

import { fromPublicId, newPublicId, withGlobal } from "@academorix/db";
import { ERROR_CODE_FIELD } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { person_registry } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { getOrm } from "../../../database/orm";
import { setRegistryRelationsForTests } from "../actions/registry";

/*
 * The order of the registry's writes, pinned through what a caller, the tables and the audit topic
 * can see (fake academies, fake athletes and dates of birth only):
 *
 *   registerPerson   session  ->  input check (athlete id, date format)  ->  permission (athletes.edit,
 *                    held on any granted path)  ->  Idempotency-Key checks and replay lookup
 *                    ->  one transaction  ->  audit (only when a row was created, after the commit)
 *   sentLinks        session  ->  permission (person_links.view)  ->  one read
 *   decideLinkRequest / endLinkRequest
 *                    session  ->  input check (the link id)  ->  the row rule, read in front of the
 *                    replay (the child's guardian, or for an end the requesting academy; anyone
 *                    else not_found: C-37, ACA-830)  ->  Idempotency-Key checks and replay lookup
 *                    ->  one transaction (the row again)  ->  audit (always, after the commit)
 *
 * Every endpoint starts with `registryGate()` (the `personRegistryEnabled` switch); the test
 * environment always enables the registry, so it cannot be pinned here: its place is pinned by the
 * generator's emit test and by `gen-service --check`. The registry sets no tenant and its tables
 * carry no RLS, so a fake academy id is enough; the rule is in the code. A date of birth is only
 * ever stored as a salted hash and never reaches an audit line, an answer or a log. Any change to
 * how these endpoints are built, by hand or by the service generator, must keep every case here
 * green without editing it. The hand-written endpoints (lookup, request, received, views) are
 * covered by person-registry.test.ts and isolation.test.ts; the last case here only guards the
 * order of the steps that moved helpers next to them.
 */

interface Stable {
  code: string;
  message: string;
  /** The stable catalogue code carried in `details` ("person_registry_...", "invalid_id", ...). */
  stable: string | undefined;
}

const failure = async (p: Promise<unknown>): Promise<Stable | "ok"> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as {
      code?: string;
      message?: string;
      details?: { fields?: { field: string; message: string }[] };
    };
    return {
      code: err.code ?? String(e),
      message: err.message ?? "",
      stable: err.details?.fields?.find((f) => f.field === ERROR_CODE_FIELD)?.message,
    };
  }
};

// The header is optional on the wire; the typed client wants it, so a missing key is cast.
const noKey = "";

const DOB = "2014-03-02";
const PURPOSE = "Joining our U12 squad next term";

const NO_TENANT: Stable = {
  code: "failed_precondition",
  message: "no active tenant; switch tenant first",
  stable: "no_active_tenant",
};
const KEY_REQUIRED: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key header is required",
  stable: "idempotency_key_required",
};
const KEY_INVALID: Stable = {
  code: "invalid_argument",
  message: "Idempotency-Key must be 8–128 characters [A-Za-z0-9_.:-]",
  stable: "idempotency_key_invalid",
};
const LINK_NOT_FOUND: Stable = {
  code: "not_found",
  message: "link request not found",
  stable: "person_registry_link_request_not_found",
};
const DENIED_ATHLETES_EDIT: Stable = {
  code: "permission_denied",
  message: "missing permission athletes.edit",
  stable: "person_registry_missing_permission_athletes_edit",
};
const DENIED_LINKS_VIEW: Stable = {
  code: "permission_denied",
  message: "missing permission person_links.view",
  stable: "person_registry_missing_permission_person_links_view",
};
const DENIED_LINKS_REQUEST: Stable = {
  code: "permission_denied",
  message: "missing permission person_links.request",
  stable: "person_registry_missing_permission_person_links_request",
};
const BAD_ID = { code: "invalid_argument", stable: "invalid_id" };
const BAD_DATE: Stable = {
  code: "invalid_argument",
  message: "dateOfBirth is YYYY-MM-DD",
  stable: "person_registry_dateofbirth_is_yyyy_mm_dd",
};

// The children of a test caller, answered to the registry instead of the people service.
const children = new Map<string, string[]>();
const publishOriginal = auditRecorded.publish.bind(auditRecorded);

interface World {
  homeId: string;
  requesterId: string;
  home: AuthData;
  guardian: AuthData;
  otherGuardian: AuthData;
  requester: AuthData;
  stranger: AuthData;
}

// One pair of academies per case, so a list or an audit count never carries another case's rows.
function world(): World {
  const homeId = newPublicId("tenant");
  const requesterId = newPublicId("tenant");
  const hr = testSlug("ord");
  const rr = testSlug("orq");
  return {
    homeId,
    requesterId,
    home: authAs({ tenantID: homeId, grants: [grant("owner", hr)], name: "home owner" }),
    guardian: authAs({ tenantID: homeId, grants: [grant("guardian", hr)], name: "guardian" }),
    otherGuardian: authAs({ tenantID: homeId, grants: [grant("guardian", hr)], name: "other" }),
    requester: authAs({
      tenantID: requesterId,
      grants: [grant("owner", rr)],
      name: "requester owner",
    }),
    stranger: authAs({
      tenantID: newPublicId("tenant"),
      grants: [grant("owner", testSlug("ors"))],
      name: "stranger owner",
    }),
  };
}

/** The ID of an athlete the home academy registered (the guardian is that athlete's guardian). */
async function registered(w: World) {
  const athleteId = newPublicId("athlete");
  children.set(w.guardian.userID, [...(children.get(w.guardian.userID) ?? []), athleteId]);
  const r = await person_registry.registerPerson(
    { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
    { authData: w.home },
  );
  return { athleteId, academorixId: r.academorixId };
}

/** A pending link request to one registered athlete, made by the requesting academy. */
async function requested(w: World, p: { academorixId: string }) {
  return person_registry.requestLink(
    {
      idempotencyKey: idem(),
      academorixId: p.academorixId,
      dateOfBirth: DOB,
      fields: ["name", "sportHistory"],
      purpose: PURPOSE,
    },
    { authData: w.requester },
  );
}

const personRows = async (tenantId: string, athleteId?: string) =>
  withGlobal(await getOrm(), (em) =>
    athleteId
      ? em.execute<{ id: string; dob_hash: string }[]>(
          "SELECT id, dob_hash FROM persons WHERE home_tenant_id = ? AND home_athlete_id = ?",
          [fromPublicId("tenant", tenantId), fromPublicId("athlete", athleteId)],
        )
      : em.execute<{ id: string; dob_hash: string }[]>(
          "SELECT id, dob_hash FROM persons WHERE home_tenant_id = ?",
          [fromPublicId("tenant", tenantId)],
        ),
  );

const linkRow = async (id: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ status: string; version: number }[]>(
        "SELECT status, version FROM link_requests WHERE id = ?",
        [fromPublicId("personLink", id)],
      ),
    )
  )[0];

const lookupLog = async (tenantId: string) =>
  (
    await withGlobal(await getOrm(), (em) =>
      em.execute<{ n: number; limited: number }[]>(
        "SELECT count(*)::int AS n, (count(*) FILTER (WHERE limited))::int AS limited FROM lookup_log WHERE tenant_id = ?",
        [fromPublicId("tenant", tenantId)],
      ),
    )
  )[0]!;

describe("order of the registry's registration and link writes", () => {
  const audits = vi.spyOn(auditRecorded, "publish");
  // What the tables showed at the moment an audit line was published (after-the-commit check).
  const atAudit = new Map<string, unknown>();

  beforeAll(() => {
    setRegistryRelationsForTests((a) => ({ childIds: children.get(a.userID) ?? [] }));
    audits.mockClear();
    audits.mockImplementation(async (m) => {
      if (m.action === "global_person.registered")
        atAudit.set(
          `${m.action}:${m.target.athleteId}`,
          (await personRows(m.tenantId, m.target.athleteId ?? undefined)).length,
        );
      if (m.action === "person_link.decided" || m.action === "person_link.ended")
        atAudit.set(`${m.action}:${m.target.id}`, (await linkRow(m.target.id))?.status);
      return publishOriginal(m);
    });
  });
  afterAll(() => {
    setRegistryRelationsForTests(null);
    audits.mockRestore();
  });

  /** The audit lines this academy published, oldest first. */
  const lines = (tenantId: string, action?: string) =>
    audits.mock.calls
      .map(([m]) => m)
      .filter((m) => m.tenantId === tenantId && (!action || m.action === action));

  it("O1 the session comes first: no active academy answers before any input or key check", async () => {
    const nowhere = authAs({ tenantID: null, name: "nowhere" });
    expect(
      await failure(
        person_registry.registerPerson(
          { idempotencyKey: noKey, athleteId: "not-an-id", dateOfBirth: "2014-3-2" },
          { authData: nowhere },
        ),
      ),
    ).toEqual(NO_TENANT);
    expect(await failure(person_registry.sentLinks({ authData: nowhere }))).toEqual(NO_TENANT);
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: "not-an-id", idempotencyKey: noKey, approve: false },
          { authData: nowhere },
        ),
      ),
    ).toEqual(NO_TENANT);
    expect(
      await failure(
        person_registry.endLinkRequest(
          { id: "not-an-id", idempotencyKey: noKey },
          { authData: nowhere },
        ),
      ),
    ).toEqual(NO_TENANT);
  });

  it("O2 registerPerson judges its input before the permission and before the key", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");

    // A guardian holds no athletes.edit; the malformed id and the bad date are still what they hear.
    for (const who of [w.guardian, w.home]) {
      expect(
        await failure(
          person_registry.registerPerson(
            { idempotencyKey: noKey, athleteId: "not-an-id", dateOfBirth: DOB },
            { authData: who },
          ),
        ),
      ).toMatchObject(BAD_ID);
      // An id of another kind is malformed too.
      expect(
        await failure(
          person_registry.registerPerson(
            { idempotencyKey: noKey, athleteId: newPublicId("tenant"), dateOfBirth: DOB },
            { authData: who },
          ),
        ),
      ).toMatchObject(BAD_ID);
      for (const dateOfBirth of ["2014-3-2", "02/03/2014", ""])
        expect(
          await failure(
            person_registry.registerPerson(
              { idempotencyKey: noKey, athleteId, dateOfBirth },
              { authData: who },
            ),
          ),
        ).toEqual(BAD_DATE);
    }

    expect(await personRows(w.homeId)).toHaveLength(0);
    expect(lines(w.homeId)).toHaveLength(0);
  });

  it("O3 registerPerson: the permission comes before the key; nothing is written on a refusal", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const base = { athleteId, dateOfBirth: DOB };

    // No athletes.edit: refused with the service's own stable code, even with no key at all.
    for (const key of [noKey, "short", idem()])
      expect(
        await failure(
          person_registry.registerPerson(
            { ...base, idempotencyKey: key },
            { authData: w.guardian },
          ),
        ),
      ).toEqual(DENIED_ATHLETES_EDIT);
    // A read-only role is refused the same way.
    const viewer = authAs({
      tenantID: w.homeId,
      grants: [grant("viewer", w.home.grantedPaths[0]!)],
      name: "viewer",
    });
    expect(
      await failure(
        person_registry.registerPerson({ ...base, idempotencyKey: idem() }, { authData: viewer }),
      ),
    ).toEqual(DENIED_ATHLETES_EDIT);

    // With the permission: no key, then a key of the wrong shape.
    expect(
      await failure(
        person_registry.registerPerson({ ...base, idempotencyKey: noKey }, { authData: w.home }),
      ),
    ).toEqual(KEY_REQUIRED);
    expect(
      await failure(
        person_registry.registerPerson({ ...base, idempotencyKey: "short" }, { authData: w.home }),
      ),
    ).toEqual(KEY_INVALID);

    expect(await personRows(w.homeId)).toHaveLength(0);
    expect(lines(w.homeId)).toHaveLength(0);
  });

  it("O4 one audit line when an ID is created, after the commit, with no date of birth in it", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const key = idem();
    const first = await person_registry.registerPerson(
      { idempotencyKey: key, athleteId, dateOfBirth: DOB },
      { authData: w.home },
    );
    expect(Object.keys(first).sort()).toEqual(["academorixId", "created"]);
    expect(first.created).toBe(true);
    expect(first.academorixId).toMatch(/^per_[0-9A-Z]{12}$/);

    const made = lines(w.homeId, "global_person.registered");
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({
      action: "global_person.registered",
      tenantId: w.homeId,
      scopePath: w.home.grantedPaths[0],
      idempotencyKey: key,
      target: { type: "global_person", id: `…${first.academorixId.slice(-4)}`, athleteId },
      changes: [],
    });
    // The line holds the last four characters of the ID only, never the ID or the date.
    const text = JSON.stringify(made[0]);
    expect(text).not.toContain(first.academorixId);
    expect(text).not.toContain(DOB);
    expect(lines(w.homeId)).toHaveLength(1);
    // The row was committed and visible when the line went out.
    expect(atAudit.get(`global_person.registered:${athleteId}`)).toBe(1);
  });

  it("O5 a replay returns the first answer and audits nothing; a new key finds the same ID quietly", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const key = idem();
    const first = await person_registry.registerPerson(
      { idempotencyKey: key, athleteId, dateOfBirth: DOB },
      { authData: w.home },
    );
    const again = await person_registry.registerPerson(
      { idempotencyKey: key, athleteId, dateOfBirth: DOB },
      { authData: w.home },
    );
    expect(again).toEqual(first);
    expect(lines(w.homeId)).toHaveLength(1);

    // A new key for the same athlete: the same ID, nothing created, no new line.
    const other = await person_registry.registerPerson(
      { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
      { authData: w.home },
    );
    expect(other).toEqual({ academorixId: first.academorixId, created: false });
    expect(lines(w.homeId)).toHaveLength(1);

    // The operation is the literal "registerPerson", not one per athlete: the same key and the
    // same caller for ANOTHER athlete is served the first answer and registers nothing.
    const second = newPublicId("athlete");
    const sameKey = await person_registry.registerPerson(
      { idempotencyKey: key, athleteId: second, dateOfBirth: DOB },
      { authData: w.home },
    );
    expect(sameKey).toEqual(first);
    expect(await personRows(w.homeId, second)).toHaveLength(0);
    expect(lines(w.homeId)).toHaveLength(1);
  });

  it("O6 only a salted hash of the date of birth is stored", async () => {
    const w = world();
    const athleteId = newPublicId("athlete");
    const { academorixId } = await person_registry.registerPerson(
      { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
      { authData: w.home },
    );
    const rows = await personRows(w.homeId, athleteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe(academorixId);
    expect(rows[0]!.dob_hash).toBe(
      createHash("sha256").update(`academorix-dob:v1:${academorixId}:${DOB}`).digest("hex"),
    );
    expect(JSON.stringify(rows)).not.toContain(DOB);
  });

  it("O7 sentLinks: the permission is person_links.view; an academy sees only its own, newest first", async () => {
    const w = world();
    expect(await failure(person_registry.sentLinks({ authData: w.guardian }))).toEqual(
      DENIED_LINKS_VIEW,
    );

    const a = await registered(w);
    const b = await registered(w);
    const first = await requested(w, a);
    const second = await requested(w, b);

    const sent = await person_registry.sentLinks({ authData: w.requester });
    expect(sent.links.map((l) => l.id)).toEqual([second.id, first.id]);
    // The home academy and a stranger sent nothing; the list holds no full ID and no date.
    expect((await person_registry.sentLinks({ authData: w.home })).links).toHaveLength(0);
    expect((await person_registry.sentLinks({ authData: w.stranger })).links).toHaveLength(0);
    const text = JSON.stringify(sent);
    expect(text).not.toContain(a.academorixId);
    expect(text).not.toContain(DOB);
    // A read audits nothing (the two requests wrote their own lines on the requester's chain).
    expect(lines(w.requesterId).map((m) => m.action)).toEqual([
      "person.looked_up",
      "person_link.requested",
      "person.looked_up",
      "person_link.requested",
    ]);
  });

  it("O8 decideLinkRequest: the id, then the row rule, then the key; a refusal is not remembered", async () => {
    const w = world();
    const unknown = newPublicId("personLink");
    const link = await requested(w, await registered(w));

    // A malformed id wins over the key (none, or a bad one).
    for (const key of [noKey, "short"])
      expect(
        await failure(
          person_registry.decideLinkRequest(
            { id: "not-an-id", idempotencyKey: key, approve: true },
            { authData: w.guardian },
          ),
        ),
      ).toMatchObject(BAD_ID);
    // An id of another kind is malformed too.
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: newPublicId("athlete"), idempotencyKey: noKey, approve: true },
          { authData: w.guardian },
        ),
      ),
    ).toMatchObject(BAD_ID);

    // A well-formed id: the row rule is read in front of the replay (C-37, ACA-830), so an unknown
    // id is not_found whatever the key.
    for (const key of [noKey, "short"])
      expect(
        await failure(
          person_registry.decideLinkRequest(
            { id: unknown, idempotencyKey: key, approve: true },
            { authData: w.guardian },
          ),
        ),
      ).toEqual(LINK_NOT_FOUND);
    // The guardian's own link: the key checks come next, before anything is written.
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: link.id, idempotencyKey: noKey, approve: true },
          { authData: w.guardian },
        ),
      ),
    ).toEqual(KEY_REQUIRED);
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: link.id, idempotencyKey: "short", approve: true },
          { authData: w.guardian },
        ),
      ),
    ).toEqual(KEY_INVALID);
    expect((await linkRow(link.id))?.status).toBe("pending");

    // With a key: not_found, and the same again with the same key (the refusal was not stored).
    const key = idem();
    for (let i = 0; i < 2; i++)
      expect(
        await failure(
          person_registry.decideLinkRequest(
            { id: unknown, idempotencyKey: key, approve: true },
            { authData: w.guardian },
          ),
        ),
      ).toEqual(LINK_NOT_FOUND);
    expect(lines(w.homeId, "person_link.decided")).toHaveLength(0);
  });

  it("O9 decideLinkRequest: only the child's guardian decides; everyone else gets not_found", async () => {
    const w = world();
    const p = await registered(w);
    const link = await requested(w, p);

    // Never permission_denied: the requesting academy's owner, the home academy's owner (staff do
    // not decide for a family), another guardian of the academy and a stranger all get not_found.
    for (const who of [w.requester, w.home, w.otherGuardian, w.stranger])
      expect(
        await failure(
          person_registry.decideLinkRequest(
            { id: link.id, idempotencyKey: idem(), approve: true, fields: ["name"] },
            { authData: who },
          ),
        ),
      ).toEqual(LINK_NOT_FOUND);
    expect((await linkRow(link.id))?.status).toBe("pending");
    expect(lines(w.homeId, "person_link.decided")).toHaveLength(0);

    // A field the family may not share is refused as a failed precondition, before any change.
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: link.id, idempotencyKey: idem(), approve: true, fields: ["photo"] },
          { authData: w.guardian },
        ),
      ),
    ).toMatchObject({ code: "failed_precondition", stable: "person_registry_failed_precondition" });
    expect((await linkRow(link.id))?.status).toBe("pending");
    expect(lines(w.homeId, "person_link.decided")).toHaveLength(0);

    // The guardian approves a subset.
    const done = await person_registry.decideLinkRequest(
      { id: link.id, idempotencyKey: idem(), approve: true, fields: ["name"] },
      { authData: w.guardian },
    );
    expect(done).toMatchObject({ id: link.id, status: "approved", grantedFields: ["name"] });
    expect(done.homeAthleteId).toBe(p.athleteId);
  });

  it("O10 decideLinkRequest: one audit line after the commit; a replay or a second decision adds none", async () => {
    const w = world();
    const p = await registered(w);
    const link = await requested(w, p);
    const key = idem();
    const done = await person_registry.decideLinkRequest(
      { id: link.id, idempotencyKey: key, approve: true, fields: ["name"] },
      { authData: w.guardian },
    );
    expect(done.status).toBe("approved");

    const decided = lines(w.homeId, "person_link.decided");
    expect(decided).toHaveLength(1);
    expect(decided[0]).toMatchObject({
      action: "person_link.decided",
      tenantId: w.homeId,
      scopePath: w.guardian.grantedPaths[0],
      idempotencyKey: key,
      target: {
        type: "person_link",
        id: link.id,
        athleteId: p.athleteId,
        label: done.requesterTenantName,
      },
      changes: [
        { field: "status", before: "pending", after: "approved", class: "internal" },
        { field: "grantedFields", after: ["name"], class: "internal" },
      ],
    });
    expect(atAudit.get(`person_link.decided:${link.id}`)).toBe("approved");

    // The replay answers the first body, does not touch the row, does not audit again.
    const version = (await linkRow(link.id))?.version;
    const replay = await person_registry.decideLinkRequest(
      { id: link.id, idempotencyKey: key, approve: false },
      { authData: w.guardian },
    );
    expect(replay).toEqual(done);
    expect((await linkRow(link.id))?.version).toBe(version);
    expect(lines(w.homeId, "person_link.decided")).toHaveLength(1);

    // A second decision with a new key is a failed precondition and leaves nothing behind.
    expect(
      await failure(
        person_registry.decideLinkRequest(
          { id: link.id, idempotencyKey: idem(), approve: false },
          { authData: w.guardian },
        ),
      ),
    ).toMatchObject({ code: "failed_precondition", stable: "person_registry_failed_precondition" });
    expect((await linkRow(link.id))?.version).toBe(version);
    expect(lines(w.homeId, "person_link.decided")).toHaveLength(1);
    // The requesting academy's chain holds the request lines only.
    expect(lines(w.requesterId, "person_link.decided")).toHaveLength(0);
  });

  it("O11 the key belongs to one link: the same key on two links decides two, ends two", async () => {
    const w = world();
    const a = await registered(w);
    const b = await registered(w);
    const one = await requested(w, a);
    const two = await requested(w, b);
    const key = idem();

    for (const l of [one, two])
      expect(
        (
          await person_registry.decideLinkRequest(
            { id: l.id, idempotencyKey: key, approve: true, fields: ["name"] },
            { authData: w.guardian },
          )
        ).status,
      ).toBe("approved");
    expect(lines(w.homeId, "person_link.decided").map((m) => m.target.id)).toEqual([
      one.id,
      two.id,
    ]);

    const endKey = idem();
    for (const l of [one, two])
      expect(
        (
          await person_registry.endLinkRequest(
            { id: l.id, idempotencyKey: endKey },
            { authData: w.guardian },
          )
        ).status,
      ).toBe("revoked");
    expect(lines(w.homeId, "person_link.ended").map((m) => m.target.id)).toEqual([one.id, two.id]);
  });

  it("O12 endLinkRequest: the id, then the row rule, then the key; the family and the requester end it differently", async () => {
    const w = world();
    const p = await registered(w);
    const link = await requested(w, p);

    // The id first; the guardian may end their own link, so the key checks come next (the request
    // type is inline here).
    for (const key of [noKey, "short"])
      expect(
        await failure(
          person_registry.endLinkRequest(
            { id: "not-an-id", idempotencyKey: key },
            { authData: w.guardian },
          ),
        ),
      ).toMatchObject(BAD_ID);
    expect(
      await failure(
        person_registry.endLinkRequest(
          { id: link.id, idempotencyKey: noKey },
          { authData: w.guardian },
        ),
      ),
    ).toEqual(KEY_REQUIRED);
    expect(
      await failure(
        person_registry.endLinkRequest(
          { id: link.id, idempotencyKey: "short" },
          { authData: w.guardian },
        ),
      ),
    ).toEqual(KEY_INVALID);
    const missing = idem();
    for (let i = 0; i < 2; i++)
      expect(
        await failure(
          person_registry.endLinkRequest(
            { id: newPublicId("personLink"), idempotencyKey: missing },
            { authData: w.guardian },
          ),
        ),
      ).toEqual(LINK_NOT_FOUND);

    // Neither the other guardian nor a stranger may end it; nothing changed, nothing audited.
    for (const who of [w.otherGuardian, w.stranger])
      expect(
        await failure(
          person_registry.endLinkRequest(
            { id: link.id, idempotencyKey: idem() },
            { authData: who },
          ),
        ),
      ).toEqual(LINK_NOT_FOUND);
    expect((await linkRow(link.id))?.status).toBe("pending");
    expect(lines(w.homeId, "person_link.ended")).toHaveLength(0);
    expect(lines(w.requesterId, "person_link.ended")).toHaveLength(0);

    // The requesting academy withdraws: its own chain, no home athlete in the line or the answer.
    const withdrawKey = idem();
    const withdrawn = await person_registry.endLinkRequest(
      { id: link.id, idempotencyKey: withdrawKey },
      { authData: w.requester },
    );
    expect(withdrawn).toMatchObject({ id: link.id, status: "withdrawn", homeAthleteId: null });
    const byRequester = lines(w.requesterId, "person_link.ended");
    expect(byRequester).toHaveLength(1);
    expect(byRequester[0]).toMatchObject({
      tenantId: w.requesterId,
      scopePath: w.requester.grantedPaths[0],
      idempotencyKey: withdrawKey,
      target: { type: "person_link", id: link.id, athleteId: null },
      changes: [{ field: "status", after: "withdrawn", class: "internal" }],
    });
    expect(atAudit.get(`person_link.ended:${link.id}`)).toBe("withdrawn");

    // The family revokes an approved link: the line and the answer name the home athlete.
    const second = await requested(w, await registered(w));
    await person_registry.decideLinkRequest(
      { id: second.id, idempotencyKey: idem(), approve: true, fields: ["name"] },
      { authData: w.guardian },
    );
    const revokeKey = idem();
    const revoked = await person_registry.endLinkRequest(
      { id: second.id, idempotencyKey: revokeKey },
      { authData: w.guardian },
    );
    expect(revoked).toMatchObject({ id: second.id, status: "revoked", grantedFields: [] });
    expect(revoked.homeAthleteId).not.toBeNull();
    const byFamily = lines(w.homeId, "person_link.ended");
    expect(byFamily).toHaveLength(1);
    expect(byFamily[0]).toMatchObject({
      tenantId: w.homeId,
      idempotencyKey: revokeKey,
      target: { type: "person_link", id: second.id, athleteId: revoked.homeAthleteId },
      changes: [{ field: "status", after: "revoked", class: "internal" }],
    });

    // The replay of the revoke runs nothing and adds no line.
    expect(
      await person_registry.endLinkRequest(
        { id: second.id, idempotencyKey: revokeKey },
        { authData: w.guardian },
      ),
    ).toEqual(revoked);
    expect(lines(w.homeId, "person_link.ended")).toHaveLength(1);
  });

  it("O13 the hand-written lookup and request keep their order (a guard for the helpers that moved)", async () => {
    const w = world();
    const p = await registered(w);

    // requestLink: the athlete id, then the permission, then the key. The permission is checked in
    // front of the replay (C-37, ACA-830), so a caller without it is refused with or without a key,
    // and only a caller holding it hears about the key. Nothing is looked up or logged on a refusal.
    expect(
      await failure(
        person_registry.requestLink(
          {
            idempotencyKey: noKey,
            academorixId: p.academorixId,
            dateOfBirth: DOB,
            fields: ["name"],
            purpose: PURPOSE,
            requesterAthleteId: "not-an-id",
          },
          { authData: w.guardian },
        ),
      ),
    ).toMatchObject(BAD_ID);
    const ask = (key: string, authData: AuthData = w.guardian) =>
      person_registry.requestLink(
        {
          idempotencyKey: key,
          academorixId: p.academorixId,
          dateOfBirth: DOB,
          fields: ["name"],
          purpose: PURPOSE,
        },
        { authData },
      );
    expect(await failure(ask(noKey))).toEqual(DENIED_LINKS_REQUEST);
    expect(await failure(ask(idem()))).toEqual(DENIED_LINKS_REQUEST);
    expect(await failure(ask(noKey, w.requester))).toEqual(KEY_REQUIRED);
    expect(await lookupLog(w.homeId)).toEqual({ n: 0, limited: 0 });
    expect(lines(w.homeId, "person.looked_up")).toHaveLength(0);
    expect(await lookupLog(w.requesterId)).toEqual({ n: 0, limited: 0 });
    expect(lines(w.requesterId, "person.looked_up")).toHaveLength(0);

    // lookupPerson past the limit: the log row and the audit line are written, then it is refused.
    const caller = authAs({
      tenantID: w.requesterId,
      grants: [grant("owner", testSlug("orl"))],
      name: "looker",
    });
    for (let i = 0; i < 10; i++)
      await person_registry.lookupPerson(
        { academorixId: "per_ZZZZZZZZZZZZ", dateOfBirth: DOB },
        { authData: caller },
      );
    expect(
      await failure(
        person_registry.lookupPerson(
          { academorixId: p.academorixId, dateOfBirth: DOB },
          { authData: caller },
        ),
      ),
    ).toMatchObject({
      code: "resource_exhausted",
      stable: "person_registry_too_many_lookups_try_again",
    });
    expect(await lookupLog(w.requesterId)).toEqual({ n: 11, limited: 1 });
    const looked = lines(w.requesterId, "person.looked_up");
    expect(looked).toHaveLength(11);
    expect(looked[10]!.target.label).toBe("rate limited");
    expect(looked.slice(0, 10).every((m) => m.target.label === null)).toBe(true);
    // The hint is the last four characters, never the ID.
    expect(JSON.stringify(looked)).not.toContain(p.academorixId);
  });
});
