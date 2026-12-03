import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { supportKeys } from "../support";

/*
 * ACA-183: the support reads and plain writes are generated. Every read sits under the "support"
 * root (so `["support"]` still refreshes the domain), `supportKeys` is built from the generated
 * keys, and the writes that also land in the operator trail refresh it.
 */

const E = endpointSpecs.support;
const src = readFileSync(new URL("../support.tsx", import.meta.url), "utf8");

describe("generated support hooks", () => {
  it("every read is keyed under the support root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    // 21 + the sign-in slides and What's new (support.consoleContent, support.whatsNew): stale
    // since 1fa5706fa6 added them to the registry
    expect(reads.length).toBe(23);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("support");
  });

  it("supportKeys are prefixes of what the generated reads cache", () => {
    expect(supportKeys.operatorTenants.slice(0, 2)).toEqual(["support", "operatorTenants"]);
    expect(supportKeys.ticket("tic_1")).toEqual(endpointKey(E.supportTicket, { id: "tic_1" }));
    expect(supportKeys.operatorUserFlags("usr_1")).toEqual(
      endpointKey(E.operatorUserFlags, { userId: "usr_1" }),
    );
    // the hand-written ticket list refreshes through the same prefix the generated list uses
    expect(endpointKey(E.supportTicketList, {}).slice(0, 2)).toEqual(supportKeys.allTickets);
  });

  it("the ops writes that land in the trail refresh it, and every write refreshes support", () => {
    for (const w of [E.setGlobalFlag, E.setAnnouncement, E.setUserFlag, E.resolveCountryReview]) {
      expect(invalidationKeys(w)).toEqual([["support"], ["opsTrail"]]);
    }
    for (const w of [E.createSupportTicket, E.postSupportTicketMessage, E.sendRequestedFile]) {
      expect(invalidationKeys(w)).toEqual([["support"]]);
    }
  });

  it("the Stripe-backed ops read and the change history are never cached across mounts", () => {
    expect(src).toMatch(/useOperatorTenantPayments[\s\S]*gcTime: 0/);
    expect(src).toMatch(/useOperatorChangeHistory[\s\S]*gcTime: 0/);
  });

  it("the hand file keeps only the hooks that cannot be generated, each with a reason", () => {
    const handWrites =
      src.match(/export const use\w+ = \(\) => \{\s*const api = useApi\(\)/g) ?? [];
    // 5 + the add-on action (two endpoints), the safeguarding-lead confirm, the DSL rota health and
    // its dead-letter clear: stale since the structure transplant b7bd9e3c13 merged development's
    // hooks (and bed9623c73 for the rota health); each is in hand-written-hooks.registry.ts with
    // its group and reason
    expect(handWrites.length).toBe(9);
    expect(src).toContain("Stays here, with its reason");
    // 2 + the tenant add-ons, the safeguarding-lead confirmations and the DSL rota health (G7)
    expect(src.match(/useQuery\(/g)?.length).toBe(5);
  });
});
