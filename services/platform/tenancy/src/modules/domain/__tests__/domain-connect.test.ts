import { existsSync, readFileSync } from "node:fs";
import { toPublicId, uuidv7 } from "@academorix/db";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { tenancy } from "~encore/clients";

import { authAs, grant, testSlug } from "#lib/testing";
import {
  allowListOf,
  applyUrlFor,
  discoverDomainConnect,
  providerHostOf,
  splitHost,
  type DomainConnectDeps,
} from "../actions/domain-connect.action";
import { recordsOf, txtValueOf, type Resolver } from "../../tenancy/actions/domains.action";
import { getOrm } from "../../../database/orm";

/*
 * Domain Connect offer (E15): discovery through an injected resolver and fetcher (no network),
 * the empty allow-list default, the apply URL, the template file, and who may ask.
 */

const PROVIDER = "domainconnect.api.dns-example.com";
const SETTINGS = {
  providerName: "Example DNS",
  urlSyncUX: "https://dcc.dns-example.com",
  urlAPI: `https://${PROVIDER}`,
};

const deps = (over: Partial<DomainConnectDeps> & { txt?: Record<string, string[]> } = {}) => {
  const calls: string[] = [];
  const resolver: Resolver = {
    txt: async (n) => over.txt?.[n] ?? [],
    cname: async () => [],
    addresses: async () => [],
  };
  const d: DomainConnectDeps = {
    resolver,
    allowList: [PROVIDER],
    fetchJson: async (u) => {
      calls.push(u);
      return SETTINGS;
    },
    ...over,
  };
  return { d, calls };
};
const TXT = { "_domainconnect.elitefc.ae": [PROVIDER] };

describe("domain connect: discovery", () => {
  it("offers nothing, and calls nobody, while the allow-list is empty (the default)", async () => {
    const { d, calls } = deps({ txt: TXT, allowList: [] });
    const r = await discoverDomainConnect("portal.elitefc.ae", "tok", "t.example", d);
    expect(r).toEqual({ offered: false, providerName: null, applyUrl: null });
    expect(calls).toEqual([]);
  });

  it("builds the unsigned apply URL for an allowed provider", async () => {
    const { d, calls } = deps({ txt: TXT });
    const r = await discoverDomainConnect("Portal.EliteFC.ae", "tok123", "edge.example", d);
    expect(calls).toEqual([`https://${PROVIDER}/v2/elitefc.ae/settings`]);
    expect(r.offered).toBe(true);
    expect(r.providerName).toBe("Example DNS");
    const u = new URL(r.applyUrl!);
    expect(u.origin).toBe("https://dcc.dns-example.com");
    expect(u.pathname).toBe(
      "/v2/domainTemplates/providers/academorix.com/services/custom-domain/apply",
    );
    expect(Object.fromEntries(u.searchParams)).toEqual({
      domain: "elitefc.ae",
      host: "portal",
      txtValue: "academorix-verify=tok123",
      target: "edge.example",
    });
  });

  it("offers nothing for a provider that is not allowed, or has no record", async () => {
    const other = { "_domainconnect.elitefc.ae": ["domainconnect.api.other.com"] };
    expect(
      (await discoverDomainConnect("portal.elitefc.ae", "t", "x.example", deps({ txt: other }).d))
        .offered,
    ).toBe(false);
    expect(
      (await discoverDomainConnect("portal.elitefc.ae", "t", "x.example", deps().d)).offered,
    ).toBe(false);
  });

  it("refuses a provider whose sign-in page is off its own domain, or not https", async () => {
    for (const urlSyncUX of ["https://evil.example.net", "http://dcc.dns-example.com", "nope"]) {
      const { d } = deps({ txt: TXT, fetchJson: async () => ({ ...SETTINGS, urlSyncUX }) });
      expect((await discoverDomainConnect("portal.elitefc.ae", "t", "x", d)).offered).toBe(false);
    }
    const { d } = deps({ txt: TXT, fetchJson: async () => null });
    expect((await discoverDomainConnect("portal.elitefc.ae", "t", "x", d)).offered).toBe(false);
  });

  it("keeps the manual records when the lookup throws", async () => {
    const { d } = deps({
      resolver: {
        txt: async () => {
          throw new Error("boom");
        },
        cname: async () => [],
        addresses: async () => [],
      },
    });
    expect((await discoverDomainConnect("portal.elitefc.ae", "t", "x", d)).offered).toBe(false);
  });
});

describe("domain connect: pure helpers", () => {
  it("splits a hostname and refuses an apex or a name we don't accept", () => {
    expect(splitHost("a.b.elitefc.ae")).toEqual({ domain: "elitefc.ae", host: "a.b" });
    expect(splitHost("elitefc.ae")).toBeNull();
    expect(splitHost("x.academorix.com")).toBeNull();
  });

  it("reads a provider host only from a bare host name", () => {
    expect(providerHostOf(" Domainconnect.API.x.com ")).toBe("domainconnect.api.x.com");
    for (const bad of ["https://x.com", "x.com/path", "x", "a b.com", ""])
      expect(providerHostOf(bad)).toBeNull();
  });

  it("allows only well-formed hosts from the setting value", () => {
    expect(allowListOf(["a.example.com", "Bad Host", 4])).toEqual(["a.example.com"]);
    expect(allowListOf("a.example.com")).toEqual([]);
    expect(allowListOf(undefined)).toEqual([]);
  });

  it("keeps the template file in step with the records we ask for", () => {
    const tpl = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          "../../../../../../../apps/academorix/docs/src/internal/domain-connect/academorix.com.custom-domain.json",
        ),
        "utf8",
      ),
    ) as {
      providerId: string;
      serviceId: string;
      version: number;
      logoUrl: string;
      hostRequired: boolean;
      syncBlock: boolean;
      records: { type: string; host: string; ttl: number; data?: string; pointsTo?: string }[];
    };
    expect(tpl.providerId).toBe("academorix.com");
    expect(tpl.serviceId).toBe("custom-domain");
    // Domain Connect template shape: the fields a provider's review needs, and only the
    // variables the apply URL sends.
    expect(tpl.version).toBe(1);
    expect(tpl.hostRequired).toBe(true);
    expect(tpl.syncBlock).toBe(false);
    for (const r of tpl.records) expect(Number.isInteger(r.ttl)).toBe(true);
    const used = new Set(
      tpl.records.flatMap((r) =>
        [r.data, r.pointsTo].flatMap((v) => [...(v ?? "").matchAll(/%(\w+)%/g)].map((m) => m[1])),
      ),
    );
    expect([...used].sort()).toEqual(["target", "txtValue"]);
    // The logo a provider shows is a file the public site serves (it answered 404 before).
    const logo = new URL(tpl.logoUrl);
    expect(logo.origin).toBe("https://academorix.com");
    expect(
      existsSync(
        resolve(
          __dirname,
          "../../../../../../../apps/academorix/landing/public",
          `.${logo.pathname}`,
        ),
      ),
    ).toBe(true);
    const asked = recordsOf(
      {
        hostname: "portal.elitefc.ae",
        verification_token: "T",
        status: "pending",
        last_problem: null,
      },
      "target.example",
    );
    const txt = tpl.records.find((r) => r.type === "TXT")!;
    const cname = tpl.records.find((r) => r.type === "CNAME")!;
    // With host=portal, template host `_academorix` is `_academorix.portal.<domain>`.
    expect(asked[0]!.name).toBe(`${txt.host}.portal.elitefc.ae`);
    expect(txt.data).toBe("%txtValue%");
    expect(cname.host).toBe("@");
    expect(cname.pointsTo).toBe("%target%");
    expect(
      applyUrlFor({
        syncUx: "https://p.example",
        domain: "d.ae",
        host: "h",
        txtValue: txtValueOf("T"),
        target: "t",
      }),
    ).toContain("academorix-verify%3DT");
  });
});

describe("domain connect: the endpoint", () => {
  it("answers not_found for a domain this academy does not hold, and refuses non-managers", async () => {
    await getOrm(); // applies the service migrations before the first provisioning
    const t = await tenancy.provisionTenant({
      accountId: null,
      accountName: "dc group",
      slug: testSlug("dconn"),
      name: "dc academy",
      businessType: "academy",
      brandColor: "#123456",
      reportingCurrency: "AED",
      sports: [],
      flags: {},
      scopeConfig: { enabled: ["academy", "team"] },
    });
    const owner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
    const coach = authAs({ tenantID: t.tenantId, grants: [grant("coach", t.rootPath)] });
    const code = async (p: Promise<unknown>) => {
      try {
        await p;
        return "ok";
      } catch (e) {
        return (e as { code?: string }).code ?? String(e);
      }
    };
    expect(
      await code(
        tenancy.domainConnectOffer(
          { domainId: toPublicId("customDomain", uuidv7()) },
          { authData: owner },
        ),
      ),
    ).toBe("not_found");
    expect(
      await code(
        tenancy.domainConnectOffer(
          { domainId: toPublicId("customDomain", uuidv7()) },
          { authData: coach },
        ),
      ),
    ).toBe("permission_denied");
  });
});
