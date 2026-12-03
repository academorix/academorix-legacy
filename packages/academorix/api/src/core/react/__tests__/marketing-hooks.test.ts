import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { marketingKeys } from "../marketing";

/*
 * ACA-183: the marketing reads and writes are generated. Any marketing write refreshes the whole
 * "marketing" root; the consent reads hold a person's choices and are never cached between mounts.
 */

const E = endpointSpecs.marketing;
const src = readFileSync(new URL("../marketing.tsx", import.meta.url), "utf8");

describe("generated marketing hooks", () => {
  it("every read sits under the marketing root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    // 20 campaign and consent reads + the website's offer choices and teams page (site-offers.tsx, site-teams.tsx)
    expect(reads.length).toBe(24);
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
      expect(E[name], name).toMatchObject({ specialCategory: true });
  });

  it("every write refreshes the whole marketing root", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(29);
    for (const w of writes) expect(invalidationKeys(w)).toEqual([["marketing"]]);
  });

  it("the teams page writes are generated and put the whole page they answer into the cache", () => {
    const gen = readFileSync(
      new URL("../../generated/hooks/marketing.ts", import.meta.url),
      "utf8",
    );
    for (const name of ["StageSiteTeams", "DiscardSiteTeams", "PublishSiteTeams"])
      expect(gen).toMatch(new RegExp(`use${name}Mutation = <C = unknown>`));
    for (const w of [E.stageSiteTeams, E.discardSiteTeams, E.publishSiteTeams])
      expect(invalidationKeys(w)).toEqual([["marketing"]]);
    const hand = readFileSync(new URL("../site-teams.tsx", import.meta.url), "utf8");
    expect(hand).not.toContain("useMutation(");
    expect(hand).toContain("setQueryData(siteTeamKeys.page, view)");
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
    // + the Meta Ads connection and the three boost reads: no endpoint registry entry yet (G7 in
    // hand-written-hooks.registry.ts);
    // stale since the structure transplant b7bd9e3c13 merged development's hooks
    expect(src.match(/useQuery\(/g)?.length).toBe(6);
    expect(src.match(/useMutation\(/g)?.length).toBe(1);
  });
});
