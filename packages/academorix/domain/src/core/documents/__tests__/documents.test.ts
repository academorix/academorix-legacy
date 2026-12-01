import { describe, expect, it } from "vitest";

import {
  checkCanSign,
  checkReviewDecision,
  documentReviewState,
  dueExpiryReminder,
  effectiveSignatureStatus,
  expiryReminderIntents,
  fillTemplate,
  isDrawnSignature,
  signatureValidUntil,
  signingCanonical,
  sortReviewQueue,
  validateFile,
  validateRejectionReason,
  validateSignature,
  unknownTemplateVariables,
  validateTemplate,
} from "../index";

const PATH = "M10 50 L40 20 L70 60 L100 30 L130 55";

describe("files", () => {
  it("accepts PDFs and images with a local URL", () => {
    expect(
      validateFile({
        name: "passport.pdf",
        mime: "application/pdf",
        sizeBytes: 2048,
        url: "blob:x",
      }),
    ).toBeNull();
    expect(
      validateFile({ name: "x.pdf", mime: "application/pdf", sizeBytes: 1, url: "https://x" }),
    ).toMatch(/local file/);
    expect(validateFile({ name: "a/b.png", mime: "image/png", sizeBytes: 1 })).toMatch(/slashes/);
    expect(validateFile({ name: "e.png", mime: "image/png", sizeBytes: 0 })).toMatch(/empty/);
  });

  it("refuses SVG unless the caller allows it (the academy logo slot), then caps it at 512 KB", () => {
    const svg = { name: "crest.svg", mime: "image/svg+xml", sizeBytes: 2048 };
    expect(validateFile(svg)).toMatch(/PDF or an image/);
    expect(validateFile(svg, { allowSvg: false })).toMatch(/PDF or an image/);
    expect(validateFile(svg, { allowSvg: true })).toBeNull();
    expect(validateFile({ ...svg, sizeBytes: 512 * 1024 + 1 }, { allowSvg: true })).toMatch(
      /512 KB/,
    );
    // allowSvg never widens anything else.
    expect(
      validateFile({ name: "x.html", mime: "text/html", sizeBytes: 10 }, { allowSvg: true }),
    ).toMatch(/PDF or an image/);
  });
});

describe("verification", () => {
  it("pending → verified / rejected", () => {
    expect(documentReviewState({ verifiedAt: null })).toBe("pending");
    expect(documentReviewState({ verifiedAt: "2026-01-01T00:00:00Z" })).toBe("verified");
    expect(
      documentReviewState({
        verifiedAt: null,
        rejection: { rejectedBy: "usr_a", rejectedAt: "2026-01-01T00:00:00Z", reason: "Blurred" },
      }),
    ).toBe("rejected");
  });

  it("a verified document can't be rejected; a reason is required", () => {
    expect(checkReviewDecision({ verifiedAt: "2026-01-01T00:00:00Z" }, "reject")).toMatch(
      /already verified/,
    );
    expect(checkReviewDecision({ verifiedAt: null }, "reject")).toBeNull();
    expect(validateRejectionReason("")).toMatch(/why/);
    expect(validateRejectionReason("The photo is blurred")).toBeNull();
  });

  it("medical forms first, then oldest", () => {
    const rows = [
      { id: "a", type: "passport", uploadedAt: "2026-09-01T00:00:00Z", expiresOn: null },
      { id: "b", type: "medical_form", uploadedAt: "2026-09-20T00:00:00Z", expiresOn: null },
      { id: "c", type: "passport", uploadedAt: "2026-08-01T00:00:00Z", expiresOn: null },
    ];
    expect(sortReviewQueue(rows, "2026-09-28").map((r) => r.id)).toEqual(["b", "c", "a"]);
  });
});

describe("expiry reminders", () => {
  it("fires once per threshold, catching up with the tightest only", () => {
    expect(dueExpiryReminder(null, "2026-09-28")).toBeNull();
    expect(dueExpiryReminder("2026-12-31", "2026-09-28")).toBeNull();
    expect(dueExpiryReminder("2026-10-28", "2026-09-28")).toBe(30);
    expect(dueExpiryReminder("2026-10-28", "2026-09-28", [30])).toBeNull();
    expect(dueExpiryReminder("2026-10-03", "2026-09-28", [30])).toBe(7);
    expect(dueExpiryReminder("2026-09-28", "2026-09-28", [30, 14, 7])).toBe(0);
    expect(dueExpiryReminder("2026-09-20", "2026-09-28")).toBeNull();
  });

  it("one intent per guardian with a threshold dedupe key", () => {
    const i = expiryReminderIntents({
      documentId: "doc_1",
      athleteId: "ath_adam",
      athleteFirstName: "Adam",
      documentLabel: "Passport",
      expiresOn: "2026-10-05",
      threshold: 7,
      guardianUserIds: ["usr_sara", "usr_khalid"],
      at: "2026-09-28T08:00:00.000Z",
    });
    expect(i.map((x) => x.dedupeKey)).toEqual([
      "document_expiring:doc_1:7:usr_sara",
      "document_expiring:doc_1:7:usr_khalid",
    ]);
    expect(i[0]!.title).toBe("Adam's passport expires in 7 days");
    expect(i.every((x) => x.category === "documents" && x.kind === "document_expiring")).toBe(true);
  });
});

describe("e-signature", () => {
  it("validates templates", () => {
    const ok = {
      kind: "waiver" as const,
      title: "Participation waiver",
      body: "I understand that {athlete} takes part in sport at {academy} and accept the risks involved.",
      validForMonths: 12,
      requiredForRegistration: true,
    };
    expect(validateTemplate(ok)).toBeNull();
    expect(validateTemplate({ ...ok, body: "short" })).toMatch(/text/);
    expect(validateTemplate({ ...ok, validForMonths: 0 })).toMatch(/1–60/);
    expect(validateTemplate({ ...ok, body: `${ok.body} Signed by {guardian}.` })).toMatch(
      /\{guardian\}/,
    );
  });

  it("finds placeholders fillTemplate would leave unfilled", () => {
    expect(unknownTemplateVariables("{athlete} at {academy}")).toEqual([]);
    expect(unknownTemplateVariables("{coach} {athlete} {coach} {team_name} { spaced }")).toEqual([
      "coach",
      "team_name",
    ]);
  });

  it("needs the signer's own name, a drawn mark and agreement", () => {
    const name = { firstName: "Sara", lastName: "Al Mansoori" };
    expect(
      validateSignature({
        typedName: "sara al mansoori",
        drawnSvgPath: PATH,
        signerName: name,
        agreed: true,
      }),
    ).toBeNull();
    expect(
      validateSignature({
        typedName: "Someone Else",
        drawnSvgPath: PATH,
        signerName: name,
        agreed: true,
      }),
    ).toMatch(/as it is on your account/);
    expect(
      validateSignature({
        typedName: "Sara Al Mansoori",
        drawnSvgPath: "M1 1",
        signerName: name,
        agreed: true,
      }),
    ).toMatch(/Draw/);
    expect(
      validateSignature({
        typedName: "Sara Al Mansoori",
        drawnSvgPath: PATH,
        signerName: name,
        agreed: false,
      }),
    ).toMatch(/agree/);
    expect(isDrawnSignature("<script>")).toBe(false);
  });

  it("canonical text binds template version, athlete and signer", () => {
    const body = fillTemplate("{athlete} at {academy}", { athlete: "Adam", academy: "Elite" });
    expect(body).toBe("Adam at Elite");
    const a = signingCanonical({
      templateId: "dtp_1",
      version: 1,
      filledBody: body,
      athleteId: "ath_a",
      signerUserId: "usr_s",
    });
    const b = signingCanonical({
      templateId: "dtp_1",
      version: 2,
      filledBody: body,
      athleteId: "ath_a",
      signerUserId: "usr_s",
    });
    expect(a).not.toBe(b);
  });

  it("who can sign, validity and lapse", () => {
    const r = {
      status: "pending" as const,
      signerUserIds: ["usr_sara" as const],
      dueOn: "2026-10-01",
    };
    expect(checkCanSign(r, "usr_sara", "2026-09-28")).toBeNull();
    expect(checkCanSign(r, "usr_other", "2026-09-28")).toMatch(/isn't addressed/);
    expect(checkCanSign(r, "usr_sara", "2026-10-02")).toMatch(/expired/);
    expect(checkCanSign({ ...r, status: "signed" }, "usr_sara", "2026-09-28")).toMatch(/already/);
    expect(signatureValidUntil("2026-09-28T10:00:00.000Z", 12)).toBe("2027-09-28");
    expect(signatureValidUntil("2026-09-28T10:00:00.000Z", null)).toBeNull();
    expect(
      effectiveSignatureStatus(
        { status: "signed", dueOn: null, validUntil: "2026-09-01" },
        "2026-09-28",
      ),
    ).toBe("expired");
    expect(
      effectiveSignatureStatus(
        { status: "pending", dueOn: "2026-09-01", validUntil: null },
        "2026-09-28",
      ),
    ).toBe("expired");
  });
});
