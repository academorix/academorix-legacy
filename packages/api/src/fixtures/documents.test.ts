import { describe, expect, it } from "vitest";

import { isApiError } from "../errors";
import { createFixtureClient } from "./client";

const NOW = new Date("2026-09-23T13:00:00");
const key = () => Math.random().toString(36).slice(2);
const code = async (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: unknown) => (isApiError(e) ? e.code : "unknown"),
  );
const client = () => createFixtureClient({ latencyMs: 0, now: NOW });
const as = async (c: ReturnType<typeof client>, email: string) => {
  await c.signIn({ email });
  return c;
};
const PATH = "M10 50 L40 20 L70 60 L100 30 L130 55 L150 40";

describe("verification queue", () => {
  it("front desk rejects with a reason; the family sees it and a new file puts it back in the queue", async () => {
    const c = await as(client(), "sara@elite.academy");
    const kid = c.world.guardians.find((g) => g.userId === "usr_sara")!.athleteId;
    const added = await c.addDocument({
      idempotencyKey: key(),
      athleteId: kid,
      type: "other",
      label: "School letter",
    });
    await c.signIn({ email: "hessa@elite.academy" });
    const q = await c.documentQueue({ state: "pending" });
    expect(q.rows.some((d) => d.id === added.id)).toBe(true);
    expect(
      await code(c.rejectDocument({ idempotencyKey: key(), documentId: added.id, reason: "" })),
    ).toBe("invalid_argument");
    const r = await c.rejectDocument({
      idempotencyKey: key(),
      documentId: added.id,
      reason: "The photo is blurred or cut off",
    });
    expect(r.state).toBe("rejected");
    expect(r.rejectedByName).toBe("Hessa Al Suwaidi");
    expect((await c.documentQueue()).counts.rejected).toBe(q.counts.rejected + 1);
    // The approvals inbox no longer lists it.
    expect((await c.approvals()).rows.some((a) => a.id.includes(added.id))).toBe(false);

    await c.signIn({ email: "sara@elite.academy" });
    const mine = await c.myDocuments();
    const seen = mine.children.flatMap((x) => x.documents).find((d) => d.id === added.id)!;
    expect(seen.state).toBe("rejected");
    expect(seen.rejection?.reason).toMatch(/blurred/);
    expect(mine.actionCount).toBeGreaterThan(0);
    const fixed = await c.attachDocumentFile({
      idempotencyKey: key(),
      documentId: added.id,
      file: { name: "letter.jpg", mime: "image/jpeg", sizeBytes: 480_000, url: "blob:local-1" },
    });
    expect(fixed.state).toBe("pending");
    expect(fixed.file?.storage).toBe("local");
  });

  it("verify goes through M2 and families can't review", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const doc = (await c.documentQueue({ state: "pending" })).rows[0]!;
    await c.verifyDocument({ idempotencyKey: key(), documentId: doc.id });
    expect(
      await code(
        c.rejectDocument({ idempotencyKey: key(), documentId: doc.id, reason: "Changed my mind" }),
      ),
    ).toBe("failed_precondition");
    await c.signIn({ email: "sara@elite.academy" });
    expect(await code(c.documentQueue())).toBe("permission_denied");
  });

  it("the front desk's approval 'decline' is a real M2 rejection", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const row = (await c.approvals()).rows.find((a) => a.kind === "document" && a.can.decide)!;
    await c.decideApprovals({
      idempotencyKey: key(),
      approvalIds: [row.id],
      approve: false,
      note: "Name doesn't match the athlete",
    });
    const all = (await c.documentQueue()).rows;
    expect(
      all.some(
        (d) => d.state === "rejected" && d.rejection?.reason === "Name doesn't match the athlete",
      ),
    ).toBe(true);
  });

  it("expiry reminders go out once per threshold", async () => {
    const c = await as(client(), "hessa@elite.academy");
    const first = await c.runExpiryReminders({ idempotencyKey: key() });
    const again = await c.runExpiryReminders({ idempotencyKey: key() });
    expect(again.sent).toBe(0);
    expect(first.documents).toBeGreaterThanOrEqual(0);
  });
});

describe("e-signature", () => {
  it("a guardian signs with typed name + drawn signature; the hash binds the text", async () => {
    const c = await as(client(), "sara@elite.academy");
    const pending = (await c.myDocuments()).signatures.find(
      (s) => s.effectiveStatus === "pending" && s.templateTitle === "Participation waiver",
    )!;
    const doc = await c.signatureRequest(pending.id);
    expect(doc.text).toContain(pending.athleteName);
    expect(doc.documentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(
      await code(
        c.signDocument({
          idempotencyKey: key(),
          requestId: pending.id,
          typedName: "Someone Else",
          drawnSvgPath: PATH,
          agreed: true,
        }),
      ),
    ).toBe("invalid_argument");
    const signed = await c.signDocument({
      idempotencyKey: key(),
      requestId: pending.id,
      typedName: "Sara Al Mansoori",
      drawnSvgPath: PATH,
      agreed: true,
      deviceHint: "iOS · iPhone",
    });
    expect(signed.status).toBe("signed");
    expect(signed.signature?.documentHash).toBe(doc.documentHash);
    expect(signed.validUntil).not.toBeNull();
    expect(
      await code(
        c.signDocument({
          idempotencyKey: key(),
          requestId: pending.id,
          typedName: "Sara Al Mansoori",
          drawnSvgPath: PATH,
          agreed: true,
        }),
      ),
    ).toBe("failed_precondition");

    await c.signIn({ email: "reem@elite.academy" });
    const log = await c.auditLog({ action: "signature_request.signed" });
    expect(log.items.some((e) => e.target.id === pending.id)).toBe(true);
  });

  it("templates version on change; sending skips already-signed athletes", async () => {
    const c = await as(client(), "reem@elite.academy");
    const tpl = (await c.documentTemplates()).find((t) => t.title === "Participation waiver")!;
    const signedFor = (await c.signatureRequests({ templateId: tpl.id, status: "signed" }))[0]!;
    const r = await c.sendForSignature({
      idempotencyKey: key(),
      templateId: tpl.id,
      athleteIds: [signedFor.athleteId],
    });
    expect(r.skipped[0]?.reason).toBe("Already signed");
    const v2 = await c.saveDocumentTemplate({
      idempotencyKey: key(),
      templateId: tpl.id,
      kind: tpl.kind,
      title: tpl.title,
      body: `${tpl.body}\n\nUpdated for the new season.`,
      validForMonths: tpl.validForMonths,
      requiredForRegistration: tpl.requiredForRegistration,
    });
    expect(v2.version).toBe(tpl.version + 1);
    const again = await c.sendForSignature({
      idempotencyKey: key(),
      templateId: tpl.id,
      athleteIds: [signedFor.athleteId],
    });
    expect(again.sent).toHaveLength(1);
    // The earlier signature still verifies against its own version.
    const old = await c.signatureRequest(signedFor.id);
    expect(old.templateVersion).toBe(tpl.version);
    expect(old.documentHash).toBe(old.signature!.documentHash);

    await c.signIn({ email: "hessa@elite.academy" });
    expect(
      await code(
        c.saveDocumentTemplate({
          idempotencyKey: key(),
          kind: "waiver",
          title: "X form",
          body: "x".repeat(50),
          validForMonths: null,
          requiredForRegistration: false,
        }),
      ),
    ).toBe("permission_denied");
  });
});
