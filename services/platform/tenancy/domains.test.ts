import { beforeAll, describe, expect, it } from "vitest";
import { fromPublicId, withTenant } from "@academorix/db";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import type { CustomHostnames } from "./cloudflare";
import {
  checkDomain,
  isApexHostname,
  normaliseHostname,
  ownDomainRefusal,
  recordsOf,
  refreshDomain,
  stageOf,
  tenantByCustomHost,
  type Resolver,
} from "./domains";
import { getOrm } from "./orm";

/*
 * Custom domains (Settings → Domains, BL 3.1): hostname rules, the DNS check (TXT ownership,
 * then CNAME / flattened routing), add → pending, verify, remove, permissions, adding never
 * blocks another academy (only one can verify), and tenant isolation.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

async function academy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return {
    ...t,
    owner: { authData: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) },
    coach: { authData: authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] }) },
  };
}

const fake = (records: {
  txt?: Record<string, string[]>;
  cname?: Record<string, string[]>;
  addresses?: Record<string, string[]>;
}): Resolver => ({
  txt: async (n) => records.txt?.[n] ?? [],
  cname: async (n) => records.cname?.[n] ?? [],
  addresses: async (n) => records.addresses?.[n] ?? [],
});

describe("custom domains: rules and the DNS check", () => {
  it("accepts a domain the academy owns; refuses ours, IPs and malformed names", () => {
    expect(normaliseHostname(" Portal.EliteFC.ae. ")).toBe("portal.elitefc.ae");
    expect(normaliseHostname("elitefc.ae")).toBe("elitefc.ae");
    for (const bad of ["elite.academorix.com", "academorix.app", "10.0.0.1", "nodot", "-a.com", ""])
      expect(normaliseHostname(bad)).toBeNull();
    // Row 20.27: a company domain we don't serve is the academy's to use.
    expect(normaliseHostname("academy.figentra.com")).toBe("academy.figentra.com");
  });

  it("treats a two-label name as an apex (refused on add)", () => {
    expect(isApexHostname("elitefc.ae")).toBe(true);
    expect(isApexHostname("portal.elitefc.ae")).toBe(false);
  });

  it("derives the stage and per-record status from the last check", () => {
    const base = {
      hostname: "portal.elitefc.ae",
      verification_token: "abc",
      certificate_issued_at: null,
      live_at: null,
    };
    const pending = { ...base, status: "pending" as const, last_problem: "txt_missing" as const };
    expect(stageOf(pending)).toBe("added");
    expect(recordsOf(pending, "t.example").map((r) => r.status)).toEqual(["pending", "pending"]);
    const routedNot = { ...pending, last_problem: "not_routed" as const };
    expect(recordsOf(routedNot, "t.example").map((r) => r.status)).toEqual(["verified", "pending"]);
    const ok = { ...base, status: "verified" as const, last_problem: null };
    expect(stageOf(ok)).toBe("dns_verified");
    expect(recordsOf(ok, "t.example")).toEqual([
      {
        purpose: "ownership",
        type: "TXT",
        name: "_academorix.portal.elitefc.ae",
        value: "academorix-verify=abc",
        status: "verified",
      },
      {
        purpose: "routing",
        type: "CNAME",
        name: "portal.elitefc.ae",
        value: "t.example",
        status: "verified",
      },
    ]);
    expect(stageOf({ ...ok, certificate_issued_at: new Date() })).toBe("certificate_issued");
    expect(stageOf({ ...ok, certificate_issued_at: new Date(), live_at: new Date() })).toBe("live");
  });

  it("verifies only with the TXT token and a route to the target", async () => {
    const host = "portal.elitefc.ae";
    const target = "domains.console.academorix.com";
    const txt = { "_academorix.portal.elitefc.ae": ["academorix-verify=abc"] };
    expect(await checkDomain(host, "abc", target, fake({}))).toBe("txt_missing");
    expect(
      await checkDomain(host, "abc", target, fake({ txt: { [`_academorix.${host}`]: ["x"] } })),
    ).toBe("txt_mismatch");
    expect(await checkDomain(host, "abc", target, fake({ txt }))).toBe("not_routed");
    expect(
      await checkDomain(host, "abc", target, fake({ txt, cname: { [host]: [`${target}.`] } })),
    ).toBeNull();
    // A flattened apex: same addresses as the target.
    expect(
      await checkDomain(
        host,
        "abc",
        target,
        fake({ txt, addresses: { [host]: ["203.0.113.7"], [target]: ["203.0.113.7"] } }),
      ),
    ).toBeNull();
  });
});

describe("custom domains: endpoints", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  let B: Awaited<ReturnType<typeof academy>>;
  const host = `${testSlug("portal")}.example.test`;

  beforeAll(async () => {
    A = await academy("da");
    B = await academy("db");
  });

  it("adds a pending domain with its records; a real lookup of an unknown host stays pending", async () => {
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner);
    expect(d).toMatchObject({ hostname: host, status: "pending", txtName: `_academorix.${host}` });
    expect(d.txtValue).toMatch(/^academorix-verify=[0-9a-f]{32}$/);
    const list = await tenancy.customDomains(A.owner);
    expect(list.canManage).toBe(true);
    expect(list.target).toBeTruthy();
    // No CloudflareApiToken / zone id in tests: the list says certificates are off.
    expect(list.certificatesConfigured).toBe(false);
    expect(list.domains.map((x) => x.id)).toContain(d.id);

    const checked = await tenancy.verifyCustomDomain(
      { domainId: d.id, idempotencyKey: idem() },
      A.owner,
    );
    expect(checked.status).toBe("pending");
    expect(checked.lastProblem).toBe("txt_missing");
    expect(checked.lastCheckedAt).not.toBeNull();
  });

  it("adding never blocks another academy; only one can verify; isolation holds", async () => {
    // The same academy can't add a hostname twice.
    expect(
      await code(tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner)),
    ).toBe("already_exists");
    // A pending claim proves nothing, so B (perhaps the real owner) can still add it.
    const theirs = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: host },
      B.owner,
    );
    expect(theirs.status).toBe("pending");
    const mine = (await tenancy.customDomains(A.owner)).domains.find((x) => x.hostname === host)!;
    expect((await tenancy.customDomains(B.owner)).domains.map((x) => x.id)).toEqual([theirs.id]);
    // Once B verifies, A's row can never become verified too.
    const orm = await getOrm();
    const setVerified = (who: typeof A) =>
      withTenant(orm, who.owner.authData, (em) =>
        em.execute(
          `UPDATE custom_domains SET status = 'verified', verified_at = now() WHERE hostname = ?`,
          [host],
        ),
      );
    await setVerified(B);
    expect(await code(setVerified(A))).toBe("23505");
    await tenancy.removeCustomDomain({ domainId: theirs.id, idempotencyKey: idem() }, B.owner);
    expect(
      await code(
        tenancy.verifyCustomDomain({ domainId: mine.id, idempotencyKey: idem() }, B.owner),
      ),
    ).toBe("not_found");
    expect(
      await tenancy.removeCustomDomain({ domainId: mine.id, idempotencyKey: idem() }, B.owner),
    ).toEqual({ removed: false });
  });

  it("walks Added → DNS verified → Certificate issued → Live; the host then brands", async () => {
    const live = `${testSlug("live")}.example.test`;
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: live }, A.owner);
    const uuid = fromPublicId("customDomain", d.id);
    const target = "tenants.example.test";
    const dnsOk = fake({
      txt: { [`_academorix.${live}`]: [d.txtValue] },
      cname: { [live]: [target] },
    });
    let ssl = "pending_validation";
    const created: string[] = [];
    const cf: CustomHostnames = {
      create: async (h) => {
        created.push(h);
        return { id: "cf_1", status: "pending", sslStatus: ssl, error: null };
      },
      get: async (id) => ({
        id,
        status: ssl === "active" ? "active" : "pending",
        sslStatus: ssl,
        error: null,
      }),
      remove: async () => {},
    };
    const tenant = { tenantID: A.tenantId };

    expect(await tenantByCustomHost(live)).toBeNull(); // pending: no branding yet
    const first = await refreshDomain(tenant, uuid, { resolver: dnsOk, cloudflare: cf, target });
    expect(created).toEqual([live]);
    expect(first?.after).toMatchObject({ status: "verified", cf_hostname_id: "cf_1" });
    expect(stageOf(first!.after)).toBe("dns_verified");
    expect(await tenantByCustomHost(live.toUpperCase())).toBe(A.tenantId);

    ssl = "active";
    const second = await refreshDomain(tenant, uuid, { resolver: dnsOk, cloudflare: cf, target });
    expect(created).toHaveLength(1); // reuses the Cloudflare hostname
    expect(stageOf(second!.after)).toBe("live");

    // Without Cloudflare configured, a later check keeps what was known.
    const third = await refreshDomain(tenant, uuid, { resolver: dnsOk, cloudflare: null, target });
    expect(stageOf(third!.after)).toBe("live");
    // Another academy can't refresh it.
    expect(
      await refreshDomain({ tenantID: B.tenantId }, uuid, {
        resolver: dnsOk,
        cloudflare: cf,
        target,
      }),
    ).toBeNull();
  });

  it("refuses bad hostnames and callers without settings.tenant.edit; removes", async () => {
    expect(
      await code(
        tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: "x.academorix.com" }, A.owner),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: "elitefc.ae" }, A.owner),
      ),
    ).toBe("invalid_argument");
    expect(
      await code(
        tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: "a.example.test" }, A.coach),
      ),
    ).toBe("permission_denied");
    expect((await tenancy.customDomains(A.coach)).domains).toEqual([]);
    const mine = (await tenancy.customDomains(A.owner)).domains.find((x) => x.hostname === host)!;
    expect(
      await tenancy.removeCustomDomain({ domainId: mine.id, idempotencyKey: idem() }, A.owner),
    ).toEqual({ removed: true });
    expect((await tenancy.customDomains(A.owner)).domains.map((x) => x.hostname)).not.toContain(
      host,
    );
  });
});

describe("custom domains: plan entitlement (row 20.40)", () => {
  it("the refusal rule: Business and Enterprise include it, Starter and Pro need the add-on (ACA-750)", () => {
    expect(ownDomainRefusal("business", false)).toBeNull();
    expect(ownDomainRefusal("enterprise", false)).toBeNull();
    expect(ownDomainRefusal(null, false)).toBeNull();
    expect(ownDomainRefusal("starter", true)).toBeNull();
    expect(ownDomainRefusal("pro", true)).toBeNull();
    for (const plan of ["starter", "pro"]) {
      const e = ownDomainRefusal(plan, false) as {
        code?: string;
        message?: string;
        details?: { fields?: { field: string; message: string }[] };
      } | null;
      expect(e?.code).toBe("failed_precondition");
      expect(e?.message).toBe(
        "Your own domain is an add-on on your plan: add the Own domain add-on to connect one. Business and up include it.",
      );
      expect(e?.details?.fields).toEqual([
        { field: "plan_feature", message: "customDomains" },
        { field: "code", message: "plan_feature_not_included" },
      ]);
    }
  });

  it("a plan without customDomains is refused with the upgrade prompt; the own-domain add-on or Business connects (ACA-750)", async () => {
    const C = await academy("dp");
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, C.owner);
    const host = `portal-${testSlug("dp")}.example.com`;
    const err = await tenancy
      .addCustomDomain({ idempotencyKey: idem(), hostname: host }, C.owner)
      .then(
        () => null,
        (e: { code?: string; details?: { fields?: { field: string; message: string }[] } }) => e,
      );
    expect(err?.code).toBe("failed_precondition");
    expect(err?.details?.fields).toEqual([
      { field: "plan_feature", message: "customDomains" },
      { field: "code", message: "plan_feature_not_included" },
    ]);

    // During the trial (no card on file) only the academorix.com address works (L5).
    await tenancy.setAcademyPlan({ plan: "pro", status: "trialing" }, C.owner);
    const trial = await tenancy
      .addCustomDomain({ idempotencyKey: idem(), hostname: host }, C.owner)
      .then(
        () => null,
        (e: { code?: string; message?: string }) => e,
      );
    expect(trial?.code).toBe("failed_precondition");
    expect(trial?.message).toBe(
      "Your own domain can be connected once you choose a plan. During the free trial your academy uses its academorix.com address.",
    );

    // Pro no longer includes it (owner 15 Nov item 7): refused until the add-on runs.
    await tenancy.setAcademyPlan({ plan: "pro", status: "active" }, C.owner);
    const pro = await tenancy
      .addCustomDomain({ idempotencyKey: idem(), hostname: host }, C.owner)
      .then(
        () => null,
        (e: { code?: string; details?: { fields?: { field: string; message: string }[] } }) => e,
      );
    expect(pro?.code).toBe("failed_precondition");
    expect(pro?.details?.fields?.[0]).toEqual({ field: "plan_feature", message: "customDomains" });

    // The add-on running (here an Ops grant) opens it on Pro, and on Starter.
    await tenancy.startAddOn({ tenantId: C.tenantId, addOn: "own_domain", source: "operator" });
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, C.owner);
    expect(d.status).toBe("pending");
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, C.owner);
    const second = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: `www-${testSlug("dp")}.example.com` },
      C.owner,
    );
    expect(second.status).toBe("pending");

    // Ended, it refuses a NEW domain; the ones already connected stay.
    await tenancy.endAddOn({ tenantId: C.tenantId, addOn: "own_domain" });
    expect(
      await code(
        tenancy.addCustomDomain(
          { idempotencyKey: idem(), hostname: `app-${testSlug("dp")}.example.com` },
          C.owner,
        ),
      ),
    ).toBe("failed_precondition");
    expect((await tenancy.customDomains(C.owner)).domains.map((x) => x.hostname)).toContain(host);

    // Business includes it: no add-on needed.
    const B = await academy("db");
    await tenancy.setAcademyPlan({ plan: "business", status: "active" }, B.owner);
    const biz = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: `portal-${testSlug("db")}.example.com` },
      B.owner,
    );
    expect(biz.status).toBe("pending");
  });
});
