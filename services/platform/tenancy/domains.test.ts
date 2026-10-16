import { beforeAll, describe, expect, it, vi } from "vitest";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { checkDomain, normaliseHostname, type Resolver } from "./domains";
import { TenantRow } from "./entities";
import { getOrm } from "./orm";
import { setCloudflareFetchForTests } from "./cloudflare-hostnames";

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

  it("refuses bad hostnames and callers without settings.tenant.edit; removes", async () => {
    expect(
      await code(
        tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: "x.academorix.com" }, A.owner),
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

describe("custom domains: Cloudflare TLS integration", () => {
  let A: Awaited<ReturnType<typeof academy>>;
  const host = `${testSlug("portal")}.example.test`;

  beforeAll(async () => {
    A = await academy("dcf");
  });

  it("without Cloudflare configured the state is not_configured after verification", async () => {
    // The default test environment has cloudflareZoneId: "" (not configured).
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner);

    // Mock DNS to pass verification.
    const dns = await import("node:dns");
    const orm = await getOrm();
    vi.spyOn(dns.promises, "resolveTxt").mockResolvedValue([
      [
        `academorix-verify=${
          (
            await withTenant(orm, A.owner.authData, (em) =>
              em.execute<{ verification_token: string }[]>(
                `SELECT verification_token FROM custom_domains WHERE hostname = ?`,
                [host],
              ),
            )
          )[0]!.verification_token
        }`,
      ],
    ]);
    vi.spyOn(dns.promises, "resolveCname").mockResolvedValue(["domains.console.academorix.test"]);

    const verified = await tenancy.verifyCustomDomain(
      { domainId: d.id, idempotencyKey: idem() },
      A.owner,
    );
    expect(verified.status).toBe("verified");
    expect(verified.tls).toBe("not_configured");
    expect(verified.tlsError).toBeNull();

    vi.clearAllMocks();
  });

  it("removing a verified domain succeeds even without Cloudflare (best effort)", async () => {
    // Add and verify a domain without Cloudflare.
    const host2 = `${testSlug("portal")}.example.test`;
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host2 }, A.owner);

    // Verify directly in DB.
    const orm = await getOrm();
    await withTenant(orm, A.owner.authData, (em) =>
      em.execute(
        `UPDATE custom_domains SET status = 'verified', verified_at = now(), tls_status = 'not_configured' WHERE hostname = ?`,
        [host2],
      ),
    );

    expect(
      await tenancy.removeCustomDomain({ domainId: d.id, idempotencyKey: idem() }, A.owner),
    ).toEqual({ removed: true });
  });

  it("another tenant cannot see the tls status or refresh the row (isolation)", async () => {
    const B = await academy("dcf-b");
    const host3 = `${testSlug("portal")}.example.test`;
    const d = await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host3 }, A.owner);

    // Set up as verified with Cloudflare hostname.
    const orm = await getOrm();
    await withTenant(orm, A.owner.authData, (em) =>
      em.execute(
        `UPDATE custom_domains SET status = 'verified', verified_at = now(), cf_hostname_id = 'cf-iso-123', tls_status = 'pending_tls' WHERE hostname = ?`,
        [host3],
      ),
    );

    // B should not see A's domain.
    const bList = await tenancy.customDomains(B.owner);
    expect(bList.domains.map((x) => x.hostname)).not.toContain(host3);

    // B cannot operate on A's domain.
    expect(
      await code(tenancy.verifyCustomDomain({ domainId: d.id, idempotencyKey: idem() }, B.owner)),
    ).toBe("not_found");
    expect(
      await tenancy.removeCustomDomain({ domainId: d.id, idempotencyKey: idem() }, B.owner),
    ).toEqual({ removed: false });
  });
});

describe("custom domains: workspace by host (public lookup)", () => {
  it("answers the slug of a verified hostname only; pending, unknown and our own hosts are not_found", async () => {
    const A = await academy("dwh");
    const host = `${testSlug("lookup")}.example.test`;
    await tenancy.addCustomDomain({ idempotencyKey: idem(), hostname: host }, A.owner);

    // Pending: not found, and nothing leaks.
    expect(await code(tenancy.workspaceByHost({ host }))).toBe("not_found");

    const orm = await getOrm();
    await withTenant(orm, A.owner.authData, (em) =>
      em.execute(
        `UPDATE custom_domains SET status = 'verified', verified_at = now()
          WHERE hostname = ? AND tenant_id = ?::uuid`,
        [host, fromPublicId("tenant", A.tenantId)],
      ),
    );
    const slug = (await withGlobal(orm, (em) => em.findOneOrFail(TenantRow, { id: A.tenantId as never })))
      .slug;
    expect(await tenancy.workspaceByHost({ host })).toEqual({ slug });
    // Case and port are normalised away.
    expect(await tenancy.workspaceByHost({ host: `${host.toUpperCase()}:443` })).toEqual({ slug });

    expect(await code(tenancy.workspaceByHost({ host: "nobody.example.test" }))).toBe("not_found");
    expect(await code(tenancy.workspaceByHost({ host: "console.academorix.com" }))).toBe(
      "not_found",
    );
    expect(await code(tenancy.workspaceByHost({ host: "not a host" }))).toBe("not_found");
  });
});
