import { describe, expect, it } from "vitest";

import {
  ALL_REACH,
  apiFailure,
  AUTHORITIES,
  key,
  makeAuth,
  MINUTE,
  officeReach,
} from "../testing/auth-test-kit";
import { collectMembers } from "../core/fixture/access";
import {
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  reachSelectionOf,
  reachSelectionProblem,
  reachWireOf,
  sameReachSelection,
  type ReachSelection,
} from "../index";

/*
 * The authority's members as a paged list, with where each came from and the revision an edit sends
 * back, resending an invitation, the reach options and the reach union (offices, areas, sports), and
 * the administrator capability of the session. Both sample authorities. Written against `OversightApi`.
 */

const CHILD = /"kind":"(value|suppressed)"|ATH-/;

describe("the members calls", () => {
  it("are in the access domain, the resend as a write and the reads as reads", () => {
    for (const call of ["listMembers", "getMember", "getReachOptions", "resendInvitation"] as const)
      expect(OVERSIGHT_METHOD_DOMAINS[call]).toBe("access");
    expect(OVERSIGHT_WRITES).toContain("resendInvitation");
    for (const read of ["listMembers", "getMember", "getReachOptions"])
      expect(OVERSIGHT_WRITES).not.toContain(read);
  });
});

describe.each(AUTHORITIES)("listMembers (%s)", (authorityId) => {
  it("pages by cursor with the server's total, each member once, in the same order as one page", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const all = await t.api.listMembers({ limit: 100 });
    expect(all.total).toBe(all.items.length);
    expect(all.nextCursor).toBeUndefined();
    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await t.api.listMembers({ limit: 4, ...(cursor ? { cursor } : {}) });
      expect(page.total).toBe(all.total);
      expect(page.items.length).toBeLessThanOrEqual(4);
      seen.push(...page.items.map((o) => o.official.id));
      cursor = page.nextCursor;
      pages += 1;
    } while (cursor);
    expect(pages).toBeGreaterThan(1);
    expect(seen).toEqual(all.items.map((o) => o.official.id));
    expect(new Set(seen).size).toBe(seen.length);
    expect(JSON.stringify(all)).not.toMatch(CHILD);
  });

  it("narrows by state, source and a word, on the server, and counts what matched", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const everyone = await collectMembers(t.api);
    const blocked = await t.api.listMembers({ state: "blocked" });
    expect(blocked.total).toBe(everyone.filter((o) => o.blocked).length);
    expect(blocked.items.every((o) => o.blocked)).toBe(true);
    const active = await t.api.listMembers({ state: "active" });
    expect(active.total).toBe(everyone.filter((o) => o.status === "active").length);
    for (const source of ["invite", "sso", "scim"] as const) {
      const page = await t.api.listMembers({ source, limit: 100 });
      expect(page.items.every((o) => o.source === source)).toBe(true);
      expect(page.total).toBe(everyone.filter((o) => o.source === source).length);
    }
    expect(new Set(everyone.map((o) => o.source)).size).toBeGreaterThan(1);
    // A word of a name (any case), a word of an invitation's address.
    const word = Object.values(everyone[0]!.official.name)[0]!.split(" ")[0]!.toUpperCase();
    const byName = await t.api.listMembers({ q: word, limit: 100 });
    expect(byName.items.some((o) => o.official.id === everyone[0]!.official.id)).toBe(true);
    const none = await t.api.listMembers({ q: "zzzzzz-nobody" });
    expect(none).toMatchObject({ total: 0, items: [] });
  });

  it("refuses what it cannot read, and a role without the access section", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    for (const query of [
      { limit: 0 },
      { limit: 101 },
      { state: "gone" as never },
      { source: "ldap" as never },
      { q: "x".repeat(81) },
      { cursor: "not-ours" },
    ]) {
      const failure = await apiFailure(() => t.api.listMembers(query));
      expect(failure.code, JSON.stringify(query)).toBe("invalid_argument");
    }
    await t.signInAs("inspector");
    expect((await apiFailure(() => t.api.listMembers())).code).toBe("permission_denied");
    expect((await apiFailure(() => t.api.getReachOptions())).code).toBe("permission_denied");
  });

  it("gives each member a source and a revision, and getMember answers the same row", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    expect(analyst.source).toBe("invite");
    expect(analyst.revision).toMatch(/^r\d+$/);
    expect(await t.api.getMember({ officialId: analyst.official.id })).toEqual(analyst);
    expect((await apiFailure(() => t.api.getMember({ officialId: "ofc_nobody" }))).code).toBe(
      "not_found",
    );
  });
});

describe.each(AUTHORITIES)("a member's revision (%s)", (authorityId) => {
  it("moves on every change, and a change made from an older read is refused whole", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    const first = await t.api.updateOfficial({
      officialId: analyst.official.id,
      suspended: true,
      revision: analyst.revision,
      idempotencyKey: key(),
    });
    expect(first.status).toBe("suspended");
    expect(first.revision).not.toBe(analyst.revision);
    // Another administrator's tab still holds the first read: refused, and nothing is written.
    const stale = await apiFailure(() =>
      t.api.updateOfficial({
        officialId: analyst.official.id,
        suspended: false,
        revision: analyst.revision,
        idempotencyKey: key(),
      }),
    );
    expect(stale).toMatchObject({ code: "aborted", reason: "stale_revision" });
    expect((await t.api.getMember({ officialId: analyst.official.id })).status).toBe("suspended");
    // The current revision goes through; no revision means whatever is current.
    const lifted = await t.api.updateOfficial({
      officialId: analyst.official.id,
      suspended: false,
      revision: first.revision,
      idempotencyKey: key(),
    });
    expect(lifted.status).toBe("active");
    expect(lifted.revision).not.toBe(first.revision);
    const again = await t.api.updateOfficial({
      officialId: analyst.official.id,
      suspended: true,
      idempotencyKey: key(),
    });
    expect(again.status).toBe("suspended");
  });
});

describe.each(AUTHORITIES)("resendInvitation (%s)", (authorityId) => {
  const invite = async (t: ReturnType<typeof makeAuth>, local: string) => {
    const { invite: options } = await t.api.getAccess();
    return t.api.inviteOfficial({
      email: `${local}@${options.emailDomains[0]}`,
      role: "inspector",
      admin: false,
      reach: ALL_REACH,
      extraRoles: [],
      idempotencyKey: key(),
    });
  };

  it("sends the message again after ten minutes, never sooner, and says when", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const row = await invite(t, "resend.person");
    expect(row.can).toMatchObject({ resend: false });
    expect(row.resendAt).toBeDefined();
    const soon = await apiFailure(() =>
      t.api.resendInvitation({ officialId: row.official.id, idempotencyKey: key() }),
    );
    expect(soon).toMatchObject({ code: "resource_exhausted", reason: "resend_too_soon" });
    expect(soon.retryAfterSeconds).toBeGreaterThan(0);
    expect(soon.retryAfterSeconds).toBeLessThanOrEqual(600);
    t.advance(10 * MINUTE + 1000);
    const waiting = await t.api.getMember({ officialId: row.official.id });
    expect(waiting.can.resend).toBe(true);
    expect(waiting.resendAt).toBeUndefined();
    const sent = await t.api.resendInvitation({
      officialId: row.official.id,
      idempotencyKey: key(),
    });
    expect(sent.deliveries!.length).toBe(waiting.deliveries!.length + 1);
    expect(sent.can.resend).toBe(false);
    // Twice in a row is again too soon.
    const twice = await apiFailure(() =>
      t.api.resendInvitation({ officialId: row.official.id, idempotencyKey: key() }),
    );
    expect(twice.reason).toBe("resend_too_soon");
  });

  it("replays one press, refuses a member who has signed in, and answers the roles that may not", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const row = await invite(t, "replay.person");
    t.advance(11 * MINUTE);
    const pressKey = key();
    const a = await t.api.resendInvitation({
      officialId: row.official.id,
      idempotencyKey: pressKey,
    });
    const b = await t.api.resendInvitation({
      officialId: row.official.id,
      idempotencyKey: pressKey,
    });
    expect(b).toEqual(a);
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    expect(
      await apiFailure(() =>
        t.api.resendInvitation({ officialId: analyst.official.id, idempotencyKey: key() }),
      ),
    ).toMatchObject({ code: "failed_precondition", reason: "not_an_invitation" });
    expect(
      (
        await apiFailure(() =>
          t.api.resendInvitation({ officialId: "inv_nobody", idempotencyKey: key() }),
        )
      ).code,
    ).toBe("not_found");
    await t.signInAs("chairman");
    expect(
      (
        await apiFailure(() =>
          t.api.resendInvitation({ officialId: row.official.id, idempotencyKey: key() }),
        )
      ).code,
    ).toBe("permission_denied");
  });

  it("leaves a line in the audit log", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const row = await invite(t, "audit.person");
    t.advance(11 * MINUTE);
    await t.api.resendInvitation({ officialId: row.official.id, idempotencyKey: key() });
    await t.signInAs("chairman");
    const lines = await t.api.listAuditEntries({ limit: 20 });
    expect(lines.items.some((l) => l.what.key === "resent_invitation")).toBe(true);
  });
});

describe.each(AUTHORITIES)("reach options and the reach union (%s)", (authorityId) => {
  it("offers the offices, areas and sports the caller may give", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("head_of_licensing");
    const options = await t.api.getReachOptions();
    expect(me.id).toBeTruthy();
    expect(options.kinds).toEqual(["all", "offices", "areas", "sports"]);
    expect(options.offices.length).toBe((await t.api.getAccess()).offices);
    expect(options.offices.every((o) => o.areas > 0 && o.academies >= 0)).toBe(true);
    const areaIds = new Set(options.areas.map((a) => a.areaId));
    expect(areaIds.size).toBe(options.areas.length);
    expect(options.areas.every((a) => a.parentId === null || areaIds.has(a.parentId))).toBe(true);
    expect(options.sports).not.toContain("generic");
    expect(options.max.offices).toBeGreaterThan(1);
    expect(JSON.stringify(options)).not.toMatch(CHILD);
  });

  it("makes an invitation and a change with several offices, areas or sports, and shows them", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const options = await t.api.getReachOptions();
    const { invite } = await t.api.getAccess();
    const offices = options.offices.map((o) => o.officeId);
    const area = options.areas.find((a) => a.parentId !== null) ?? options.areas[0]!;
    const sport = options.sports[0]!;
    const make = (local: string, reach: ReachSelection) =>
      t.api.inviteOfficial({
        email: `${local}@${invite.emailDomains[0]}`,
        role: "analyst",
        admin: false,
        reach: reachWireOf(reach),
        extraRoles: [],
        idempotencyKey: key(),
      });
    const two = await make("two.offices", { kind: "offices", officeIds: offices.slice(0, 2) });
    expect(two.reach).toEqual({ kind: "offices", officeIds: offices.slice(0, 2) });
    const one = await make("one.office", {
      kind: "offices",
      officeIds: [offices[0]!],
      sports: [sport],
    });
    expect(one.reach).toEqual({ kind: "office", officeId: offices[0], sports: [sport] });
    const areas = await make("an.area", { kind: "areas", areaIds: [area.areaId] });
    expect(areas.reach).toEqual({ kind: "areas", areaIds: [area.areaId] });
    const sports = await make("some.sports", { kind: "sports", sports: [sport] });
    expect(sports.reach).toEqual({ kind: "sports", sports: [sport] });
    // A change takes the same: the analyst moves to an area.
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst" && !o.email)!;
    const moved = await t.api.updateOfficial({
      officialId: analyst.official.id,
      reach: reachWireOf({ kind: "areas", areaIds: [area.areaId] }),
      revision: analyst.revision,
      idempotencyKey: key(),
    });
    expect(moved.reach).toEqual({ kind: "areas", areaIds: [area.areaId] });
  });

  it("refuses a reach the caller may not give or the form cannot say, naming the field", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const { invite } = await t.api.getAccess();
    const options = await t.api.getReachOptions();
    const bad: [string, unknown][] = [
      ["an unknown office", officeReach("off_nowhere")],
      [
        "an unknown area",
        { allReach: false, officeIds: [], areaIds: ["area_nowhere"], sports: null },
      ],
      ["nothing", { allReach: false, officeIds: [], areaIds: [], sports: null }],
      [
        "offices with areas",
        {
          allReach: false,
          officeIds: [options.offices[0]!.officeId],
          areaIds: [options.areas[0]!.areaId],
          sports: null,
        },
      ],
      ["a made-up sport", { ...ALL_REACH, sports: ["quidditch"] }],
      [
        "a whole authority with offices",
        { ...ALL_REACH, officeIds: [options.offices[0]!.officeId] },
      ],
      ["no object", null],
    ];
    for (const [what, reach] of bad) {
      const failure = await apiFailure(() =>
        t.api.inviteOfficial({
          email: `refused.person@${invite.emailDomains[0]}`,
          role: "analyst",
          admin: false,
          reach: reach as never,
          extraRoles: [],
          idempotencyKey: key(),
        }),
      );
      expect(failure.code, what).toBe("invalid_argument");
      expect(
        failure.details.map((d) => d.field),
        what,
      ).toContain("reach");
    }
  });
});

describe.each(AUTHORITIES)("session.can.administrator (%s)", (authorityId) => {
  it("is the identity service's answer for the caller, and follows a change of administration", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    expect((await t.api.getSession()).can.administrator).toBe(true);
    expect((await t.api.getAuthorityPrincipal()).authority.admin).toBe(true);
    const analyst = (await collectMembers(t.api)).find((o) => o.role === "analyst")!;
    expect(analyst.admin).toBe(false);
    await t.api.updateOfficial({
      officialId: analyst.official.id,
      admin: true,
      idempotencyKey: key(),
    });
    await t.signInAs("analyst");
    const session = await t.api.getSession();
    expect(session.can.administrator).toBe(true);
    expect((await t.api.getAuthorityPrincipal()).authority.admin).toBe(session.can.administrator);
    await t.signInAs("inspector");
    expect((await t.api.getSession()).can.administrator).toBe(false);
  });
});

describe("the reach union", () => {
  const cases: [ReachSelection, ReturnType<typeof reachWireOf>][] = [
    [{ kind: "all" }, { allReach: true, officeIds: [], areaIds: [], sports: null }],
    [
      { kind: "sports", sports: ["swimming"] },
      { allReach: true, officeIds: [], areaIds: [], sports: ["swimming"] },
    ],
    [
      { kind: "offices", officeIds: ["o1", "o2"] },
      { allReach: false, officeIds: ["o1", "o2"], areaIds: [], sports: null },
    ],
    [
      { kind: "areas", areaIds: ["a1"], sports: ["karate"] },
      { allReach: false, officeIds: [], areaIds: ["a1"], sports: ["karate"] },
    ],
  ];

  it("turns into the wire's grant and back", () => {
    for (const [selection, wire] of cases) {
      expect(reachWireOf(selection)).toEqual(wire);
      expect(reachSelectionOf(wire)).toEqual(selection);
    }
  });

  it("has no selection for a grant of offices and areas together or of nothing", () => {
    expect(
      reachSelectionOf({ allReach: false, officeIds: ["o1"], areaIds: ["a1"], sports: null }),
    ).toBeNull();
    expect(
      reachSelectionOf({ allReach: false, officeIds: [], areaIds: [], sports: null }),
    ).toBeNull();
    expect(
      reachSelectionOf({ allReach: true, officeIds: ["o1"], areaIds: [], sports: null }),
    ).toBeNull();
  });

  it("compares by set, names what is missing, and repeats do not count", () => {
    expect(
      sameReachSelection(
        { kind: "offices", officeIds: ["o1", "o2"] },
        { kind: "offices", officeIds: ["o2", "o1", "o1"] },
      ),
    ).toBe(true);
    expect(
      sameReachSelection(
        { kind: "offices", officeIds: ["o1"] },
        { kind: "areas", areaIds: ["o1"] },
      ),
    ).toBe(false);
    expect(sameReachSelection(null, null)).toBe(true);
    expect(sameReachSelection({ kind: "all" }, null)).toBe(false);
    expect(reachSelectionProblem(null)).toBe("missing");
    expect(reachSelectionProblem({ kind: "offices", officeIds: [] })).toBe("offices");
    expect(reachSelectionProblem({ kind: "areas", areaIds: [] })).toBe("areas");
    expect(reachSelectionProblem({ kind: "sports", sports: [] })).toBe("sports");
    expect(reachSelectionProblem({ kind: "all" })).toBeNull();
  });
});
