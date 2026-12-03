import { describe, expect, it } from "vitest";

import {
  aligned,
  discoverDmarcRecord,
  evaluateDmarc,
  organizationalDomain,
  parseDmarcRecord,
  type DmarcInput,
  type TxtLookup,
} from "../../modules/ai_consent/functions/channels/dmarc";

/*
 * ACA-3137 (CTO ruling 3 Dec, FIG-88) — DMARC computed in the app over Mail Manager's SPF and DKIM
 * verdicts, with a FAKE resolver (no DNS leaves the test): pass, fail, no record, p=reject, a
 * subdomain sender (organisational-domain fallback, sp), strict vs relaxed alignment, every DKIM
 * d= aligned, and fail closed on a DNS error or a timeout.
 */

/** A fake resolver over a zone: name -> TXT strings; a name mapped to an Error throws it. */
function zone(records: Record<string, string[] | Error | "hang">): {
  lookup: TxtLookup;
  asked: string[];
} {
  const asked: string[] = [];
  return {
    asked,
    lookup: async (name) => {
      asked.push(name);
      const r = records[name];
      if (r === undefined) return null;
      if (r === "hang") return new Promise<never>(() => {});
      if (r instanceof Error) throw r;
      return r;
    },
  };
}

const input = (over: Partial<DmarcInput> = {}): DmarcInput => ({
  fromDomain: "family.example",
  spf: "PASS",
  spfDomain: "family.example",
  dkim: "PASS",
  dkimDomains: ["family.example"],
  ...over,
});

describe("organizationalDomain (vendored public-suffix rules)", () => {
  it("one label under a generic TLD, two under a ccTLD's generic second level", () => {
    expect(organizationalDomain("mail.family.example")).toBe("family.example");
    expect(organizationalDomain("a.b.academorix.com")).toBe("academorix.com");
    expect(organizationalDomain("academorix.com")).toBe("academorix.com");
    expect(organizationalDomain("mail.school.co.uk")).toBe("school.co.uk");
    expect(organizationalDomain("x.club.com.sa")).toBe("club.com.sa");
    expect(organizationalDomain("staff.uni.ac.ae")).toBe("uni.ac.ae");
    expect(organizationalDomain("academy.ae")).toBe("academy.ae");
    expect(organizationalDomain("m.academy.ae")).toBe("academy.ae");
    expect(organizationalDomain("x.y.example.com.bd")).toBe("example.com.bd");
  });

  it("is null for a public suffix itself or a non-domain", () => {
    for (const d of ["com", "co.uk", "com.sa", "ae", "", "not a domain", "-x.com", "a..b.com"])
      expect(organizationalDomain(d)).toBeNull();
  });
});

describe("alignment", () => {
  it("relaxed: the same organisational domain; strict: the exact domain", () => {
    expect(aligned("bounce.family.example", "family.example", "r")).toBe(true);
    expect(aligned("bounce.family.example", "family.example", "s")).toBe(false);
    expect(aligned("FAMILY.example.", "family.example", "s")).toBe(true);
    expect(aligned("other.example", "family.example", "r")).toBe(false);
    // Two registrants under one public suffix never align.
    expect(aligned("attacker.co.uk", "school.co.uk", "r")).toBe(false);
    expect(aligned(null, "family.example", "r")).toBe(false);
  });
});

describe("parseDmarcRecord", () => {
  it("reads p, sp, adkim and aspf with their defaults", () => {
    expect(parseDmarcRecord("v=DMARC1; p=reject")).toEqual({
      p: "reject",
      sp: "reject",
      adkim: "r",
      aspf: "r",
    });
    expect(parseDmarcRecord("v=DMARC1;p=quarantine;sp=none;adkim=s;aspf=s;rua=mailto:x@y")).toEqual(
      { p: "quarantine", sp: "none", adkim: "s", aspf: "s" },
    );
    // No valid p but a report address: p=none (RFC 7489 §6.6.3).
    expect(parseDmarcRecord("v=DMARC1; rua=mailto:r@x.example")?.p).toBe("none");
    expect(parseDmarcRecord("v=DMARC1; p=bogus; adkim=x")).toBeNull();
  });

  it("is null unless v=DMARC1 is the first tag", () => {
    expect(parseDmarcRecord("p=reject; v=DMARC1")).toBeNull();
    expect(parseDmarcRecord("v=spf1 -all")).toBeNull();
    expect(parseDmarcRecord("")).toBeNull();
  });
});

describe("evaluateDmarc", () => {
  it("pass: SPF and DKIM pass aligned with the From domain's record", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=none"] });
    expect(await evaluateDmarc(input(), z.lookup)).toEqual({
      result: "PASS",
      policy: "none",
      aligned: { spf: true, dkim: true },
      recordAt: "domain",
    });
    expect(z.asked).toEqual(["_dmarc.family.example"]);
  });

  it("pass on either one: DKIM alone, or SPF alone", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=reject"] });
    const dkimOnly = await evaluateDmarc(input({ spfDomain: "mailer.esp.example" }), z.lookup);
    expect(dkimOnly).toMatchObject({ result: "PASS", aligned: { spf: false, dkim: true } });
    const spfOnly = await evaluateDmarc(input({ dkimDomains: ["esp.example"] }), z.lookup);
    expect(spfOnly).toMatchObject({ result: "PASS", aligned: { spf: true, dkim: false } });
  });

  it("fail: a passing domain that isn't the From domain's (and no lookup is needed to refuse)", async () => {
    const z = zone({ "_dmarc.victim.example": ["v=DMARC1; p=reject"] });
    const r = await evaluateDmarc(
      input({
        fromDomain: "victim.example",
        spfDomain: "attacker.example",
        dkimDomains: ["attacker.example"],
      }),
      z.lookup,
    );
    expect(r.result).toBe("FAIL");
    expect(z.asked).toEqual([]);
    // Mail Manager's SPF / DKIM not PASS: nothing passes aligned.
    expect((await evaluateDmarc(input({ spf: "FAIL", dkim: "MISSING" }), z.lookup)).result).toBe(
      "FAIL",
    );
  });

  it("p=reject: aligned mail still passes; unaligned under strict fails with policy reject", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=reject; adkim=s; aspf=s"] });
    expect(await evaluateDmarc(input(), z.lookup)).toMatchObject({
      result: "PASS",
      policy: "reject",
    });
    const r = await evaluateDmarc(
      input({ spfDomain: "bounce.family.example", dkimDomains: ["mail.family.example"] }),
      z.lookup,
    );
    expect(r).toEqual({
      result: "FAIL",
      policy: "reject",
      aligned: { spf: false, dkim: false },
      recordAt: "domain",
    });
  });

  it("strict vs relaxed: a subdomain identifier aligns only when relaxed", async () => {
    const sub = input({ spfDomain: "bounce.family.example", dkimDomains: ["mail.family.example"] });
    const relaxed = zone({ "_dmarc.family.example": ["v=DMARC1; p=quarantine"] });
    expect((await evaluateDmarc(sub, relaxed.lookup)).result).toBe("PASS");
    const strictDkim = zone({ "_dmarc.family.example": ["v=DMARC1; p=quarantine; adkim=s"] });
    expect(await evaluateDmarc(sub, strictDkim.lookup)).toMatchObject({
      result: "PASS",
      aligned: { spf: true, dkim: false },
    });
    const strictBoth = zone({
      "_dmarc.family.example": ["v=DMARC1; p=quarantine; adkim=s; aspf=s"],
    });
    expect((await evaluateDmarc(sub, strictBoth.lookup)).result).toBe("FAIL");
  });

  it("a subdomain sender: the organisational domain's record (its sp) applies", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=none; sp=reject"] });
    const r = await evaluateDmarc(
      input({
        fromDomain: "mail.family.example",
        spfDomain: "family.example",
        dkimDomains: ["family.example"],
      }),
      z.lookup,
    );
    expect(r).toEqual({
      result: "PASS",
      policy: "reject",
      aligned: { spf: true, dkim: true },
      recordAt: "organizational",
    });
    expect(z.asked).toEqual(["_dmarc.mail.family.example", "_dmarc.family.example"]);
  });

  it("no record (at the domain or its organisational domain): MISSING, never a pass", async () => {
    const z = zone({});
    expect(
      await evaluateDmarc(input({ fromDomain: "mail.family.example" }), z.lookup),
    ).toMatchObject({ result: "MISSING", policy: null, recordAt: null });
    expect(z.asked).toEqual(["_dmarc.mail.family.example", "_dmarc.family.example"]);
    // Several records, or none that is DMARC1: no record.
    const twice = zone({ "_dmarc.family.example": ["v=DMARC1; p=none", "v=DMARC1; p=reject"] });
    expect((await evaluateDmarc(input(), twice.lookup)).result).toBe("MISSING");
    const other = zone({ "_dmarc.family.example": ["v=spf1 -all", "hello"] });
    expect((await evaluateDmarc(input(), other.lookup)).result).toBe("MISSING");
  });

  it("fails closed on a DNS error or a lookup that never answers (bounded)", async () => {
    const err = zone({ "_dmarc.family.example": new Error("ESERVFAIL") });
    expect(await evaluateDmarc(input(), err.lookup)).toMatchObject({
      result: "PROCESSING_FAILED",
      policy: null,
    });
    const orgErr = zone({ "_dmarc.family.example": new Error("ETIMEOUT") });
    expect(
      (await evaluateDmarc(input({ fromDomain: "mail.family.example" }), orgErr.lookup)).result,
    ).toBe("PROCESSING_FAILED");
    const hang = zone({ "_dmarc.family.example": "hang" });
    const started = Date.now();
    expect((await evaluateDmarc(input(), hang.lookup, 20)).result).toBe("PROCESSING_FAILED");
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("DKIM aligns only when EVERY signature's d= aligns (which one passed isn't known)", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=reject"] });
    const mixed = input({ spfDomain: null, dkimDomains: ["family.example", "attacker.example"] });
    expect((await evaluateDmarc(mixed, z.lookup)).result).toBe("FAIL");
    const unreadable = input({ spfDomain: null, dkimDomains: ["family.example", ""] });
    expect((await evaluateDmarc(unreadable, z.lookup)).result).toBe("FAIL");
    expect(
      (await evaluateDmarc(input({ spfDomain: null, dkimDomains: [] }), z.lookup)).result,
    ).toBe("FAIL");
  });

  it("no From domain or no lookup: MISSING without asking DNS", async () => {
    const z = zone({ "_dmarc.family.example": ["v=DMARC1; p=reject"] });
    expect((await evaluateDmarc(input({ fromDomain: null }), z.lookup)).result).toBe("MISSING");
    expect((await evaluateDmarc(input(), null)).result).toBe("MISSING");
    expect(z.asked).toEqual([]);
  });
});

describe("discoverDmarcRecord", () => {
  it("does not look up the organisational domain twice for an organisational From domain", async () => {
    const z = zone({});
    expect(await discoverDmarcRecord("family.example", z.lookup)).toBeNull();
    expect(z.asked).toEqual(["_dmarc.family.example"]);
  });
});
