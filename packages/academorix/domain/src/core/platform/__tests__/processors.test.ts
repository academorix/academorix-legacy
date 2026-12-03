import { describe, expect, it } from "vitest";

import { DATA_REGION_REGISTRY, type ProcessorKey } from "../data-regions";
import {
  NOT_PROCESSORS,
  PROCESSOR_CATALOGUE,
  processorCatalogueProblems,
  processorEntry,
  processorGroup,
  processorGroups,
  PROCESSOR_CATALOGUE_AS_OF,
  residencyList,
} from "../processors";

/* The processor catalogue is the single source of the Data residency page and /trust. */

const uae = DATA_REGION_REGISTRY.find((r) => r.id === "uae")!;

describe("the processor catalogue", () => {
  it("has no problem: unique camelCase keys, every field filled, no Intercom, no Better Stack", () => {
    expect(processorCatalogueProblems(PROCESSOR_CATALOGUE)).toEqual([]);
    expect(processorCatalogueProblems([...PROCESSOR_CATALOGUE, PROCESSOR_CATALOGUE[0]!])).toContain(
      `duplicate key ${PROCESSOR_CATALOGUE[0]!.key}`,
    );
    const intercom = { ...PROCESSOR_CATALOGUE[0]!, key: "intercom", name: "Intercom" };
    expect(processorCatalogueProblems([intercom]).join()).toMatch(/not processors of ours/);
    const status = { ...PROCESSOR_CATALOGUE[0]!, key: "betterStack", name: "Better Stack" };
    expect(processorCatalogueProblems([status]).join()).toMatch(/not processors of ours/);
  });

  it("lists every ADR 0046 processor policy exactly once, and never contradicts the region policy", () => {
    const keys = Object.keys(uae.processors) as ProcessorKey[];
    const wrong: string[] = [];
    for (const key of keys) {
      const rows = PROCESSOR_CATALOGUE.filter((p) => p.regionKey === key);
      if (rows.length !== 1) {
        wrong.push(`${key}: ${rows.length} rows`);
        continue;
      }
      const row = rows[0]!;
      const policy = uae.processors[key];
      // a policy that turns it off never shows as in use (a row may still be off under a policy that allows it: twilio, didit)
      if (policy.use === "off" && (row.status === "live" || row.status === "behind_consent"))
        wrong.push(`${key}: the policy is off but the row is ${row.status}`);
      // a policy that keeps it in the region is a row in the cell; "no personal data" is a row with none
      if (policy.use === "in_region" && row.where !== "cell")
        wrong.push(`${key}: in_region but ${row.where}`);
      if (policy.use === "no_personal_data" && (row.personalData ?? ["?"]).length !== 0)
        wrong.push(`${key}: no_personal_data but the row lists data`);
      if (policy.location === "us" && row.where !== "us")
        wrong.push(`${key}: the policy says us, the row ${row.where}`);
    }
    expect(wrong).toEqual([]);
    expect(
      PROCESSOR_CATALOGUE.filter((p) => p.regionKey)
        .map((p) => p.regionKey)
        .sort(),
    ).toEqual([...keys].sort());
  });

  it("Anthropic: United States, off until the academy turns it on", () => {
    const a = processorEntry("anthropic")!;
    expect(a.where).toBe("us");
    expect(a.location).toBe("us");
    expect(a.status).toBe("off");
    expect(a.turnedOnBy).toBe("academy");
    expect(a.note).toMatch(/data protection sign-off/);
    // ACA-2892: the register records the declined zero data retention, and promises no storage.
    expect(a.note).toMatch(
      /Zero data retention: declined by Anthropic, 30 Nov 2026; standard API retention applies\./,
    );
    expect(a.note).not.toMatch(/nothing is stored/i);
    expect(processorGroup(a)).toBe("available_off");
  });

  it("Amazon Bedrock: the fallback AI provider and the only route for athlete data, eu-north-1, off until the academy turns AI on", () => {
    const b = processorEntry("bedrock");
    expect(b?.where).toBe("eu");
    expect(b?.location).toBe("eu-north-1");
    expect(b?.status).toBe("off");
    expect(b?.turnedOnBy).toBe("academy");
    // ACA-3058 (2 Dec 2026): the Claude API is the default, Amazon Bedrock its fallback, and athlete
    // data stays on Amazon Bedrock whatever the academy chose while the gate is off (ACA-2554).
    expect(b?.purpose).toMatch(/the fallback provider/);
    expect(b?.purpose).toMatch(/the only route for athlete data, whatever the academy chose/);
    expect(b?.note).toMatch(/default AI provider from 26 Nov 2026 to the AWS cutover/);
    expect(b?.note).toMatch(/tried once on Anthropic/);
    expect(b?.note).toMatch(
      /A call with athlete data never leaves Amazon Bedrock while the gate is off/,
    );
    expect(`${b?.name} ${b?.purpose} ${b?.note}`).not.toMatch(/GLM|second AI model|switches to it/);
    // Anthropic is the default provider; its fallback never carries athlete data, and athlete data
    // never comes here while the gate is off, whatever the academy chose (ACA-2892, ACA-2554).
    const a = processorEntry("anthropic");
    expect(a?.purpose).toMatch(/^Academorix AI: the default provider/);
    expect(a?.purpose).toMatch(
      /never comes here while the operator gate is off, whatever the academy chose/,
    );
    expect(a?.note).toMatch(/The default provider from 2 Dec 2026 \(ACA-2554\)/);
    expect(a?.note).toMatch(
      /`ai\.provider\.anthropicAthleteData` is off, a request with athlete data never comes here/,
    );
  });

  it("the status page is Gatus, self-hosted, with no personal data", () => {
    const g = processorEntry("gatus")!;
    expect(g.selfHosted).toBe(true);
    expect(g.personalData).toEqual([]);
    expect(g.status).toBe("live");
    expect(PROCESSOR_CATALOGUE.some((p) => /better\s?stack/i.test(p.name))).toBe(false);
  });

  it("Intercom is out: no row, no key, and not on the not-a-processor list either", () => {
    expect(PROCESSOR_CATALOGUE.some((p) => /intercom/i.test(`${p.key} ${p.name} ${p.note}`))).toBe(
      false,
    );
    expect(NOT_PROCESSORS.some((p) => /intercom/i.test(p.name))).toBe(false);
  });

  it("the retired self-hosted support chat is out: no row, and no Tunnel line names it (ACA-2838)", () => {
    const text = (p: (typeof PROCESSOR_CATALOGUE)[number]) =>
      [p.key, p.name, p.purpose, p.note, p.evidence, ...(p.personalData ?? [])].join(" ");
    expect(PROCESSOR_CATALOGUE.filter((p) => /chatwoot/i.test(text(p))).map((p) => p.key)).toEqual(
      [],
    );
    expect(processorEntry("cloudflare")?.personalData).toEqual([
      "web traffic and form submissions",
      "Twenty traffic through the Tunnel",
    ]);
    // Support runs on Zoho Desk; its row waits until the in-app Desk path is live (ACA-2840).
    expect(PROCESSOR_CATALOGUE.filter((p) => p.category === "support").map((p) => p.key)).toEqual([
      "twentyCrm",
    ]);
  });

  it("self-hosted rows are in the cell (the status page is the one outside it, with no data)", () => {
    for (const p of PROCESSOR_CATALOGUE.filter((x) => x.selfHosted))
      expect(p.where === "cell" || p.key === "gatus", p.key).toBe(true);
  });

  it("groups: in use, behind consent, and 'Available, off by default' (off and when-configured)", () => {
    const g = processorGroups();
    expect(g.inUse.length + g.behindConsent.length + g.availableOff.length).toBe(
      PROCESSOR_CATALOGUE.length,
    );
    expect(g.inUse.every((p) => p.status === "live")).toBe(true);
    expect(g.behindConsent.every((p) => p.status === "behind_consent")).toBe(true);
    expect(g.availableOff.every((p) => p.status === "off" || p.status === "when_configured")).toBe(
      true,
    );
    // consent-gated analytics and ads are behind consent; the flagged-off services are available, off
    expect(g.behindConsent.map((p) => p.key)).toEqual(
      expect.arrayContaining(["ga4", "metaPixel", "googleAds", "footbar"]),
    );
    expect(g.availableOff.map((p) => p.key)).toEqual(
      expect.arrayContaining([
        "anthropic",
        "bedrock",
        "textract",
        "googleWallet",
        "cloudflareStream",
        "twilio",
        "didit",
      ]),
    );
  });

  it("an unconfirmed region is said so: nothing is invented", () => {
    const unconfirmed = PROCESSOR_CATALOGUE.filter((p) => p.where === "unconfirmed");
    expect(unconfirmed.length).toBeGreaterThan(0);
    for (const p of unconfirmed) expect(p.location, p.key).toBeNull();
  });
});

describe("residencyList (the Data residency page's list)", () => {
  const list = residencyList();
  const staysWhere = ["cell", "device", "uae"];

  it("lists every processor outside the UAE once, and keeps the rest as 'stays'", () => {
    expect(list.leaves.length + list.stays.length).toBe(PROCESSOR_CATALOGUE.length);
    expect(new Set(list.leaves.map((r) => r.key)).size).toBe(list.leaves.length);
    for (const r of list.leaves) expect(staysWhere).not.toContain(r.where);
    for (const p of PROCESSOR_CATALOGUE.filter((x) => staysWhere.includes(x.where)))
      expect(list.stays).toContain(p.name);
  });

  it("never names a country for a row whose region is unconfirmed", () => {
    const open = list.leaves.filter((r) => !r.placeConfirmed);
    expect(open.length).toBe(PROCESSOR_CATALOGUE.filter((p) => p.where === "unconfirmed").length);
    for (const r of open) expect(r.place).toBe("Location being confirmed");
  });

  it("puts the in-use rows first, then behind consent, then available but off", () => {
    const order = { in_use: 0, behind_consent: 1, available_off: 2 } as const;
    const ranks = list.leaves.map((r) => order[r.group]);
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    expect(list.asOf).toBe(PROCESSOR_CATALOGUE_AS_OF);
  });
});
