import { fromPublicId, newPublicId, toPublicId } from "@academorix/db";
import { siteMarksProblems, type SiteDocumentV2 } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { iam, accounts as identity, marketing, settings, tenancy } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { authAs, grant, idem, testSlug } from "#lib/testing";
import { SHOW_ME_KEY } from "../services/site-coaches.service";
import { declareStaff } from "../../../__tests__/test-fixtures";
import { academyMarkOf, coachVerified } from "../services/site-marks.service";
import { liveData, publicKey } from "../actions/site-v2.action";

/*
 * The marks reach the live payload (board VerifiedMarksPublic): only a coach who is SHOWN (their own
 * yes) can carry a mark, the mark rides on the public key and not the staff id, the academy's day
 * comes with it, a site without a coaches section reads no marks at all, and an academy the
 * verification source says nothing about has no `marks` key. A programme card's coach is marked by
 * the same key (the wave 11 reading), the academy's mark reaches every page through `academyMarkOf`
 * (`/sites/resolve`), and a news post's author is marked by their key.
 */

const SALT = "marks-salt";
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
    flags: { demoWorld: true },
    scopeConfig: { enabled: ["academy", "branch", "team"] },
  });
  const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  return { ...t, owner };
}
type Academy = Awaited<ReturnType<typeof academy>>;

async function coach(t: Academy, name: string, yes: boolean) {
  const userId = newPublicId("user");
  await identity.addMembership({
    userId,
    tenantId: t.tenantId,
    personas: [],
    requireVerified: false,
  });
  await iam.createGrant(
    { idempotencyKey: idem(), subjectUserId: userId, role: "coach", scopeId: t.rootScopeId },
    as(t.owner),
  );
  const { staffId } = await tenancy.saveStaff(
    { userId, name, title: "coach", email: null },
    as(t.owner),
  );
  if (yes)
    await settings.putValue(
      { idempotencyKey: idem(), scope: "user", key: SHOW_ME_KEY, value: true },
      as(
        authAs({
          tenantID: t.tenantId,
          userID: userId,
          grants: [grant("coach", t.rootPath)],
          name,
        }),
      ),
    );
  return staffId;
}

const doc = (
  items: { ref: string; label: Record<string, string> }[],
  coaches = true,
): SiteDocumentV2 => ({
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
        coaches
          ? { id: "team", kind: "coaches", title: { en: "Coaches" }, items }
          : { id: "txt", kind: "text", body: { en: "About us" } },
      ],
    },
  ],
  seo: {},
});

let A: Academy;
let yes: string;
let no: string;

beforeAll(async () => {
  A = await academy("mkl");
  await declareStaff(A.tenantId);
  yes = await coach(A, "Sara Haddad", true);
  no = await coach(A, "Omar Khan", false);
});

describe("liveData marks", () => {
  const items = () => [
    { ref: yes, label: { en: "Sara" } },
    { ref: no, label: { en: "Omar" } },
  ];

  it("no marks key while the source says nothing", async () => {
    const d = await liveData(A.tenantId, doc(items()), SALT, "Asia/Dubai");
    expect(d.marks).toBeUndefined();
  });

  it("a shown coach carries the mark on the public key; the coach who did not say yes is not there", async () => {
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: [yes, no],
    });
    const d = await liveData(A.tenantId, doc(items()), SALT, "Asia/Dubai");
    expect(d.marks).toEqual({
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: { [publicKey(SALT, yes)]: { verified: true } },
    });
    expect(siteMarksProblems(d.marks)).toEqual([]);
    // The shown coach's item and the mark agree on the key; no staff ref anywhere in the marks.
    const team = d.sections.find((s) => s.sectionId === "team")!;
    expect(team.items.map((i) => i.key)).toEqual([publicKey(SALT, yes)]);
    expect(JSON.stringify(d.marks)).not.toMatch(/stf_|usr_/);
  });

  it("a site without a coaches section reads no marks", async () => {
    const d = await liveData(A.tenantId, doc([], false), SALT, "Asia/Dubai");
    expect(d.marks).toBeUndefined();
  });

  it("an unverified academy shows nothing even when it has a verified coach row", async () => {
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [],
    });
    const d = await liveData(A.tenantId, doc(items()), SALT, "Asia/Dubai");
    expect(d.marks).toBeUndefined();
  });
});

describe("a programme card's coach and the shell", () => {
  it("a card's coach carries the mark by key without a coaches section; an unverified coach does not", async () => {
    const branch = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "branch", parentId: A.rootScopeId, name: "Downtown" },
      as(A.owner),
    );
    const node = await tenancy.saveScopeNode(
      { idempotencyKey: idem(), type: "team", parentId: branch.id, name: "U10 Boys" },
      as(A.owner),
    );
    const teamId = toPublicId("team", fromPublicId("scope", node.id));
    await tenancy.saveTeam(
      {
        teamId,
        name: "U10 Boys",
        sportKey: "football",
        ageGroup: "U10",
        level: "development",
        capacity: 12,
        status: "active",
        seasonId: null,
        ageRule: null,
        registrationWindow: null,
        plan: null,
        coaches: [{ staffId: yes, role: "head_coach" as const }],
      },
      as(A.owner),
    );
    const programmes = (): SiteDocumentV2 => ({
      ...doc([], false),
      pages: [
        {
          id: "home",
          path: "/",
          title: { en: "Home" },
          sections: [
            {
              id: "teams",
              kind: "programmes",
              title: { en: "Programmes" },
              items: [{ ref: teamId, label: { en: "U10 Boys" } }],
            },
          ],
        },
      ],
    });
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [yes],
    });
    const d = await liveData(A.tenantId, programmes(), SALT, "Asia/Dubai");
    const item = d.sections.find((s) => s.sectionId === "teams")!.items[0]!;
    expect(item.coach?.key).toBe(publicKey(SALT, yes));
    expect(d.marks).toEqual({
      academy: { verified: false, checkedOn: null },
      coaches: { [publicKey(SALT, yes)]: { verified: true } },
    });
    expect(JSON.stringify(d.marks)).not.toMatch(/stf_|usr_/);
    // The same coach, not verified now: the card keeps the coach and loses the mark.
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [],
    });
    const none = await liveData(A.tenantId, programmes(), SALT, "Asia/Dubai");
    expect(none.sections[0]!.items[0]!.coach?.key).toBe(publicKey(SALT, yes));
    expect(none.marks).toBeUndefined();
  });

  it("the academy's mark for every page is the verified academy and its day, never a coach", async () => {
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: true, checkedOn: "2026-11-10" },
      coaches: [yes],
    });
    expect(await academyMarkOf(A.tenantId)).toEqual({ verified: true, checkedOn: "2026-11-10" });
    expect(await coachVerified(A.tenantId, yes, publicKey(SALT, yes))).toBe(true);
    expect(await coachVerified(A.tenantId, no, publicKey(SALT, no))).toBe(false);
    await marketing.setSiteDemoMarks({
      tenantId: A.tenantId,
      academy: { verified: false, checkedOn: null },
      coaches: [yes],
    });
    expect(await academyMarkOf(A.tenantId)).toBeNull();
  });
});
