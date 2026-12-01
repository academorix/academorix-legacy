import type { SiteDocumentV2 } from "@academorix/domain";
import { fromPublicId, newPublicId, toPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, iam, accounts as identity, marketing, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { FileRow } from "../../../../../../../platform/files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../../../platform/files/src/database/orm";
import { getOrm as iamOrm } from "../../../../../../../platform/identity/iam/src/database/orm";
import { onCoachGrantChanged, onShowMeChanged } from "../listeners/site-coach-cache.listener";
import {
  COACH_PHOTO_SIZE,
  SHOW_ME_KEY,
  coachPhotoKey,
  coachPhotoUrl,
  coachesLive,
  labelOr,
  staffDeclaredOnce,
  type CoachChoice,
} from "../services/site-coaches.service";
import { declareStaff } from "../../../__tests__/test-fixtures";

/*
 * Coaches on the academy website (content contract §4): a chosen coach appears only while their
 * own "Show me on the academy website" answer is yes (default no; a withdrawal hides them), only
 * while they are an active staff member with a staff role here (a leaver disappears), only for
 * the refs the section chose, in its order, and never a family member. The public item carries
 * the editor's words, sport keys and the coach's APPROVED official photo as an opaque `stf_` key
 * (none while it waits for review, after a removal, or without the coach's yes); never an
 * internal id. `coachPhotoUrl` signs that photo for `/sites/image` only for a coach shown now.
 */

const SALT = "test-salt";
const INTERNAL_ID = /\b(?:ten|usr|stf|tea|scp|per|ath)_[A-Za-z0-9]{6,}/;
const as = (a: AuthData) => ({ authData: a });

/** `declared`: the academy confirmed the staff declaration (without it nobody is shown). */
async function academy(tag: string, declared = true) {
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
  if (declared) await declareStaff(t.tenantId);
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
  const teamId = toPublicId("team", fromPublicId("scope", node.id));
  await tenancy.saveTeam(
    {
      teamId,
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
  return teamId;
}

const answer = (p: Person, value: boolean) =>
  settings.putValue({ idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value }, as(p.auth));

const choice = (p: Person, label: Record<string, string> = { en: "Coach" }): CoachChoice => ({
  ref: p.staffId,
  label,
  description: { en: "Head football coach" },
});

const live = (t: Academy, choices: CoachChoice[]) => coachesLive(t.tenantId, choices, SALT);

/** An image the owner uploaded for a staff photo, left as the scanner and the deriver would. */
async function upload(t: Academy): Promise<string> {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_official_photo",
      name: "coach.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(t.owner),
  );
  await withTenant(await filesOrm(), t.owner, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
  return r.file.id;
}

/** The reviewer adds (approved at once) or removes a coach's official photo. */
const setPhoto = async (t: Academy, p: Person, on: boolean) =>
  tenancy.setStaffPhoto(
    { idempotencyKey: idem(), staffId: p.staffId, fileId: on ? await upload(t) : null },
    as(t.owner),
  );

/** A pending photo: the coach's own upload, not reviewed. */
async function submitOwn(t: Academy, p: Person) {
  const r = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_official_photo",
      name: "me.png",
      mime: "image/png",
      sizeBytes: 4,
    },
    as(p.auth),
  );
  await withTenant(await filesOrm(), p.auth, async (em) => {
    const row = await em.findOneOrFail(FileRow, { id: r.file.id as never });
    row.status = "clean";
    row.variants = ["256", "1024"];
  });
  await tenancy.submitMyStaffPhoto({ idempotencyKey: idem(), fileId: r.file.id }, as(p.auth));
}

/** A published document with one coaches section choosing these coaches. */
const siteWith = (choices: CoachChoice[], hidden = false): SiteDocumentV2 => ({
  schema: 2,
  defaultLocale: "en",
  locales: ["en"],
  design: { preset: "bold", mode: "system" },
  announcement: null,
  header: { links: [], button: null },
  footer: { links: [] },
  pages: [
    {
      id: "home",
      path: "/",
      title: { en: "Home" },
      sections: [
        { id: "hero", kind: "hero", title: { en: "Train with us" }, background: "pattern" },
        {
          id: "team",
          kind: "coaches",
          title: { en: "Coaches" },
          items: choices,
          ...(hidden ? { hidden: true } : {}),
        },
      ],
    },
  ],
  seo: {},
});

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

  it("a coach whose grant ran out is not shown, though the grant row still exists (SI27)", async () => {
    const expired = await person(A, "coach", "Eli Expired");
    await answer(expired, true);
    expect(await live(A, [choice(expired)])).toHaveLength(1);
    // The grant's end date has passed: only iam's own reading of the dates knows (AuthData does not).
    await withTenant(await iamOrm(), { tenantID: A.tenantId }, (em) =>
      em.execute(`UPDATE grants SET expires_at = now() - interval '1 day' WHERE id = ?::uuid`, [
        fromPublicId("grant", expired.grantId),
      ]),
    );
    expect(await live(A, [choice(expired)])).toEqual([]);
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

describe("the staff declaration gates the public read", () => {
  it("an academy that never confirmed shows nobody, even a coach who said yes with an approved photo; confirming opens it", async () => {
    const U = await academy("scu", false);
    const p = await person(U, "coach", "Hana Duarte");
    await coaches(U, [p.staffId]);
    await answer(p, true);
    await setPhoto(U, p, true);
    expect(await live(U, [choice(p)])).toEqual([]);
    // The photo link is closed too: the key of a coach not shown resolves to nothing.
    const doc = siteWith([choice(p)]);
    expect(
      await coachPhotoUrl({
        tenantId: U.tenantId,
        doc,
        salt: SALT,
        key: coachPhotoKey(SALT, p.staffId),
        width: 256,
      }),
    ).toBeNull();
    await declareStaff(U.tenantId);
    expect((await live(U, [choice(p)])).map((c) => c.label)).toEqual([{ en: "Coach" }]);
  });

  it("one request reads the declaration once, for every coaches read in it; the next request reads it fresh", async () => {
    const U = await academy("scw", false);
    const p = await person(U, "coach", "Lina Faro");
    await coaches(U, [p.staffId]);
    await answer(p, true);
    const batch = staffDeclaredOnce(U.tenantId);
    // Three reads in parallel (a coaches section, the trial coach, the team coach) share one answer.
    const [a, b, c] = await Promise.all([
      coachesLive(U.tenantId, [choice(p)], SALT, batch),
      coachesLive(U.tenantId, [choice(p)], SALT, batch),
      coachesLive(U.tenantId, [choice(p)], SALT, batch),
    ]);
    expect([a, b, c]).toEqual([[], [], []]);
    await declareStaff(U.tenantId);
    // The same batch keeps its one answer (nothing is cached beyond it)...
    expect(await coachesLive(U.tenantId, [choice(p)], SALT, batch)).toEqual([]);
    // ...and the next request, with its own read, sees the confirmation at once.
    const next = staffDeclaredOnce(U.tenantId);
    expect((await coachesLive(U.tenantId, [choice(p)], SALT, next)).length).toBe(1);
    // A call with no batch reads for itself, as before.
    expect((await live(U, [choice(p)])).length).toBe(1);
  });

  it("another academy's confirmation does not open this one", async () => {
    const V = await academy("scv", false);
    const p = await person(V, "coach", "Omar Reyes");
    await answer(p, true);
    // A is declared (its own tests above rely on it), V is not.
    expect(await live(V, [choice(p)])).toEqual([]);
  });
});

describe("the editor's chips: each chosen coach's own answer", () => {
  it("Shown, Said no, Asked waiting; only this academy's staff; editors only", async () => {
    const yes = await person(A, "coach", "Yara Yes");
    const no = await person(A, "coach", "Nabil No");
    const waiting = await person(A, "coach", "Wafa Waiting");
    await answer(yes, true);
    await answer(no, false);
    const refs = [yes.staffId, no.staffId, waiting.staffId, "stf_notarealone1", "<x>"].join(",");
    const { answers } = await marketing.siteCoachAnswers({ refs }, as(A.owner));
    expect(answers.map((x) => [x.ref, x.shows])).toEqual([
      [yes.staffId, true],
      [no.staffId, false],
      [waiting.staffId, null],
    ]);
    expect(answers[0]!.answeredAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(answers[2]!.answeredAt).toBeNull();
    expect(JSON.stringify(answers)).not.toMatch(/usr_|@/);
    // Another academy learns nothing about A's staff.
    expect((await marketing.siteCoachAnswers({ refs }, as(B.owner))).answers).toEqual([]);
    // A coach without site.content.edit can't read the chips.
    await expect(marketing.siteCoachAnswers({ refs }, as(yes.auth))).rejects.toMatchObject({
      code: "permission_denied",
    });
  });
});

describe("a team's coach for the editor's Results panel (tenancy teamCoaches)", () => {
  it("names the team's coach with an account; another academy's teams answer nothing", async () => {
    const hana = await person(A, "coach", "Hana Head");
    const team = await coaches(A, [hana.staffId]);
    const { coaches: found } = await tenancy.teamCoaches({
      tenantId: A.tenantId,
      teamRefs: [team],
    });
    expect(found).toEqual([
      { teamRef: team, staffId: hana.staffId, userId: hana.userId, name: "Hana Head" },
    ]);
    expect((await tenancy.teamCoaches({ tenantId: B.tenantId, teamRefs: [team] })).coaches).toEqual(
      [],
    );
  });
});

describe("official photos (content contract §4)", () => {
  it("an approved photo shows as an opaque stf_ key; pending or removed shows none", async () => {
    const hana = await person(A, "coach", "Hana Approved");
    const waits = await person(A, "coach", "Waleed Waiting");
    await answer(hana, true);
    await answer(waits, true);
    await setPhoto(A, hana, true);
    await submitOwn(A, waits);
    const items = await live(A, [choice(hana), choice(waits)]);
    expect(items.map((i) => i.photo)).toEqual([
      { key: coachPhotoKey(SALT, hana.staffId), ...COACH_PHOTO_SIZE },
      null,
    ]);
    expect(items[0]!.photo!.key).toMatch(/^stf_[A-Za-z0-9_-]{12}$/);
    expect(items[0]!.photo!.key).toBe(`stf_${items[0]!.key}`);
    // The photo key is the coach's opaque public key under the contract's `stf_` prefix, never
    // the staff id; nothing else in the item looks like an id.
    expect(items[0]!.photo!.key).not.toBe(hana.staffId);
    expect(JSON.stringify(items.map((i) => ({ ...i, photo: null })))).not.toMatch(INTERNAL_ID);
    await setPhoto(A, hana, false);
    expect((await live(A, [choice(hana)]))[0]!.photo).toBeNull();
  });

  it("no yes, no photo: an approved photo never leaves without the coach's own answer", async () => {
    const noor = await person(A, "coach", "Noor Quiet");
    await setPhoto(A, noor, true);
    expect(await live(A, [choice(noor)])).toEqual([]);
    const key = coachPhotoKey(SALT, noor.staffId);
    expect(
      await coachPhotoUrl({
        tenantId: A.tenantId,
        doc: siteWith([choice(noor)]),
        salt: SALT,
        key,
        width: 480,
      }),
    ).toBeNull();
  });

  it("the photo link: only for a shown coach of a visible section, with the right key", async () => {
    const omar = await person(A, "coach", "Omar Photo");
    await answer(omar, true);
    await setPhoto(A, omar, true);
    const key = coachPhotoKey(SALT, omar.staffId);
    const url = (o: Partial<Parameters<typeof coachPhotoUrl>[0]>) =>
      coachPhotoUrl({
        tenantId: A.tenantId,
        doc: siteWith([choice(omar)]),
        salt: SALT,
        key,
        width: 480,
        ...o,
      });
    expect(await url({})).toMatch(/^https?:\/\//);
    expect(await url({ width: 1600 })).toMatch(/^https?:\/\//);
    // Another salt, a made-up key, a hidden section, a coach not chosen, another academy.
    expect(await url({ salt: "other" })).toBeNull();
    expect(await url({ key: "stf_AAAAAAAAAAAA" })).toBeNull();
    expect(await url({ key: "img_AAAAAAAAAAAA" })).toBeNull();
    expect(await url({ doc: siteWith([choice(omar)], true) })).toBeNull();
    expect(await url({ doc: siteWith([]) })).toBeNull();
    expect(await url({ tenantId: B.tenantId })).toBeNull();
    // A withdrawal ends it at once.
    await answer(omar, false);
    expect(await url({})).toBeNull();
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
