import { beforeAll, describe, expect, it } from "vitest";
import { withTenant } from "@academorix/db";
import { tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "../../lib/testing";
import { checkDomain, normaliseHostname, type Resolver } from "./domains";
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
