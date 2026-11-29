import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { people, person_registry } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import {
  buildTestWorld,
  draft,
  type TestWorld,
} from "../../../../../../academy/people/src/__tests__/testing";
import { setRegistryRelationsForTests } from "../actions/registry";

/*
 * Cross-academy isolation for the Academorix ID registry. Its tables are global by design (no
 * tenant RLS — person-registry.test.ts pins that); the boundary is enforced in code, so this
 * proves it end to end:
 *
 *   - nothing about the home athlete reaches the requesting academy before the family approves
 *     (not the name on its sent link, not the shared record);
 *   - after approval, only the GRANTED fields are shared (never the DOB / history not ticked);
 *   - a third academy sees none of it (overview, shared record, decide / end → not_found);
 *   - the family's my-ids lists only the caller's own children.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

const DOB = "2017-03-02";
let home: TestWorld;
let guardian: AuthData;
let strangerGuardian: AuthData;
let requester: AuthData;
let third: AuthData;
let athleteId: string;
let lastName: string;
let personId: string;
let linkId: string;

beforeAll(async () => {
  home = await buildTestWorld("prisohome");
  const body = draft(home.teams.u10.id);
  lastName = body.athlete.lastName;
  const created = await people.createAthlete(body as never, { authData: home.owner });
  athleteId = created.athlete.id;
  guardian = home.guardianAuth(newPublicId("user"), "Mona Nasser");
  strangerGuardian = home.guardianAuth(newPublicId("user"), "Someone Else");
  requester = authAs({
    tenantID: newPublicId("tenant"),
    grants: [grant("owner", testSlug("prisoreq"))],
    name: "Requesting Owner",
  });
  third = authAs({
    tenantID: newPublicId("tenant"),
    grants: [grant("owner", testSlug("prisothr"))],
    name: "Third Owner",
  });
  setRegistryRelationsForTests((a) =>
    a.userID === guardian.userID ? { childIds: [athleteId] } : { childIds: [] },
  );
  const reg = await person_registry.registerPerson(
    { idempotencyKey: idem(), athleteId, dateOfBirth: DOB },
    { authData: home.owner },
  );
  personId = reg.academorixId;
  const link = await person_registry.requestLink(
    {
      idempotencyKey: idem(),
      academorixId: personId,
      dateOfBirth: DOB,
      fields: ["name", "sportHistory"],
      purpose: "Joining our squad",
    },
    { authData: requester },
  );
  linkId = link.id;
});
afterAll(() => setRegistryRelationsForTests(null));

describe("person-registry cross-academy isolation", () => {
  it("before approval: the requester sees no name and no shared record", async () => {
    const o = await person_registry.linksOverview({ authData: requester });
    const sent = o.sent.find((l) => l.id === linkId)!;
    expect(sent.status).toBe("pending");
    expect(sent.personName).toBeNull();
    expect(sent.canReadShared).toBe(false);
    expect(JSON.stringify(o)).not.toContain(lastName);
    expect(await code(person_registry.sharedRecord({ id: linkId }, { authData: requester }))).toBe(
      "not_found",
    );
  });

  it("the home academy sees the request as received, with its own athlete's name", async () => {
    const o = await person_registry.linksOverview({ authData: home.owner });
    const r = o.received.find((l) => l.id === linkId)!;
    expect(r.direction).toBe("received");
    expect(r.athleteId).toBe(athleteId);
    expect(r.personName).toContain(lastName);
  });

  it("only the child's guardian sees it in my-ids; another family sees nothing", async () => {
    const mine = await person_registry.myAcademorixIds({ authData: guardian });
    expect(mine.people.map((p) => p.personId)).toEqual([personId]);
    expect(mine.requests.map((r) => r.id)).toEqual([linkId]);
    expect(mine.requests[0]!.canDecide).toBe(true);
    const other = await person_registry.myAcademorixIds({ authData: strangerGuardian });
    expect(other).toEqual({ people: [], requests: [] });
  });

  it("after approval: only the granted fields are shared, and a third academy sees nothing", async () => {
    await person_registry.decideLinkRequest(
      { idempotencyKey: idem(), id: linkId, approve: true, fields: ["name"] },
      { authData: guardian },
    );
    const shared = await person_registry.sharedRecord({ id: linkId }, { authData: requester });
    expect(shared.fields).toEqual(["name"]);
    expect(shared.name?.lastName).toBe(lastName);
    expect(shared.dateOfBirth).toBeUndefined();
    expect(shared.sportHistory).toBeUndefined();
    expect(JSON.stringify(shared)).not.toContain(DOB);
    const o = await person_registry.linksOverview({ authData: requester });
    expect(o.sent.find((l) => l.id === linkId)!.personName).toContain(lastName);

    expect(await code(person_registry.sharedRecord({ id: linkId }, { authData: third }))).toBe(
      "not_found",
    );
    const t = await person_registry.linksOverview({ authData: third });
    expect([...t.sent, ...t.received].some((l) => l.id === linkId)).toBe(false);
    expect(
      await code(
        person_registry.endLinkRequest({ idempotencyKey: idem(), id: linkId }, { authData: third }),
      ),
    ).toBe("not_found");
    expect(
      await code(
        person_registry.decideLinkRequest(
          { idempotencyKey: idem(), id: linkId, approve: false },
          { authData: third },
        ),
      ),
    ).toBe("not_found");
  });

  it("revoking stops every future read", async () => {
    await person_registry.endLinkRequest(
      { idempotencyKey: idem(), id: linkId },
      { authData: guardian },
    );
    expect(await code(person_registry.sharedRecord({ id: linkId }, { authData: requester }))).toBe(
      "not_found",
    );
    const o = await person_registry.linksOverview({ authData: requester });
    const sent = o.sent.find((l) => l.id === linkId)!;
    expect(sent.status).toBe("revoked");
    expect(sent.personName).toBeNull();
  });
});
