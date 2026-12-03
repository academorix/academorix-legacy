import { beforeAll, describe, expect, it, vi } from "vitest";
import { isAuditAction } from "@academorix/audit";
import { fromPublicId, toPublicId, withGlobal, withTenant } from "@academorix/db";
import { iam, identity, notifications, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import type { CustomHostnames } from "../services/cloudflare.service";
import {
  checkLiveDomain,
  decideHealth,
  dueHealthDomains,
  nextHealthDue,
} from "../../domain/actions/domain-health.action";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { customDomainRemoved } from "../../../infra/topics";
import {
  checkDomain,
  DnsLookupUnknown,
  DOMAIN_SELECT,
  healthOf,
  inspectDomain,
  noticeIfLive,
  isApexHostname,
  LIVE_MAIL_RETRY_HOURS,
  liveMailRetryOpen,
  normaliseHostname,
  ownDomainRefusal,
  recordsOf,
  refreshDomain,
  stageOf,
  stepsRecipientAllowed,
  type DomainRow,
  tenantByCustomHost,
  type Resolver,
} from "../actions/domains.action";
import { getOrm } from "../../../database/orm";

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
    // ACA-3137 FLAG 9: every platform suffix, the websites' .site and staging-aws's .online included.
    for (const ours of [
      "falcons.academorix.site",
      "academorix.site",
      "console.academorix.online",
      "falcons.sites.academorix.online",
      "x.academorix.dev",
      "preview.workers.dev",
    ])
      expect(normaliseHostname(ours), ours).toBeNull();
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

describe("custom domains: the steps mail is never a relay", () => {
  it("an address is allowed only when it is on the list, ignoring case and spaces", () => {
    const allowed = ["Owner@Academy.test", "coach@academy.test"];
    expect(stepsRecipientAllowed("owner@academy.test", allowed)).toBe(true);
    expect(stepsRecipientAllowed("  COACH@academy.test ", allowed)).toBe(true);
    expect(stepsRecipientAllowed("someone@else.test", allowed)).toBe(false);
    expect(stepsRecipientAllowed("owner@academy.test.evil.test", allowed)).toBe(false);
    expect(stepsRecipientAllowed("", allowed)).toBe(false);
    expect(stepsRecipientAllowed("owner@academy.test", [])).toBe(false);
  });

  it("an address that belongs to nobody in the academy is refused with a code, nothing is sent", async () => {
    const A = await academy("dm");
    const d = await tenancy.addCustomDomain(
      { idempotencyKey: idem(), hostname: `${testSlug("steps")}.example.test` },
      A.owner,
    );
    let refused: { code?: string; details?: unknown } = {};
    try {
      await tenancy.emailDomainSteps(
        { domainId: d.id, idempotencyKey: idem(), to: "stranger@elsewhere.test" },
        A.owner,
      );
    } catch (e) {
      refused = e as { code?: string; details?: unknown };
    }
    expect(refused.code).toBe("invalid_argument");
    expect(JSON.stringify(refused.details ?? {})).toContain("tenancy_steps_address_not_allowed");
    // The shape check still answers first for text that is not an address.
    expect(
      await code(
        tenancy.emailDomainSteps(
          { domainId: d.id, idempotencyKey: idem(), to: "not-an-address" },
          A.owner,
        ),
      ),
    ).toBe("invalid_argument");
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
    // An operator grant names who made it, as a Platform Operator's usr_ id (add-ons.ts): c2a65f7778
    // "feat(tenancy): the entitlement store, the add-ons an academy has (P21, ACA-764, store)".
    const ops = authAs({ tenantID: null, operator: true, name: "Ops Operator" });
    const grantRefusal = (by?: string) =>
      tenancy
        .startAddOn({
          tenantId: C.tenantId,
          addOn: "own_domain",
          source: "operator",
          ...(by === undefined ? {} : { by }),
        })
        .then(
          () => null,
          (e: { code?: string; details?: { fields?: { field: string; message: string }[] } }) => e,
        );
    // Without a by, the grant is refused with its own code; a name in place of the usr_ id is not an id.
    const noBy = await grantRefusal();
    expect(noBy?.code).toBe("invalid_argument");
    expect(noBy?.details?.fields).toContainEqual({
      field: "code",
      message: "tenancy_unknown_add_on",
    });
    const byName = await grantRefusal("Ops Operator");
    expect(byName?.code).toBe("invalid_argument");
    expect(byName?.details?.fields).toContainEqual({ field: "code", message: "invalid_id" });
    // A refused grant starts nothing: Pro still refuses the domain.
    expect(
      await code(tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, C.owner)),
    ).toBe("failed_precondition");
    await tenancy.startAddOn({
      tenantId: C.tenantId,
      addOn: "own_domain",
      source: "operator",
      by: ops.userID,
    });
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

  it("the own-domain add-on opens it on a plan that does not include it (owner 15 Nov: AED 29 on every plan)", async () => {
    const D = await academy("dq");
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, D.owner);
    const host = `portal-${testSlug("dq")}.example.com`;
    const refused = await tenancy
      .addCustomDomain({ idempotencyKey: idem(), hostname: host }, D.owner)
      .then(
        () => null,
        (e: { code?: string }) => e,
      );
    expect(refused?.code).toBe("failed_precondition");
    await tenancy.startAddOn({ tenantId: D.tenantId, addOn: "own_domain", source: "purchase" });
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, D.owner);
    expect(d.status).toBe("pending");
    // Another academy's add-on never counts: the check reads the caller's own academy.
    const E = await academy("dr");
    await tenancy.setAcademyPlan({ plan: "starter", status: "active" }, E.owner);
    const other = await tenancy
      .addCustomDomain(
        { idempotencyKey: idem(), hostname: `portal-${testSlug("dr")}.example.com` },
        E.owner,
      )
      .then(
        () => null,
        (e: { code?: string }) => e,
      );
    expect(other?.code).toBe("failed_precondition");
  });
});

describe("custom domains: what the check found, health and the watch window", () => {
  it("names the value found at a wrong routing name", async () => {
    const host = "www.horizonsports.example";
    const target = "horizon.domains.academorix.com";
    const txt = { [`_academorix.${host}`]: ["academorix-verify=abc"] };
    expect(
      await inspectDomain(
        host,
        "abc",
        target,
        fake({ txt, cname: { [host]: ["Parking.Registrar.example."] } }),
      ),
    ).toEqual({ problem: "not_routed", foundCname: "parking.registrar.example" });
    expect(await inspectDomain(host, "abc", target, fake({ txt }))).toEqual({
      problem: "not_routed",
      foundCname: null,
    });
    expect(
      await inspectDomain(host, "abc", target, fake({ txt, cname: { [host]: [target] } })),
    ).toEqual({ problem: null, foundCname: null });
  });

  it("decides a day's look: healthy, a first problem with 7 days, still there, past the grace", () => {
    const now = new Date("2026-11-21T02:00:00Z");
    const none = { attention_since: null, grace_until: null };
    expect(decideHealth(none, { problem: null, foundCname: null }, { issued: true }, now)).toEqual({
      kind: "healthy",
    });
    const first = decideHealth(
      none,
      { problem: "not_routed", foundCname: "parking.registrar.example" },
      { issued: true },
      now,
    );
    expect(first).toMatchObject({ kind: "attention_new", problem: "not_routed" });
    expect((first as { graceUntil: Date }).graceUntil.toISOString()).toBe(
      "2026-11-28T02:00:00.000Z",
    );
    const open = {
      attention_since: new Date("2026-11-21T02:00:00Z"),
      grace_until: new Date("2026-11-28T02:00:00Z"),
    };
    expect(
      decideHealth(
        open,
        { problem: null, foundCname: null },
        { issued: false },
        new Date("2026-11-25T02:00:00Z"),
      ),
    ).toMatchObject({ kind: "attention_still", problem: "certificate_failed" });
    expect(
      decideHealth(
        open,
        { problem: "not_routed", foundCname: null },
        { issued: true },
        new Date("2026-11-28T02:00:00Z"),
      ),
    ).toMatchObject({ kind: "demote" });
    // A certificate Cloudflare did not report on is not a failure.
    expect(decideHealth(none, { problem: null, foundCname: null }, { issued: null }, now)).toEqual({
      kind: "healthy",
    });
  });

  it("shows the daily check as the screens say it", () => {
    const live = new Date();
    expect(
      healthOf({
        live_at: null,
        health: "healthy",
        health_checked_at: live,
        health_problem: null,
        health_found: null,
        grace_until: null,
      }),
    ).toBeNull();
    expect(
      healthOf({
        live_at: live,
        health: "healthy",
        health_checked_at: live,
        health_problem: null,
        health_found: null,
        grace_until: null,
      }),
    ).toMatchObject({ status: "healthy", dns: "found", certificate: "valid", opensUntil: null });
    expect(
      healthOf({
        live_at: live,
        health: "attention",
        health_checked_at: live,
        health_problem: "not_routed",
        health_found: "parking.registrar.example",
        grace_until: live,
      }),
    ).toMatchObject({
      status: "attention",
      dns: "changed",
      foundCname: "parking.registrar.example",
    });
  });

  it("a live domain whose record changed is flagged, then goes back to Added after its grace", async () => {
    const A = await academy("hl");
    const host = `${testSlug("hl")}.example.test`;
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner);
    expect(d.createdByName).toBeTruthy();
    expect(d.checkEveryMinutes).toBe(5);
    expect(d.checkingPaused).toBe(false);
    expect(d.isMain).toBe(false);
    const uuid = fromPublicId("customDomain", d.id);
    const target = "tenants.example.test";
    const good = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: [target] },
    });
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const cf: CustomHostnames = {
      create: async () => ({
        id: "cf_h",
        status: "active",
        sslStatus: "active",
        error: null,
        validUntil: "2027-02-10T00:00:00.000Z",
      }),
      get: async (id) => ({
        id,
        status: "active",
        sslStatus: "active",
        error: null,
        validUntil: "2027-02-10T00:00:00.000Z",
      }),
      remove: async () => {},
    };
    const tenant = { tenantID: A.tenantId };
    const live = await refreshDomain(
      tenant,
      uuid,
      { resolver: good, cloudflare: cf, target },
      { manual: true },
    );
    expect(stageOf(live!.after)).toBe("live");
    // Going live puts the domain on the daily sweep's due list (finding 87, migration 62).
    const dueAt = async () =>
      (
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ health_due_at: Date | null }[]>(
            `SELECT health_due_at FROM custom_domain_index WHERE domain_id = ?`,
            [uuid],
          ),
        )
      )[0]?.health_due_at ?? null;
    expect(await dueAt()).not.toBeNull();
    expect(
      (await dueHealthDomains(new Date(Date.now() + 60_000), null, 500)).map(
        (row) => row.domain_id,
      ),
    ).toContain(uuid);
    const view = (await tenancy.customDomains(A.owner)).domains.find((x) => x.hostname === host)!;
    expect(view.certificateValidUntil).toBe("2027-02-10T00:00:00.000Z");
    expect(view.checkingUntil).toBeNull();

    const t0 = new Date("2026-11-21T02:00:00Z");
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: good, cloudflare: cf, target }, t0))?.kind,
    ).toBe("healthy");
    // Looked at: the next look is the start of the next UTC day, so the 02:00 cron meets it once a day.
    expect(new Date((await dueAt())!).toISOString()).toBe("2026-11-22T00:00:00.000Z");
    expect(nextHealthDue(t0).toISOString()).toBe("2026-11-22T00:00:00.000Z");
    expect(
      (await dueHealthDomains(new Date("2026-11-21T23:59:00Z"), null, 500)).map(
        (row) => row.domain_id,
      ),
    ).not.toContain(uuid);
    expect(
      (await dueHealthDomains(new Date("2026-11-22T02:00:00Z"), null, 500)).map(
        (row) => row.domain_id,
      ),
    ).toContain(uuid);
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: cf, target }, t0))?.kind,
    ).toBe("attention_new");
    const flagged = (await tenancy.customDomains(A.owner)).domains.find(
      (x) => x.hostname === host,
    )!;
    expect(flagged.health).toMatchObject({
      status: "attention",
      dns: "changed",
      foundCname: "parking.registrar.example",
      opensUntil: "2026-11-28T02:00:00.000Z",
    });
    expect(
      (
        await checkLiveDomain(
          tenant,
          uuid,
          { resolver: bad, cloudflare: cf, target },
          new Date("2026-11-24T02:00:00Z"),
        )
      )?.kind,
    ).toBe("attention_still");
    // Fixed within the grace: healthy again, nothing remembered.
    expect(
      (
        await checkLiveDomain(
          tenant,
          uuid,
          { resolver: good, cloudflare: cf, target },
          new Date("2026-11-25T02:00:00Z"),
        )
      )?.kind,
    ).toBe("healthy");
    expect(
      (
        await checkLiveDomain(
          tenant,
          uuid,
          { resolver: bad, cloudflare: cf, target },
          new Date("2026-11-26T02:00:00Z"),
        )
      )?.kind,
    ).toBe("attention_new");
    // Still there past the grace: back to Added, the 14-day watch starts again.
    expect(
      (
        await checkLiveDomain(
          tenant,
          uuid,
          { resolver: bad, cloudflare: cf, target },
          new Date("2026-12-04T02:00:00Z"),
        )
      )?.kind,
    ).toBe("demote");
    const demoted = (await tenancy.customDomains(A.owner)).domains.find(
      (x) => x.hostname === host,
    )!;
    expect(demoted).toMatchObject({ stage: "added", status: "pending", health: null });
    // Not live any more: off the due list.
    expect(await dueAt()).toBeNull();
    expect(await tenantByCustomHost(host)).toBeNull();
    const [row] = await withTenant(await getOrm(), tenant, (em) =>
      em.execute<{ watch_until: Date }[]>(`${DOMAIN_SELECT} WHERE id = ?`, [uuid]),
    );
    expect(new Date(row!.watch_until).toISOString()).toBe("2026-12-18T02:00:00.000Z");
  });
});

describe("the daily check is careful (SI11, SI12, SI13, SI16)", () => {
  const target = "tenants.example.test";
  const okCf = (calls: string[]): CustomHostnames => ({
    create: async (h) => {
      calls.push(`create:${h}`);
      return { id: "cf_new", status: "active", sslStatus: "active", error: null, validUntil: null };
    },
    get: async (id) => {
      calls.push(`get:${id}`);
      return id === "cf_known" || id === "cf_new"
        ? { id, status: "active", sslStatus: "active", error: null, validUntil: null }
        : null;
    },
    remove: async () => {},
  });
  // A member who holds settings.tenant.edit now: the attention notice goes to the holders only (SI14).
  const HOLDER = toPublicId("user", "22222222-2222-4222-8222-222222222222");
  async function liveDomain(tag: string) {
    const A = await academy(tag);
    const host = `${testSlug(tag)}.example.test`;
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner);
    const uuid = fromPublicId("customDomain", d.id);
    const good = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: [target] },
    });
    const tenant = { tenantID: A.tenantId };
    const calls: string[] = [];
    await refreshDomain(tenant, uuid, { resolver: good, cloudflare: okCf(calls), target });
    return { A, host, d, uuid, good, tenant };
  }
  const rowOf = async (tenant: { tenantID: string }, uuid: string) =>
    (
      await withTenant(await getOrm(), tenant, (em) =>
        em.execute<Record<string, unknown>[]>(`${DOMAIN_SELECT} WHERE id = ?`, [uuid]),
      )
    )[0]!;

  it("a resolver failure is unknown: nothing is written, nobody is told, the domain stays due (SI13)", async () => {
    const { tenant, uuid, host, good } = await liveDomain("hu");
    const broken: Resolver = {
      txt: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      cname: async () => [],
      addresses: async () => [],
    };
    const before = await rowOf(tenant, uuid);
    const cf = okCf([]);
    expect(
      await checkLiveDomain(tenant, uuid, { resolver: broken, cloudflare: cf, target }),
    ).toEqual({
      kind: "unknown",
    });
    // A manual check meeting the same failure answers the row as it was and changes nothing.
    const r = await refreshDomain(tenant, uuid, { resolver: broken, cloudflare: cf, target });
    expect(r!.after).toEqual(r!.before);
    const after = await rowOf(tenant, uuid);
    expect(after.health).toBe(before.health);
    expect(after.attention_since).toBeNull();
    expect(after.status).toBe("verified");
    // The next look, with the resolver back, finds it healthy as before.
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: good, cloudflare: cf, target }))?.kind,
    ).toBe("healthy");
    expect(host).toBeTruthy();
  });

  it("a name that can never be looked up is flagged after three days in a row, and one answer clears the run (F71)", async () => {
    const { tenant, uuid, good } = await liveDomain("hf");
    const broken: Resolver = {
      txt: async () => {
        throw new DnsLookupUnknown("ESERVFAIL");
      },
      cname: async () => [],
      addresses: async () => [],
    };
    const deps = { resolver: broken, cloudflare: okCf([]), target };
    const day = (n: number) => new Date(Date.UTC(2026, 10, 20 + n, 2, 0, 0));
    // Days 0 to 2: unknown, the run begins on day 0, nothing is flagged, tomorrow is due.
    for (const n of [0, 1, 2])
      expect((await checkLiveDomain(tenant, uuid, deps, day(n)))?.kind).toBe("unknown");
    const mid = await rowOf(tenant, uuid);
    expect(new Date(mid.health_unknown_since as Date).toISOString()).toBe(day(0).toISOString());
    expect(mid.attention_since).toBeNull();
    // Day 3: three days in a row: flagged like any routing problem (notice and grace start).
    const flagged = await checkLiveDomain(tenant, uuid, deps, day(3));
    expect(flagged).toMatchObject({ kind: "attention_new", problem: "not_routed" });
    const after = await rowOf(tenant, uuid);
    expect(after.health).toBe("attention");
    expect(after.attention_since).not.toBeNull();
    expect(after.health_unknown_since).toBeNull();
    // A look that gets an answer clears a run in progress.
    const { tenant: t2, uuid: u2, good: g2 } = await liveDomain("hf2");
    await checkLiveDomain(t2, u2, deps, day(0));
    expect((await rowOf(t2, u2)).health_unknown_since).not.toBeNull();
    await checkLiveDomain(t2, u2, { ...deps, resolver: g2 }, day(1));
    expect((await rowOf(t2, u2)).health_unknown_since).toBeNull();
    expect(good).toBeTruthy();
  });

  it("the sessions are ended inside the demotion's own transaction, after the write: nothing is ended for a demotion that did not happen (follow-ups 51 56)", async () => {
    const { tenant, uuid, host, d } = await liveDomain("hq");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const deps = { resolver: bad, cloudflare: okCf([]), target };
    expect(
      (await checkLiveDomain(tenant, uuid, deps, new Date("2026-12-01T02:00:00Z")))?.kind,
    ).toBe("attention_new");
    // When the event goes out the demotion UPDATE is already written and uncommitted: its row lock is
    // still held. Ended before the write (the old order) the row is free here and the probe succeeds.
    let lockedWhenPublished: boolean | null = null;
    const publish = vi.spyOn(customDomainRemoved, "publish").mockImplementationOnce(async () => {
      lockedWhenPublished = await withTenant(await getOrm(), tenant, (em) =>
        em.execute(`SELECT 1 FROM custom_domains WHERE id = ? FOR UPDATE NOWAIT`, [uuid]),
      ).then(
        () => false,
        () => true,
      );
      return "" as never;
    });
    try {
      expect(
        (await checkLiveDomain(tenant, uuid, deps, new Date("2026-12-09T02:00:00Z")))?.kind,
      ).toBe("demote");
      expect(publish).toHaveBeenCalledTimes(1);
      expect(lockedWhenPublished).toBe(true);
      expect((await rowOf(tenant, uuid)).status).toBe("pending");
    } finally {
      publish.mockRestore();
    }
  });

  it("a console domain is not demoted when its sessions cannot be ended; tomorrow tries both again (follow-ups 51 56)", async () => {
    const { tenant, uuid, host, d } = await liveDomain("hr");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const deps = { resolver: bad, cloudflare: okCf([]), target };
    const t0 = new Date("2026-12-01T02:00:00Z");
    const t1 = new Date("2026-12-09T02:00:00Z");
    expect((await checkLiveDomain(tenant, uuid, deps, t0))?.kind).toBe("attention_new");
    const publish = vi
      .spyOn(customDomainRemoved, "publish")
      .mockRejectedValueOnce(new Error("down"));
    try {
      await expect(checkLiveDomain(tenant, uuid, deps, t1)).rejects.toThrow("down");
      // The demotion rolled back with the failed event: the host still serves, keeps its grace days,
      // and is still a live domain, due again, for the next look.
      const kept = await rowOf(tenant, uuid);
      expect(kept.status).toBe("verified");
      expect(kept.live_at).not.toBeNull();
      expect(kept.attention_since).not.toBeNull();
      expect(
        await withGlobal(await getOrm(), (em) =>
          em.execute<{ health_due_at: Date | null }[]>(
            `SELECT health_due_at FROM custom_domain_index WHERE domain_id = ?`,
            [uuid],
          ),
        ),
      ).toEqual([{ health_due_at: expect.anything() }]);
      expect((await checkLiveDomain(tenant, uuid, deps, t1))?.kind).toBe("demote");
      expect((await rowOf(tenant, uuid)).status).toBe("pending");
    } finally {
      publish.mockRestore();
    }
  });

  it("an unreadable certificate is unknown: it clears no open problem and stores nothing (follow-up 52)", async () => {
    const { tenant, uuid, host, d, good } = await liveDomain("hu2");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const t0 = new Date("2026-12-01T02:00:00Z");
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: okCf([]), target }, t0))
        ?.kind,
    ).toBe("attention_new");
    // DNS is right again but Cloudflare cannot be read (an error): unknown, the problem stays open.
    const broken: CustomHostnames = {
      create: async () => {
        throw new Error("cloudflare down");
      },
      get: async () => {
        throw new Error("cloudflare down");
      },
      remove: async () => {},
    };
    const t1 = new Date("2026-12-02T02:00:00Z");
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: good, cloudflare: broken, target }, t1))
        ?.kind,
    ).toBe("unknown");
    const row = await rowOf(tenant, uuid);
    expect(row.attention_since).not.toBeNull();
    expect(row.health).toBe("attention");
    // Cloudflare answers again: now it is healthy and the problem clears.
    expect(
      (await checkLiveDomain(tenant, uuid, { resolver: good, cloudflare: okCf([]), target }, t1))
        ?.kind,
    ).toBe("healthy");
  });

  it("a notice that reached nobody is sent again on the next look (follow-up 53)", async () => {
    const { tenant, uuid, host, d } = await liveDomain("hn");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const deps = { resolver: bad, cloudflare: okCf([]), target };
    const send = vi
      .spyOn(notifications, "sendTransactionalEmail")
      .mockRejectedValue(new Error("mail down"));
    // A holder of settings.tenant.edit has an address to write to (follow-ups 54 and 57).
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockResolvedValue({ holders: [{ userId: HOLDER, role: "owner" }] });
    const directory = vi.spyOn(identity, "userDirectory").mockImplementation(
      async (req) =>
        ({
          users: req.userIds.map((userId) => ({
            userId,
            email: "owner@academy.example",
            name: "O",
          })),
        }) as never,
    );
    try {
      const t0 = new Date("2026-12-01T02:00:00Z");
      expect((await checkLiveDomain(tenant, uuid, deps, t0))?.kind).toBe("attention_new");
      expect(send).toHaveBeenCalled();
      // Nobody was told: the record says so, and the grace days still run from the first day.
      const first = await rowOf(tenant, uuid);
      expect(first.attention_notified_at).toBeNull();
      expect(first.attention_since).not.toBeNull();
      // The mail works again: the next look sends it, and records it.
      send.mockReset();
      send.mockResolvedValue({ status: "sent" } as never);
      const t1 = new Date("2026-12-02T02:00:00Z");
      expect((await checkLiveDomain(tenant, uuid, deps, t1))?.kind).toBe("attention_still");
      expect(send).toHaveBeenCalled();
      expect((await rowOf(tenant, uuid)).attention_notified_at).not.toBeNull();
      // And once it went, a later look does not send it again.
      send.mockClear();
      await checkLiveDomain(tenant, uuid, deps, new Date("2026-12-03T02:00:00Z"));
      expect(send).not.toHaveBeenCalled();
    } finally {
      send.mockRestore();
      directory.mockRestore();
      holders.mockRestore();
    }
  });

  it("the attention notice goes to the holders of settings.tenant.edit only, never to a creator who lost it (follow-ups 54 and 57)", async () => {
    const { tenant, uuid, host, d } = await liveDomain("hr");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const asked: string[][] = [];
    const directory = vi.spyOn(identity, "userDirectory").mockImplementation(async (req) => {
      asked.push([...req.userIds]);
      return {
        users: req.userIds.map((userId) => ({
          userId,
          email: "holder@academy.example",
          name: "H",
        })),
      } as never;
    });
    const send = vi
      .spyOn(notifications, "sendTransactionalEmail")
      .mockResolvedValue({ status: "sent" } as never);
    // Nobody holds the right any more (the member who added the domain left): nobody is mailed, and the
    // domain is not marked as notified, so the next look tries again.
    const holders = vi.spyOn(iam, "permissionHolders").mockResolvedValue({ holders: [] });
    try {
      const t0 = new Date("2026-12-01T02:00:00Z");
      expect(
        (await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: okCf([]), target }, t0))
          ?.kind,
      ).toBe("attention_new");
      expect(asked).toEqual([]);
      expect(send).not.toHaveBeenCalled();
      expect((await rowOf(tenant, uuid)).attention_notified_at).toBeNull();
      // A member who holds it now is the one told, and only them.
      holders.mockResolvedValue({ holders: [{ userId: HOLDER, role: "admin" }] });
      const t1 = new Date("2026-12-02T02:00:00Z");
      expect(
        (await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: okCf([]), target }, t1))
          ?.kind,
      ).toBe("attention_still");
      expect(asked).toEqual([[HOLDER]]);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await rowOf(tenant, uuid)).attention_notified_at).not.toBeNull();
    } finally {
      send.mockRestore();
      directory.mockRestore();
      holders.mockRestore();
    }
  });

  it("a domain is marked as notified only after a notice reached an address, never before the send (lead 19 Nov)", async () => {
    const { tenant, uuid, host, d } = await liveDomain("hm");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const deps = { resolver: bad, cloudflare: okCf([]), target };
    const holders = vi
      .spyOn(iam, "permissionHolders")
      .mockResolvedValue({ holders: [{ userId: HOLDER, role: "owner" }] });
    const directory = vi.spyOn(identity, "userDirectory").mockImplementation(
      async (req) =>
        ({
          users: req.userIds.map((userId) => ({
            userId,
            email: "owner@academy.example",
            name: "O",
          })),
        }) as never,
    );
    // What the record says at the moment the mail is being sent: a stamp written before the send
    // would read as notified here, and would stay so if the run stopped before the mail went.
    const seen: unknown[] = [];
    const send = vi.spyOn(notifications, "sendTransactionalEmail").mockImplementation((async () => {
      seen.push((await rowOf(tenant, uuid)).attention_notified_at);
      return { status: "sent" };
    }) as never);
    try {
      const t0 = new Date("2026-12-01T02:00:00Z");
      expect((await checkLiveDomain(tenant, uuid, deps, t0))?.kind).toBe("attention_new");
      expect(seen).toEqual([null]);
      expect((await rowOf(tenant, uuid)).attention_notified_at).not.toBeNull();
      // A mail the provider refused (a status other than sent) marks nothing either.
      const second = await liveDomain("hm2");
      const bad2 = fake({
        txt: { [`_academorix.${second.host}`]: [second.d.txtValue] },
        cname: { [second.host]: ["parking.registrar.example"] },
      });
      send.mockReset();
      send.mockResolvedValue({ status: "bounced" } as never);
      expect(
        (
          await checkLiveDomain(
            second.tenant,
            second.uuid,
            { resolver: bad2, cloudflare: okCf([]), target },
            t0,
          )
        )?.kind,
      ).toBe("attention_new");
      expect((await rowOf(second.tenant, second.uuid)).attention_notified_at).toBeNull();
    } finally {
      send.mockRestore();
      directory.mockRestore();
      holders.mockRestore();
    }
  });

  it("the live mail stamps live_notified_at only once an address was written to, and is tried again otherwise", async () => {
    const { tenant, uuid } = await liveDomain("hl");
    const directory = vi.spyOn(identity, "userDirectory").mockImplementation(
      async (req) =>
        ({
          users: req.userIds.map((userId) => ({
            userId,
            email: "owner@academy.example",
            name: "O",
          })),
        }) as never,
    );
    const send = vi
      .spyOn(notifications, "sendTransactionalEmail")
      .mockRejectedValue(new Error("mail down"));
    const asker = toPublicId("user", "11111111-1111-4111-8111-111111111111");
    const read = async () => (await rowOf(tenant, uuid)) as unknown as DomainRow;
    try {
      expect((await read()).live_at).not.toBeNull();
      // The mail failed: nobody was told, so the domain is not marked as notified.
      await noticeIfLive(tenant, await read(), target, asker);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await read()).live_notified_at).toBeNull();
      // A refusal by the provider (a status other than sent) marks nothing either.
      send.mockReset();
      send.mockResolvedValue({ status: "bounced" } as never);
      await noticeIfLive(tenant, await read(), target, asker);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await read()).live_notified_at).toBeNull();
      // No address to write to (the directory knows nobody): still nothing is marked.
      send.mockReset();
      directory.mockResolvedValueOnce({ users: [] } as never);
      await noticeIfLive(tenant, await read(), target, asker);
      expect(send).not.toHaveBeenCalled();
      expect((await read()).live_notified_at).toBeNull();
      // The next try reaches an address: now it is marked, and a later one does not send again.
      send.mockResolvedValue({ status: "sent" } as never);
      await noticeIfLive(tenant, await read(), target, asker);
      expect(send).toHaveBeenCalledTimes(1);
      expect((await read()).live_notified_at).not.toBeNull();
      await noticeIfLive(tenant, await read(), target, asker);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      send.mockRestore();
      directory.mockRestore();
    }
  });

  it("the sweep retries an unsent live mail only for LIVE_MAIL_RETRY_HOURS after the domain went live", () => {
    const liveAt = new Date("2031-05-01T10:00:00Z");
    const at = (hours: number) => new Date(liveAt.getTime() + hours * 3_600_000);
    expect(liveMailRetryOpen(liveAt, at(0))).toBe(true);
    expect(liveMailRetryOpen(liveAt, at(LIVE_MAIL_RETRY_HOURS - 0.01))).toBe(true);
    expect(liveMailRetryOpen(liveAt, at(LIVE_MAIL_RETRY_HOURS))).toBe(false);
    // The 14-day watch window is far longer than the retry: day 5 is past it.
    expect(liveMailRetryOpen(liveAt.toISOString(), at(5 * 24))).toBe(false);
  });

  it("the daily check only reads from Cloudflare: never creates, and skips it when DNS is wrong (SI12)", async () => {
    const { tenant, uuid, host, d, good } = await liveDomain("hc");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    // DNS wrong: Cloudflare is not asked at all.
    const calls: string[] = [];
    await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: okCf(calls), target });
    expect(calls).toEqual([]);
    // DNS fine but Cloudflare no longer holds the hostname: nothing is ordered, the id is kept.
    await withTenant(await getOrm(), tenant, (em) =>
      em.execute(`UPDATE custom_domains SET cf_hostname_id = 'cf_gone' WHERE id = ?`, [uuid]),
    );
    const calls2: string[] = [];
    await checkLiveDomain(tenant, uuid, { resolver: good, cloudflare: okCf(calls2), target });
    expect(calls2).toEqual(["get:cf_gone"]);
    expect((await rowOf(tenant, uuid)).cf_hostname_id).toBe("cf_gone");
  });

  it("a console domain taken out of service ends the sessions on its host, and a domain that goes back to pending forgets its grace (SI11, SI16)", async () => {
    const { tenant, uuid, host, d, good } = await liveDomain("hs");
    const bad = fake({
      txt: { [`_academorix.${host}`]: [d.txtValue] },
      cname: { [host]: ["parking.registrar.example"] },
    });
    const publish = vi.spyOn(customDomainRemoved, "publish");
    const audit = vi.spyOn(auditRecorded, "publish");
    try {
      const t0 = new Date("2026-12-01T02:00:00Z");
      const cf = okCf([]);
      expect(
        (await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: cf, target }, t0))?.kind,
      ).toBe("attention_new");
      expect(publish).not.toHaveBeenCalled();
      expect(
        (
          await checkLiveDomain(
            tenant,
            uuid,
            { resolver: bad, cloudflare: cf, target },
            new Date("2026-12-09T02:00:00Z"),
          )
        )?.kind,
      ).toBe("demote");
      expect(publish).toHaveBeenCalledTimes(1);
      expect(publish.mock.calls[0]![0]).toMatchObject({ tenantId: A_ID(tenant), hostname: host });
      // The takedown leaves an audit line (id, host, reason word; follow-up 55).
      const takedown = audit.mock.calls
        .map((c) => c[0])
        .filter((m) => m.action === "custom_domain.taken_out_of_service");
      expect(takedown).toHaveLength(1);
      // The audit service seals only actions it knows (it throws on any other and the event is lost),
      // so the published action must be in the catalogue; the line is the domain's own.
      expect(isAuditAction(takedown[0]!.action)).toBe(true);
      expect(takedown[0]!.target).toMatchObject({
        type: "custom_domain",
        id: toPublicId("customDomain", uuid),
        label: host,
      });
      // The owner's Check now brings it back; going pending again (DNS wrong) clears any grace.
      await refreshDomain(
        tenant,
        uuid,
        { resolver: good, cloudflare: cf, target },
        { manual: true },
      );
      await checkLiveDomain(tenant, uuid, { resolver: bad, cloudflare: cf, target }, t0);
      const flagged = await rowOf(tenant, uuid);
      expect(flagged.attention_since).not.toBeNull();
      await refreshDomain(
        tenant,
        uuid,
        { resolver: bad, cloudflare: cf, target },
        { manual: true },
      );
      const pending = await rowOf(tenant, uuid);
      expect(pending).toMatchObject({
        status: "pending",
        attention_since: null,
        grace_until: null,
      });
      // A check that takes a verified console domain back to pending ends the sessions too.
      expect(publish).toHaveBeenCalledTimes(2);
    } finally {
      publish.mockRestore();
      audit.mockRestore();
    }
  });
});

const A_ID = (tenant: { tenantID: string }) => tenant.tenantID;

describe("the daily health sweep reads only the due domains, in pages with a cursor", () => {
  it("returns due rows in (due time, id) order, pages past the cursor, skips rows not due or not live", async () => {
    const { randomUUID } = await import("node:crypto");
    const T = await academy("hp");
    const tenantUuid = fromPublicId("tenant", T.tenantId);
    const base = new Date("2031-03-01T00:00:00Z");
    const ids: string[] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()].sort();
    // ids[0..2] are due at the same instant (the id breaks the tie); ids[3] is not due yet.
    const dueTimes = [base, base, base, new Date("2031-03-02T00:00:00Z")];
    const orm = await getOrm();
    await withGlobal(orm, async (em) => {
      for (const [i, id] of ids.entries())
        await em.execute(
          `INSERT INTO custom_domain_index (domain_id, tenant_id, hostname, health_due_at)
           VALUES (?, ?, ?, ?)`,
          [id, tenantUuid, `due-${i}-${id.slice(0, 8)}.example.test`, dueTimes[i]],
        );
    });
    try {
      const now = new Date("2031-03-01T12:00:00Z");
      const mine = (rows: { domain_id: string }[]) => rows.map((r) => r.domain_id);
      const page1 = await dueHealthDomains(now, null, 2);
      expect(page1.length).toBeLessThanOrEqual(2);
      const all = await dueHealthDomains(now, null, 500);
      expect(mine(all).filter((x) => ids.includes(x))).toEqual(ids.slice(0, 3));
      expect(mine(all)).not.toContain(ids[3]);
      // Walk the whole list in pages of two: every row once, no row twice.
      const seen: string[] = [];
      let cursor: { dueAt: Date; domainId: string } | null = null;
      for (let guard = 0; guard < 1000; guard++) {
        const page: { domain_id: string; health_due_at: Date }[] = await dueHealthDomains(
          now,
          cursor,
          2,
        );
        if (!page.length) break;
        seen.push(...mine(page));
        const last = page[page.length - 1]!;
        cursor = { dueAt: new Date(last.health_due_at), domainId: last.domain_id };
      }
      // Only this test's own rows are judged: another test's live domain may sit on the list with a
      // microsecond due time, which a JS Date cursor cannot carry (the row would show on two pages).
      expect(seen.filter((x) => ids.includes(x))).toEqual(ids.slice(0, 3));
    } finally {
      await withGlobal(orm, (em) =>
        em.execute(`DELETE FROM custom_domain_index WHERE tenant_id = ?`, [tenantUuid]),
      );
    }
  });
});
