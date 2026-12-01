import { kindChannels } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { signedNotices, uploadedNotices } from "../update-notices.function";

/*
 * NL9: a signature tells the requester and the co-signers; an upload tells the reviewers (when a
 * guardian uploaded) or the guardians (when staff did). Ids and the type key only: no child name,
 * no free text (form title, label, file name, typed name) and no diagnosis.
 */

const AT = "2026-11-11T10:00:00.000Z";

describe("document update notices", () => {
  it("a signature reaches the requester and the other signers, never the signer", () => {
    const out = signedNotices({
      requestId: "sig_1",
      athleteId: "ath_1",
      requestedBy: "usr_staff",
      signerUserIds: ["usr_mum", "usr_dad"],
      signedBy: "usr_mum",
      at: AT,
    });
    expect(out.map((i) => i.recipientUserId).sort()).toEqual(["usr_dad", "usr_staff"]);
    expect(out[0]).toMatchObject({
      category: "documents",
      kind: "document_update",
      title: "Document signed",
      data: { documentId: "sig_1", athleteId: "ath_1", change: "signed" },
    });
    expect(kindChannels(out[0]!)).toEqual(["in_app", "push"]);
  });

  it("a guardian's upload reaches the reviewers; staff's upload reaches the guardians", () => {
    const base = {
      documentId: "doc_1",
      athleteId: "ath_1",
      documentType: "passport",
      guardianUserIds: ["usr_mum", "usr_dad"],
      reviewerUserIds: ["usr_desk", "usr_mum"],
      at: AT,
    };
    expect(
      uploadedNotices({ ...base, uploadedBy: "usr_mum" })
        .map((i) => i.recipientUserId)
        .sort(),
    ).toEqual(["usr_desk"]);
    expect(
      uploadedNotices({ ...base, uploadedBy: "usr_desk" })
        .map((i) => i.recipientUserId)
        .sort(),
    ).toEqual(["usr_dad", "usr_mum"]);
  });

  it("carries no child name, no free text and no diagnosis: ids, the change and the type key", () => {
    const out = [
      ...uploadedNotices({
        documentId: "doc_1",
        athleteId: "ath_1",
        documentType: "medical_form",
        uploadedBy: "usr_desk",
        guardianUserIds: ["usr_mum"],
        reviewerUserIds: [],
        at: AT,
      }),
      ...signedNotices({
        requestId: "sig_1",
        athleteId: "ath_1",
        requestedBy: "usr_staff",
        signerUserIds: ["usr_mum"],
        signedBy: "usr_dad",
        at: AT,
      }),
    ];
    expect(out).toHaveLength(3);
    for (const i of out) {
      expect(
        Object.keys(i.data).every((k) =>
          ["documentId", "athleteId", "change", "documentType"].includes(k),
        ),
      ).toBe(true);
      expect(i.body).toMatch(/^A document was (signed|uploaded)\. Open the app to see it\.$/);
      const s = JSON.stringify(i);
      for (const leak of ["Dana", ".pdf", "Asthma", "Photo consent", "usr_desk"])
        expect(s).not.toContain(leak);
    }
  });

  it("drops a type that isn't a plain key (a typed label never rides along)", () => {
    const [i] = uploadedNotices({
      documentId: "doc_1",
      athleteId: "ath_1",
      documentType: "Dana's asthma letter.pdf",
      uploadedBy: "usr_desk",
      guardianUserIds: ["usr_mum"],
      reviewerUserIds: [],
      at: AT,
    });
    expect(i!.data).toEqual({ documentId: "doc_1", athleteId: "ath_1", change: "uploaded" });
  });
});
