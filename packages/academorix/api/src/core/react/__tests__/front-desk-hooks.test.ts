import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { frontDeskKeys } from "../front-desk";

/*
 * ACA-183: the front desk reads and plain writes are generated. Every read sits under "frontDesk";
 * a write refreshes the desk and the audit log plus the modules it wrote through; the hand file
 * keeps the writes whose answer must not be kept and the money write.
 */

const E = endpointSpecs.frontDesk;
const gen = readFileSync(new URL("../../generated/hooks/front-desk.ts", import.meta.url), "utf8");
const src = readFileSync(new URL("../front-desk.tsx", import.meta.url), "utf8");

describe("generated front desk hooks", () => {
  it("every read sits under the frontDesk root, each under its own name", () => {
    const reads = Object.values(E).filter((s) => s.method === "GET");
    expect(reads.length).toBe(11);
    const prefixes = reads.map((s) => JSON.stringify(endpointKey(s, {}).slice(0, 2)));
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const s of reads) expect(endpointKey(s, {})[0]).toBe("frontDesk");
  });

  it("every write refreshes the desk and the audit log, and what it wrote through", () => {
    const writes = Object.values(E).filter((s) => s.method !== "GET");
    expect(writes.length).toBe(12);
    for (const w of writes) {
      expect(invalidationKeys(w)[0]).toEqual(["frontDesk"]);
      expect(invalidationKeys(w)).toContainEqual(["audit"]);
    }
    expect(invalidationKeys(E.deskCheckIn)).toContainEqual(["safety"]);
    expect(invalidationKeys(E.gateCheckIn)).toContainEqual(["attendance"]);
    expect(invalidationKeys(E.sellDayPass)).toContainEqual(["invoices"]);
    expect(invalidationKeys(E.decideApprovals)).toContainEqual(["myTeams"]);
  });

  it("the board and the station board poll every 20 s, the visitor log every minute", () => {
    expect(gen.match(/refetchInterval: 20000/g)?.length).toBe(2);
    expect(gen).toContain("refetchInterval: 60000");
  });

  it("frontDeskKeys are the generated keys", () => {
    expect(frontDeskKeys.board("2026-11-29", "scp_1")).toEqual(
      endpointKey(E.receptionBoardFor, { date: "2026-11-29", branchScopeId: "scp_1" }),
    );
    expect(frontDeskKeys.till).toEqual(endpointKey(E.tillState, {}));
    expect(frontDeskKeys.receipt("mov_1")).toEqual(
      endpointKey(E.tillReceiptFor, { movementId: "mov_1" }),
    );
  });

  it("a desk write takes the same networkMode option as before", () => {
    expect(gen).toContain("useDeskCheckInMutation = (options?: EndpointMutationOptions)");
  });

  it("the hand file keeps the writes whose answer must not be kept, each with a reason", () => {
    expect(src).toContain("Stays here, with its reason");
    expect(src).toContain('useDeskWrite("stationCheckIn"');
    expect(src).toContain('useDeskWrite("deskVerifyPickup"');
  });
});
