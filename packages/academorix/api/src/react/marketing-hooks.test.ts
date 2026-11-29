import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";
import { marketingKeys } from "./marketing";

/*
 * ACA-183: the marketing reads and writes are generated. Any marketing write refreshes the whole
 * "marketing" root; the consent reads hold a person's choices and are never cached between mounts.
 */

const E = endpointSpecs.marketing;
const src = readFileSync(new URL("./marketing.tsx", import.meta.url), "utf8");

describe("generated marketing hooks", () => {
  it("every read sits under the marketing root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    // 20 campaign and consent reads + the website's offer choices and teams page (site-offers.tsx, site-teams.tsx)
    expect(reads.length).toBe(22);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("marketing");
  });

  it("the consent reads are never cached between mounts", () => {
    for (const name of [
      "consentLedger",
      "personMarketingConsent",
      "myMarketingConsent",
      "myInAppMessageFor",
    ] as const)
      expect(E[name], name).toMatchObject({ sensitive: true });
  });

  it("every write refreshes the whole marketing root", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(26);
    for (const w of writes) expect(invalidationKeys(w)).toEqual([["marketing"]]);
  });

  it("marketingKeys.all reaches every key, generated or hand-written", () => {
    const root = marketingKeys.all[0];
    for (const key of [
      marketingKeys.overview,
      marketingKeys.campaign("cmp_1"),
      marketingKeys.personConsent("usr_1"),
      marketingKeys.results("cmp_1"),
      marketingKeys.shortLinkScans("lnk_1"),
    ])
      expect(key[0]).toBe(root);
    expect(marketingKeys.campaign("cmp_1")).toEqual(
      endpointKey(E.campaign, { campaignId: "cmp_1" }),
    );
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src.match(/useQuery\(/g)?.length).toBe(4);
    expect(src.match(/useMutation\(/g)?.length).toBe(1);
  });
});
