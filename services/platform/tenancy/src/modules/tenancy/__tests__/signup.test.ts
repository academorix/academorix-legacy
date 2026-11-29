import {
  documentsInForce,
  DPA_VERSION,
  dpaDocumentVersion,
  PLAN_LIMIT_FIELD,
} from "@academorix/domain";
import { fromPublicId, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { files, iam, identity, tenancy } from "~encore/clients";

import { envConfig } from "../../../../../../lib/env-config";
import type { RateLimitKey } from "../../../../../../lib/rate-limit";
import { authAs, grant, idem, testSlug } from "../../../../../../lib/testing";
import { FileRow } from "../../../../../files/src/database/entities/entities";
import { getOrm as filesOrm } from "../../../../../files/src/database/orm";
import { fakeEmail } from "../../../../../notifications/src/modules/providers/functions/fake-email";
import { signupCounters } from "../../../infra/cache";
import { ScopeRow, TenantPlanRow, TenantRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { RULES, sendWelcome, welcomeDay } from "../actions/signup";

/*
 * Self-serve sign-up, the academy half: a verified account founds an academy on a 15-day Pro
 * trial (tenant, academy → one branch, the trial plan record, membership, owner grant),
 * duplicate / reserved slugs, the per-account rate limit, the trial's branch limit, and the new
 * tenant isolated from others.
 * Accounts are made verified by identity.createUser; no credential or secret is involved.
 */

async function account(label: string) {
  const email = `${testSlug(label)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Layla Haddad",
    password: null,
    givenName: "Layla",
    familyName: "Haddad",
  });
  // What the authHandler resolves for a signed-in account that has no academy yet.
  return {
    email,
    userId: u.userId,
    auth: authAs({ tenantID: null, userID: u.userId, name: "Layla Haddad" }),
  };
}

const input = (slug: string, over: Record<string, unknown> = {}) => ({
  idempotencyKey: idem(),
  name: "Al Noor Academy",
  sports: ["football", "swimming"],
  country: "SA",
  language: "ar",
  slug,
  ...over,
});

const detailsOf = (e: unknown) =>
  (e as { details?: { fields?: { field: string; message: string }[] } }).details?.fields ?? [];

describe("POST /signup/academy", () => {
  let founder: Awaited<ReturnType<typeof account>>;
  let created: Awaited<ReturnType<typeof tenancy.createAcademy>>;
  let slug: string;
  let request: ReturnType<typeof input>;

  beforeAll(async () => {
    founder = await account("founder");
    slug = `al-noor-${testSlug("s")}`;
    request = input(slug);
    created = await tenancy.createAcademy(request, { authData: founder.auth });
  });

  it("creates an academy on a 15-day Pro trial: tenant, academy → one branch, the plan", async () => {
    expect(created).toMatchObject({
      slug,
      name: "Al Noor Academy",
      plan: {
        plan: "pro",
        status: "trialing",
        daysLeft: 15,
        limits: { athletes: 200, athletesHardCap: true, branches: 2, staffLogins: 15 },
        usage: { branches: 1 },
      },
    });
    const ends = Date.parse(created.plan.trialEndsAt ?? "");
    expect(Math.abs(ends - (Date.now() + 15 * 86_400_000))).toBeLessThan(120_000);
    const orm = await getOrm();
    const tenant = await orm.em.fork().findOneOrFail(TenantRow, { id: created.tenantId as never });
    expect(tenant).toMatchObject({
      country: "SA",
      defaultLocale: "ar",
      reportingCurrency: "SAR",
      businessType: "multi_sport",
      status: "active",
    });
    const nodes = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.find(ScopeRow, {}, { orderBy: { path: "asc" } }),
    );
    expect(nodes.map((n) => [n.type, n.status])).toEqual([
      ["academy", "active"],
      ["branch", "active"],
    ]);
    const plan = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(TenantPlanRow, {}),
    );
    expect(plan).toMatchObject({
      plan: "pro",
      source: "self_serve",
      status: "trialing",
      trialNoticeOffset: null,
    });
  });

  it("records the DPA the founder accepted for the academy: version, time, the founder (finding 2)", async () => {
    const orm = await getOrm();
    const tenant = await orm.em.fork().findOneOrFail(TenantRow, { id: created.tenantId as never });
    expect(tenant).toMatchObject({
      dpaVersionAccepted: DPA_VERSION,
      dpaAcceptedBy: founder.userId,
    });
    expect(DPA_VERSION).toBe("v1.0.1");
    expect(
      Math.abs((tenant.dpaAcceptedAt?.getTime() ?? 0) - tenant.createdAt.getTime()),
    ).toBeLessThan(1000);
  });

  it("T16: founding records the DPA acceptance row: version in force, hash, founder, role, method sign_up", async () => {
    const orm = await getOrm();
    const rows = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.execute<
        {
          kind: string;
          version: string;
          locale: string;
          document_sha256: string;
          signer_user_id: string;
          signer_name: string;
          signer_role: string;
          method: string;
          authority: string;
          supersedes_version: string | null;
        }[]
      >(
        `SELECT kind, version, locale, document_sha256, signer_user_id::text AS signer_user_id,
                signer_name, signer_role, method, authority, supersedes_version
           FROM agreement_acceptances`,
      ),
    );
    const cur = documentsInForce("dpa");
    // The page was Arabic (language "ar", no documentLocale sent): the Arabic text's hash.
    const ar = cur?.documents.find((d) => d.locale === "ar");
    expect(rows).toEqual([
      {
        kind: "dpa",
        version: cur?.version,
        locale: "ar",
        document_sha256: ar?.sha256,
        signer_user_id: fromPublicId("user", founder.userId),
        signer_name: "Layla Haddad",
        signer_role: "owner",
        method: "sign_up",
        authority: "console_role",
        supersedes_version: null,
      },
    ]);
    // The sign-up word and the documents name the same version.
    expect(dpaDocumentVersion(DPA_VERSION)).toBe(cur?.version);

    // A retried sign-up records no second acceptance.
    await tenancy.createAcademy(request, { authData: founder.auth });
    const again = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM agreement_acceptances`),
    );
    expect(again[0]?.n).toBe(1);
  });

  it("counts plan usage from people (athletes) and iam (staff logins) (S.68)", async () => {
    const plan = await tenancy.academyPlan({
      authData: authAs({ tenantID: created.tenantId, userID: founder.userId }),
    });
    // The founder's owner grant is the one staff login; no athletes yet.
    expect(plan.usage).toEqual({ branches: 1, athletes: 0, staffLogins: 1 });
  });

  it("makes the founder's staff record in the sign-up commit; a retry or a photo submit adds none (ACA-1472)", async () => {
    const orm = await getOrm();
    const founderRows = async () =>
      (
        await withTenant(orm, { tenantID: created.tenantId }, (em) =>
          em.execute<{ staff_id: string }[]>(
            `SELECT staff_id::text AS staff_id FROM structure_staff WHERE profile->>'userId' = ?`,
            [founder.userId],
          ),
        )
      ).map((r) => r.staff_id);
    const [staffId] = await founderRows();
    expect(await founderRows()).toEqual([staffId]);

    // The staff-photo queue counts the founder as staff needing a photo from day one.
    const { grants } = await iam.resolve({ userID: founder.userId, tenantID: created.tenantId });
    const owner = authAs({
      tenantID: created.tenantId,
      userID: founder.userId,
      grants,
      name: "Layla Haddad",
    });
    const q = await tenancy.staffPhotoQueue({ status: "needed" }, { authData: owner });
    expect(q.counts.staff).toBe(1);
    expect(q.counts.needed).toBe(1);

    // The same sign-up again (a retry) answers the same academy and makes no second record.
    const again = await tenancy.createAcademy(request, { authData: founder.auth });
    expect(again.tenantId).toBe(created.tenantId);
    expect(await founderRows()).toEqual([staffId]);

    // The founder's first photo submit finds the record made at sign-up.
    const up = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: "staff_official_photo",
        name: "me.png",
        mime: "image/png",
        sizeBytes: 4,
      },
      { authData: owner },
    );
    await withTenant(await filesOrm(), owner, async (em) => {
      const row = await em.findOneOrFail(FileRow, { id: up.file.id as never });
      row.status = "clean";
      row.variants = ["256", "1024"];
    });
    await tenancy.submitMyStaffPhoto(
      { idempotencyKey: idem(), fileId: up.file.id },
      { authData: owner },
    );
    expect(await founderRows()).toEqual([staffId]);
  });

  it("makes the founder a member and the owner of the root", async () => {
    const { memberships } = await identity.myMemberships({ authData: founder.auth });
    expect(memberships.map((m) => m.tenantId)).toContain(created.tenantId);
    const r = await iam.resolve({ userID: founder.userId, tenantID: created.tenantId });
    expect(r.grants).toEqual([expect.objectContaining({ role: "owner" })]);
    // The founder grant is a one-off: the academy now has a member.
    await expect(
      iam.grantFounder({
        authData: authAs({ tenantID: created.tenantId, userID: founder.userId }),
      }),
    ).resolves.toMatchObject({ role: "owner" }); // idempotent for the founder
    await expect(
      iam.grantFounder({ authData: authAs({ tenantID: created.tenantId }) }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });

  it("replays the same result for the same Idempotency-Key", async () => {
    const key = idem();
    const other = await account("replay");
    const s = `replay-${testSlug("r")}`;
    const a = await tenancy.createAcademy(
      { ...input(s), idempotencyKey: key },
      { authData: other.auth },
    );
    const b = await tenancy.createAcademy(
      { ...input(s), idempotencyKey: key },
      { authData: other.auth },
    );
    expect(b.tenantId).toBe(a.tenantId);
  });

  it("refuses a duplicate slug (already_exists) and says so in the availability check", async () => {
    const other = await account("dup");
    await expect(
      tenancy.createAcademy(input(slug), { authData: other.auth }),
    ).rejects.toMatchObject({ code: "already_exists" });
    const r = await tenancy.workspaceSlugAvailability({ slug });
    expect(r).toMatchObject({ available: false, reason: "taken" });
    expect(r.suggestion).toMatch(new RegExp(`^${slug}-\\d+$`));
    expect(await tenancy.workspaceSlugAvailability({ slug: "Admin" })).toMatchObject({
      slug: "admin",
      reason: "reserved",
    });
    expect(await tenancy.workspaceSlugAvailability({ slug: "no" })).toMatchObject({
      reason: "invalid",
    });
    expect(
      (await tenancy.workspaceSlugAvailability({ slug: `free-${testSlug("f")}` })).available,
    ).toBe(true);
  });

  it("validates the details", async () => {
    const other = await account("bad");
    await expect(
      tenancy.createAcademy(input("admin"), { authData: other.auth }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      tenancy.createAcademy(input(`x-${testSlug("x")}`, { country: "US" }), {
        authData: other.auth,
      }),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  /*
   * Encore's local / test cache keeps about 100 keys and drops the rest at random every few
   * seconds (measured: 100 of 3 000 left within 6.5 s; see comms/community/src/modules/feed/services/rate.ts). In the full
   * suite this account's counter could vanish between two sign-ups, and the fourth then counted
   * as the first and went through (reproduced with 3 000 other keys: counter gone, fourth
   * resolved; it never fails alone or with this file). The counter therefore counts in this
   * test: the endpoint still goes through the real limiter (`hit`, the same rule, key and
   * window); only the store differs. Deployed, it is the strict (noeviction) cluster, which never
   * drops a live key.
   */
  it("rate-limits one account to 3 academies a day", async () => {
    const busy = await account("busy");
    const counts = new Map<string, number>();
    const increment = vi
      .spyOn(signupCounters, "increment")
      .mockImplementation(async (k: RateLimitKey, delta = 1) => {
        const id = `${k.bucket}/${k.key}/${k.window}`;
        counts.set(id, (counts.get(id) ?? 0) + delta);
        return counts.get(id)!;
      });
    try {
      for (let i = 0; i < 3; i++)
        await tenancy.createAcademy(input(`busy-${testSlug("b")}`), { authData: busy.auth });
      await expect(
        tenancy.createAcademy(input(`busy-${testSlug("b")}`), { authData: busy.auth }),
      ).rejects.toMatchObject({ code: "resource_exhausted" });
      // All four went through this store, under the account's own rule.
      const perAccount = increment.mock.calls.filter(
        ([k]) => k.bucket === RULES.academyUser.bucket,
      );
      expect(perAccount).toHaveLength(4);
    } finally {
      increment.mockRestore();
    }
  });

  it("the trial allows Pro's two branches: a third is refused with the choose-a-plan prompt", async () => {
    const orm = await getOrm();
    const root = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { parentId: null }),
    );
    const owner = authAs({
      tenantID: created.tenantId,
      userID: founder.userId,
      grants: [grant("owner", root.path)],
    });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: root.id, name: "North" },
        { authData: owner },
      ),
    ).resolves.toMatchObject({ type: "branch" });
    const e = await tenancy
      .saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: root.id, name: "South" },
        { authData: owner },
      )
      .catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "failed_precondition" });
    expect(detailsOf(e)).toEqual([
      { field: PLAN_LIMIT_FIELD, message: "branches" },
      { field: "code", message: "plan_limit_reached" },
    ]);
    expect((e as Error).message).toMatch(/The free trial includes 2 branches\. Choose a plan/);
    // Renaming a branch is not adding one.
    const branch = await withTenant(orm, { tenantID: created.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { type: "branch", name: "Al Noor Academy" }),
    );
    await expect(
      tenancy.saveScopeNode(
        {
          idempotencyKey: idem(),
          id: branch.id,
          type: "branch",
          parentId: root.id,
          name: "Riyadh",
        },
        { authData: owner },
      ),
    ).resolves.toMatchObject({ name: "Riyadh" });
    // Choosing a bigger plan lifts the cap.
    await tenancy.setAcademyPlan({ plan: "business" }, { authData: owner });
    await expect(
      tenancy.saveScopeNode(
        { idempotencyKey: idem(), type: "branch", parentId: root.id, name: "Jeddah" },
        { authData: owner },
      ),
    ).resolves.toMatchObject({ type: "branch" });
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, { authData: owner });
  });

  it("an unverified account can't found an academy", async () => {
    const email = `${testSlug("unverified")}@example.test`;
    await identity.registerAccount({
      email,
      password: "correct horse battery staple",
      firstName: "Omar",
      lastName: "Unverified",
      locale: "en",
      callbackURL: "http://localhost:3200/sign-up?verified=1",
    });
    const { userId } = await identity.devSignIn({ email });
    await expect(
      tenancy.createAcademy(input(`u-${testSlug("u")}`), {
        authData: authAs({ tenantID: null, userID: userId }),
      }),
    ).rejects.toMatchObject({ code: "failed_precondition" });
  });
});

describe("a self-served academy is isolated from other tenants", () => {
  let A: { tenantId: string; auth: ReturnType<typeof authAs> };
  let B: { tenantId: string; auth: ReturnType<typeof authAs> };

  beforeAll(async () => {
    const make = async (label: string) => {
      const acc = await account(label);
      const c = await tenancy.createAcademy(input(`${label}-${testSlug("i")}`), {
        authData: acc.auth,
      });
      const r = await iam.resolve({ userID: acc.userId, tenantID: c.tenantId });
      return {
        tenantId: c.tenantId,
        auth: authAs({ tenantID: c.tenantId, userID: acc.userId, grants: r.grants }),
      };
    };
    A = await make("iso-a");
    B = await make("iso-b");
  });

  it("B sees none of A's nodes or plan; A's branch is not_found for B", async () => {
    const orm = await getOrm();
    const bNodes = await withTenant(orm, { tenantID: B.tenantId }, (em) => em.find(ScopeRow, {}));
    expect(bNodes.every((n) => n.tenantId === B.tenantId)).toBe(true);
    const aBranch = await withTenant(orm, { tenantID: A.tenantId }, (em) =>
      em.findOneOrFail(ScopeRow, { type: "branch" }),
    );
    await expect(
      tenancy.resolveScope({ scopeId: aBranch.id }, { authData: B.auth }),
    ).rejects.toMatchObject({ code: "not_found" });
    const bPlans = await withTenant(orm, { tenantID: B.tenantId }, (em) =>
      em.find(TenantPlanRow, {}),
    );
    expect(bPlans.map((p) => p.tenantId)).toEqual([B.tenantId]);
    const ctx = await tenancy.context({ authData: B.auth });
    expect(ctx.tenant.id).toBe(B.tenantId);
    expect(ctx.scopes.map((s) => s.id)).not.toContain(aBranch.id);
  });

  it("tenant_plans is fail-closed without a tenant (RLS FORCE)", async () => {
    // Through the application's data path (the service ORM's pool, confined to a role that
    // honours RLS even where the platform role is a superuser — @academorix/db rls-role.ts).
    const orm = await getOrm();
    const rows = await orm.em
      .fork()
      .getConnection()
      .execute<{ n: number }[]>(`SELECT count(*)::int AS n FROM tenant_plans`);
    expect(rows[0]?.n).toBe(0);
    await expect(orm.em.fork().find(TenantPlanRow, {})).rejects.toThrow(/filter 'tenant'/);
  });
});

describe("the founder's welcome email (notification gaps, item 2)", () => {
  it("goes once to the founder's own address with the next steps and the console link", async () => {
    const mail = fakeEmail();
    try {
      const f = await account("welcome");
      const made = await tenancy.createAcademy(
        input(`welcome-${testSlug("w")}`, { language: "en" }),
        { authData: f.auth },
      );
      mail.assertSentCount(1);
      const [sent] = mail.sent();
      expect(sent).toMatchObject({
        to: f.email,
        subject: "Al Noor Academy is ready on Academorix",
        idempotencyKey: `academy-welcome-${made.tenantId}`,
      });
      for (const path of ["/setup/go-live", "/people/athletes/import", "/people/staff/invite"])
        expect(sent!.html).toContain(`${envConfig().consoleUrl}${path}`);
      // Only the founder's first name, the academy and links: nothing about anyone else.
      expect(sent!.text).toContain("Layla");
    } finally {
      mail.restore();
    }
  });

  it("a failed send never fails the sign-up", async () => {
    const mail = fakeEmail();
    try {
      mail.failNext("failed");
      const f = await account("welcomefail");
      const made = await tenancy.createAcademy(input(`welcomefail-${testSlug("w")}`), {
        authData: f.auth,
      });
      expect(made.plan.status).toBe("trialing");
      mail.assertNothingSent();
    } finally {
      mail.restore();
    }
  });

  it("sendWelcome reports a refusal or an outage without throwing", async () => {
    const who = {
      tenantId: "ten_1",
      academyName: "Al Noor Academy",
      to: "founder@example.test",
      founderName: "Layla Haddad",
      language: "ru",
    };
    await expect(sendWelcome(who, async () => ({ status: "failed" }))).resolves.toBe(false);
    await expect(
      sendWelcome(who, async () => {
        throw new Error("boom");
      }),
    ).resolves.toBe(false);
    await expect(sendWelcome(who, async () => ({ status: "sent" }))).resolves.toBe(true);
  });

  it("ACA-2135: the welcome email names a founding academy's free months and their end, never the 15-day trial", async () => {
    const who = {
      tenantId: "ten_1",
      academyName: "Al Noor Academy",
      to: "founder@example.test",
      founderName: "Layla Haddad",
      language: "en",
    };
    const textOf = async (input: typeof who & { foundingUntil?: string | null }) => {
      let text = "";
      await sendWelcome(input, async (r) => {
        text = r.text.replace(/\s+/g, " ");
        return { status: "sent" };
      });
      return text;
    };
    const founding = await textOf({ ...who, foundingUntil: "2027-11-20T09:00:00.000Z" });
    expect(founding).toMatch(/founding academy: free until 20 November 2027/);
    expect(founding).not.toMatch(/15-day/);
    expect(await textOf({ ...who, foundingUntil: null })).toMatch(/your 15-day trial has started/);
    expect(welcomeDay("2027-11-20T09:00:00.000Z", "ru")).toMatch(/^20 ноября 2027/);
  });
});
