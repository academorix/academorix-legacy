import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import type { IndividualVerificationProvider } from "../../../verification/functions/domain.function";
import {
  VerificationCaseRow,
  VerificationEvidenceRow,
} from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";
import { runEvidenceRetention } from "../evidence-retention.action";

/*
 * Evidence retention sweep: due references are deleted at the provider, then marked; a provider
 * failure leaves the reference for the next run; nothing before its deadline is touched.
 */

function fakeProvider(fail = new Set<string>()) {
  const deleted: string[] = [];
  const p: IndividualVerificationProvider = {
    key: "fake",
    createSession: async () => ({ sessionId: "x", launchUrl: "https://example.test" }),
    verifyWebhook: () => null,
    async deleteEvidence(ref) {
      if (fail.has(ref)) throw new Error("provider down");
      deleted.push(ref);
      return "deleted";
    },
  };
  return { p, deleted };
}

async function seed(refs: { ref: string; deleteAfter: Date }[]) {
  const tenantId = newPublicId("tenant");
  const user = newPublicId("user");
  const now = new Date();
  const ids = await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const c = em.create(VerificationCaseRow, {
      id: newPublicId("verificationCase") as never,
      tenantId: tenantId as never,
      subjectKind: "individual",
      subjectUserId: user as never,
      purpose: "staff_onboarding",
      country: "AE",
      rootPath: "t_root",
      policyVersion: "test",
      status: "verified",
      reason: null,
      requestedBy: user as never,
      createdAt: now,
      updatedAt: now,
      verifiedAt: now,
      expiresAt: null,
    });
    // evidence.case_id is a plain FK column: flush the case first so the insert order holds.
    await em.flush();
    const rows = refs.map((r) =>
      em.create(VerificationEvidenceRow, {
        id: newPublicId("verificationEvidence") as never,
        tenantId: tenantId as never,
        caseId: c.id as never,
        provider: "fake",
        providerRef: r.ref,
        evidenceType: "id_document",
        collectedAt: now,
        deleteAfter: r.deleteAfter,
        deletedAt: null,
      }),
    );
    await em.flush();
    return rows.map((r) => r.id as string);
  });
  return { tenantId, ids };
}

const deletedAt = async (tenantId: string, id: string) =>
  withTenant(
    await getOrm(),
    { tenantID: tenantId },
    async (em) => (await em.findOneOrFail(VerificationEvidenceRow, { id: id as never })).deletedAt,
  );

describe("verification evidence retention", () => {
  it("deletes due evidence at the provider, marks it, and leaves the rest", async () => {
    const past = new Date(Date.now() - 86_400_000);
    const future = new Date(Date.now() + 30 * 86_400_000);
    const ref = `due-${newPublicId("user")}`;
    const failRef = `down-${newPublicId("user")}`;
    const laterRef = `later-${newPublicId("user")}`;
    const { tenantId, ids } = await seed([
      { ref, deleteAfter: past },
      { ref: failRef, deleteAfter: past },
      { ref: laterRef, deleteAfter: future },
    ]);
    const { p, deleted } = fakeProvider(new Set([failRef]));

    const r = await runEvidenceRetention(new Date(), (k) => (k === "fake" ? p : null));
    expect(r.failed).toBeGreaterThanOrEqual(1);
    expect(deleted).toContain(ref);
    expect(deleted).not.toContain(laterRef);
    expect(await deletedAt(tenantId, ids[0]!)).not.toBeNull();
    expect(await deletedAt(tenantId, ids[1]!)).toBeNull(); // retried next run
    expect(await deletedAt(tenantId, ids[2]!)).toBeNull(); // not due yet

    // A second run does not ask the provider again for what is already deleted.
    const again = fakeProvider(new Set([failRef]));
    await runEvidenceRetention(new Date(), (k) => (k === "fake" ? again.p : null));
    expect(again.deleted).not.toContain(ref);
  });

  it("skips evidence whose provider has no adapter", async () => {
    const { tenantId, ids } = await seed([
      { ref: `orphan-${newPublicId("user")}`, deleteAfter: new Date(Date.now() - 1000) },
    ]);
    await runEvidenceRetention(new Date(), () => null);
    expect(await deletedAt(tenantId, ids[0]!)).toBeNull();
  });
});
