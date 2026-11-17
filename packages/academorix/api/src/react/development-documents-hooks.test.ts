import { describe, expect, it } from "vitest";

import { endpointKey, invalidationKeys } from "../endpoint-registry";
import { endpointSpecs } from "../generated/query-keys";

/*
 * F15: the development and documents hooks come from the generator. This pins what screens and the
 * live-refresh rely on: the root every read sits under, and the roots each write refreshes (the
 * lists the hand-written `useDevelopmentWrite` and `useDocumentsWrite` helpers used to carry).
 */

const D = endpointSpecs.development;
const C = endpointSpecs.documents;
const roots = (spec: Parameters<typeof invalidationKeys>[0]) =>
  invalidationKeys(spec).map((k) => k[0]);

describe("development reads keep their old roots", () => {
  it("sit under development, but the three athlete reads stay under athlete", () => {
    expect(endpointKey(D.testBattery, { teamId: "tm_1" })[0]).toBe("development");
    expect(endpointKey(D.pathways)[0]).toBe("development");
    expect(endpointKey(D.gradings, {})[0]).toBe("development");
    expect(endpointKey(D.athleteAssessments, { athleteId: "ath_1" }).slice(0, 2)).toEqual([
      "athlete",
      "assessments",
    ]);
    expect(endpointKey(D.athleteGradings, { athleteId: "ath_1" }).slice(0, 2)).toEqual([
      "athlete",
      "gradings",
    ]);
    expect(endpointKey(D.developmentOverview).slice(0, 2)).toEqual([
      "athlete",
      "development-overview",
    ]);
  });
});

describe("development writes refresh what the hand helper refreshed", () => {
  it("a plain write refreshes development only", () => {
    for (const w of [
      D.saveNormTable,
      D.savePathway,
      D.issueAward,
      D.createGrading,
      D.cancelGrading,
    ])
      expect(roots(w)).toEqual(["development"]);
  });

  it("the writes that move the card, a transfer or a lead refresh their extra roots", () => {
    expect(roots(D.decidePbSuggestion)).toEqual(["development", "admin", "athlete", "family"]);
    expect(roots(D.promoteAthlete)).toEqual(["development", "admin"]);
    expect(roots(D.inviteProspectToTrial)).toEqual(["development", "enrollment", "admin"]);
    expect(roots(D.recordGradingResult)).toEqual(["development", "athlete", "playerCard", "goals"]);
  });
});

describe("documents hooks", () => {
  it("reads sit under documents", () => {
    expect(endpointKey(C.documentQueue, {})[0]).toBe("documents");
    expect(endpointKey(C.signatureRequest, { id: "sig_1" }).slice(0, 2)).toEqual([
      "documents",
      "request",
    ]);
  });

  it("every write refreshes documents, the athlete reads, the inbox, the audit log and the bell", () => {
    const expected = [
      "documents",
      "athlete",
      "admin",
      "frontDesk",
      "family",
      "audit",
      "notifications",
    ];
    for (const w of [
      C.rejectDocument,
      C.attachDocumentFile,
      C.replaceDocument,
      C.runExpiryReminders,
      C.saveDocumentTemplate,
      C.sendForSignature,
      C.signDocument,
      C.declineSignature,
      C.cancelSignatureRequest,
    ])
      expect(roots(w)).toEqual(expected);
  });
});
