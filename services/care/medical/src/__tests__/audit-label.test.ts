import { beforeAll, describe, expect, it, vi } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "#lib/testing";
import { auditRecorded } from "../../../../platform/audit/src/infra/topics";
import { careWorld, type CareWorld } from "../../../safety/src/__tests__/test-world";

/*
 * ACA-4003: a medical write's audit entry never carries a diagnosis in `target.label`. An injury
 * and a clearance are labelled neutrally ("Injury record", "Clearance record") with the record id
 * as the target id; the injury's own label and the clearance kind stay in the special-category
 * diff, which the audit log masks without `audit.reveal_special`.
 */

let w: CareWorld;
let adam: string;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  w = await careWorld("medlbl");
  adam = w.u10.athletes[0]!;
});

describe("medical audit labels (ACA-4003)", () => {
  it("an injury and a clearance are audited under a neutral label, never the diagnosis", async () => {
    const m = { authData: w.medic };
    const audits = vi.spyOn(auditRecorded, "publish");
    try {
      const diagnosis = "Grade 2 ACL tear";
      await medical.recordInjury(
        { idempotencyKey: idem(), athleteId: adam, label: diagnosis, occurredOn: day(-1) },
        m,
      );
      await medical.recordClearance(
        {
          idempotencyKey: idem(),
          athleteId: adam,
          kind: "pre_participation",
          outcome: "cleared",
          issuedOn: day(-1),
        },
        m,
      );
      const sent = audits.mock.calls.map(([x]) => x);
      const injury = sent.find(
        (x) => x.action === "injury.recorded" && x.target.athleteId === adam,
      )!;
      expect(injury.target).toMatchObject({ type: "injury", label: "Injury record" });
      expect(injury.target.id).toMatch(/^inj/);
      // The diagnosis is only in the diff, classed special (masked without reveal_special).
      expect(injury.changes).toEqual([{ field: "label", after: diagnosis, class: "special" }]);
      expect(JSON.stringify(injury.target)).not.toContain("ACL");
      const clearance = sent.find(
        (x) => x.action === "clearance.recorded" && x.target.athleteId === adam,
      )!;
      expect(clearance.target).toMatchObject({ type: "clearance", label: "Clearance record" });
      expect(JSON.stringify(clearance.target)).not.toContain("pre_participation");
    } finally {
      audits.mockRestore();
    }
  });
});
