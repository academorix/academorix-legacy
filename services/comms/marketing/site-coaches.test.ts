import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, identity, settings, tenancy } from "~encore/clients";

import type { AuthData } from "../../lib/auth-data";
import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { onCoachGrantChanged, onShowMeChanged } from "./site-coach-cache";
import { SHOW_ME_KEY, coachesLive, labelOr, type CoachChoice } from "./site-coaches";

/*
 * Coaches on the academy website (content contract §4): a chosen coach appears only while their
 * own "Show me on the academy website" answer is yes (default no; a withdrawal hides them), only
 * while they are an active staff member with a staff role here (a leaver disappears), only for
 * the refs the section chose, in its order, and never a family member. The public item carries
 * the editor's words, sport keys and no photo yet; never an internal id.
 */

const SALT = "test-salt";
const INTERNAL_ID = /\b(?:ten|usr|stf|tea|scp|per|ath)_[A-Za-z0-9]{6,}/;
const as = (a: AuthData) => ({ authData: a });

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [{ sportKey: "football", enabled: true }],
    flags: {},
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  const branch = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "branch", parentId: t.rootScopeId, name: "North" },
    as(owner),
  );
  return { ...t, owner, branch };
}
type Academy = Awaited<ReturnType<typeof academy>>;

interface Person {
  userId: string;
  grantId: string;
  staffId: string;
  auth: AuthData;
}

/** A real member with a real role grant (iam answers about them) and a staff record. */
async function person(t: Academy, role: string, name: string): Promise<Person> {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  const g = await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role, scopeId: t.rootScopeId },
    as(t.owner),
  );
  const { staffId } = await tenancy.saveStaff(
    { userId, name, title: "coach", email: null },
    as(t.owner),
  );
  return {
    userId,
    grantId: g.id,
    staffId,
    auth: authAs({ tenantID: t.tenantId, userID: userId, grants: [grant(role, t.rootPath)], name }),
  };
}

async function coaches(t: Academy, staffIds: string[], sportKey = "football") {
  const node = await tenancy.saveScopeNode(
    { idempotencyKey: idem(), type: "team", parentId: t.branch.id, name: `Team ${sportKey}` },
    as(t.owner),
  );
  await tenancy.saveTeam(
    {
      teamId: toPublicId("team", fromPublicId("scope", node.id)),
      name: `Team ${sportKey}`,
      sportKey,
      ageGroup: "U10",
      level: "development",
      capacity: 12,
      status: "active",
      seasonId: null,
      ageRule: null,
      registrationWindow: null,
      plan: null,
      coaches: staffIds.map((staffId) => ({ staffId, role: "head_coach" as const })),
    },
    as(t.owner),
  );
}

const answer = (p: Person, value: boolean) =>
  settings.putValue({ idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value }, as(p.auth));

const choice = (p: Person, label: Record<string, string> = { en: "Coach" }): CoachChoice => ({
  ref: p.staffId,
  label,
  description: { en: "Head football coach" },
});

const live = (t: Academy, choices: CoachChoice[]) => coachesLive(t.tenantId, choices, SALT);

let A: Academy;
let B: Academy;

beforeAll(async () => {
  A = await academy("sca");
  B = await academy("scb");
});

describe("coachesLive", () => {
  it("yes: shown with the editor's words, sport keys and no photo; never an internal id", async () => {
    const sara = await person(A, "coach", "Sara Haddad");
    await coaches(A, [sara.staffId], "football");
    await coaches(A, [sara.staffId], "swimming");
    await answer(sara, true);
    const items = await live(A, [choice(sara, { en: "Sara", ar: "سارة" })]);
    expect(items).toHaveLength(1);
    expect(items[0]).toEqual({
      key: expect.stringMatching(/^[A-Za-z0-9_-]{12}$/),
      label: { en: "Sara", ar: "سارة" },
      description: { en: "Head football coach" },
      sports: ["football", "swimming"],
      photo: null,
    });
    expect(JSON.stringify(items)).not.toMatch(INTERNAL_ID);
    // The key is stable for one salt and differs for another.
    expect((await live(A, [choice(sara)]))[0]!.key).toBe(items[0]!.key);
    expect((await coachesLive(A.tenantId, [choice(sara)], "other"))[0]!.key).not.toBe(
      items[0]!.key,
    );
  });

  it("no: never asked (default) or an explicit no hides the coach", async () => {
    const quiet = await person(A, "coach", "Quiet Default");
    const no = await person(A, "coach", "Nour No");
    await answer(no, false);
    expect(await live(A, [choice(quiet), choice(no)])).toEqual([]);
  });

  it("withdrawn: yes, then no, hides the coach on the next read", async () => {
    const omar = await person(A, "coach", "Omar Khalil");
    await answer(omar, true);
    expect(await live(A, [choice(omar)])).toHaveLength(1);
    await answer(omar, false);
    expect(await live(A, [choice(omar)])).toEqual([]);
  });

  it("a member who left disappears: staff record left, or the staff role revoked", async () => {
    const lina = await person(A, "coach", "Lina Left");
    const rami = await person(A, "coach", "Rami Revoked");
    await answer(lina, true);
    await answer(rami, true);
    expect(await live(A, [choice(lina), choice(rami)])).toHaveLength(2);
    await tenancy.saveStaff(
      {
        staffId: lina.staffId,
        userId: lina.userId,
        name: "Lina Left",
        title: "coach",
        status: "left",
      },
      as(A.owner),
    );
    await iam.revokeGrant({ id: rami.grantId }, as(A.owner));
    expect(await live(A, [choice(lina), choice(rami)])).toEqual([]);
  });

  it("families never appear: a staff record whose person holds only a guardian role", async () => {
    const parent = await person(A, "guardian", "Hana Parent");
    await answer(parent, true);
    expect(await live(A, [choice(parent)])).toEqual([]);
  });

  it("only the chosen refs, in the section's order; no other academy's coach, no other kind", async () => {
    const one = await person(A, "coach", "Ali One");
    const two = await person(A, "coach", "Badr Two");
    const notChosen = await person(A, "coach", "Cyrus Three");
    const elsewhere = await person(B, "coach", "Dina Elsewhere");
    for (const p of [one, two, notChosen, elsewhere]) await answer(p, true);
    const items = await live(A, [
      choice(two, { en: "Badr" }),
      { ref: newPublicId("athlete"), label: { en: "A child" } },
      { ref: elsewhere.staffId, label: { en: "Dina" } },
      choice(one, { en: "Ali" }),
      choice(two, { en: "Badr again" }),
    ]);
    expect(items.map((i) => i.label.en)).toEqual(["Badr", "Ali"]);
    expect(await live(A, [])).toEqual([]);
  });

  it("an empty label falls back to the first name", async () => {
    const zaid = await person(A, "coach", "Zaid Al Amin");
    await answer(zaid, true);
    expect((await live(A, [choice(zaid, { en: "", ar: "زيد" })]))[0]!.label).toEqual({
      en: "Zaid",
      ar: "زيد",
    });
  });
});

describe("pure parts and the cache handlers", () => {
  it("labelOr", () => {
    expect(labelOr({}, "Sara")).toEqual({ en: "Sara" });
    expect(labelOr({ en: " ", ru: "Сара" }, "Sara")).toEqual({ en: "Sara", ru: "Сара" });
    expect(labelOr({ en: "Coach S" }, "Sara")).toEqual({ en: "Coach S" });
  });

  it("only the coach's own answer and revoked roles drop the cache", async () => {
    const base = {
      version: 1 as const,
      dedupeKey: idem(),
      tenantId: A.tenantId,
      seq: 1,
      occurredAt: new Date().toISOString(),
    };
    expect(await onShowMeChanged({ ...base, scope: "user", ref: null, key: SHOW_ME_KEY })).toBe(
      true,
    );
    expect(
      await onShowMeChanged({ ...base, scope: "user", ref: null, key: "appearance.mode" }),
    ).toBe(false);
    const g = {
      version: 1 as const,
      dedupeKey: idem(),
      tenantId: A.tenantId,
      grantId: newPublicId("grant"),
      userId: newPublicId("user"),
      role: "coach",
      permission: null,
      scopePath: A.rootPath,
      occurredAt: new Date().toISOString(),
    };
    expect(await onCoachGrantChanged({ ...g, kind: "given" })).toBe(false);
    expect(await onCoachGrantChanged({ ...g, kind: "revoked" })).toBe(true);
  });
});
