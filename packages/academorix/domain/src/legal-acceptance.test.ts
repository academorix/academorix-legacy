import { describe, expect, it } from "vitest";

import {
  ACCEPTANCE_METHODS,
  acceptanceAuthorityOf,
  acceptanceNatureOf,
  AGREEMENT_KINDS,
  agreementStanding,
  documentsInForce,
  dpaDocumentVersion,
  isAcceptanceAuthority,
  isAcceptanceMethod,
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  LEGAL_VERSION,
  legalDocument,
  supersededVersion,
  type AcceptedVersion,
  type AgreementDocument,
  type LegalRegistry,
} from "./requirements";
import { DPA_VERSION, DPA_VERSION_PRE_RECORD } from "./signup";

/*
 * Versioned acceptance (Legal & Compliance Framework v2.2, T16): the version in force, re-acceptance
 * when it changes, method, authority and the privacy acknowledgement's nature.
 */

const sha = (c: string) => c.repeat(64);

/** The registry after a (hypothetical) version 2.2 is put in force for the terms. */
const bumped: LegalRegistry = {
  documents: [
    ...LEGAL_DOCUMENTS,
    { kind: "terms", version: "2.2", locale: "en", sha256: sha("a"), path: "/legal/terms" },
    { kind: "terms", version: "2.2", locale: "ar", sha256: sha("b"), path: "/legal/terms" },
  ],
  inForce: { ...LEGAL_REGISTRY.inForce, terms: "2.2" },
};

const acc = (kind: AcceptedVersion["kind"], version: string, at: string): AcceptedVersion => ({
  kind,
  version,
  acceptedAt: at,
});

describe("the version in force", () => {
  it("is the in-repo version for terms, DPA and privacy notice; the founding agreement is a setting", () => {
    for (const kind of ["terms", "dpa", "privacy_notice"] as const) {
      const cur = documentsInForce(kind);
      expect(cur?.version).toBe(LEGAL_VERSION);
      expect(cur?.documents.map((d) => d.locale).sort()).toEqual(["ar", "en"]);
    }
    expect(documentsInForce("founding_agreement")).toBeNull();
  });

  it("moves only when the registry says so, and older versions stay looked up (the archive)", () => {
    expect(documentsInForce("terms", bumped)?.version).toBe("2.2");
    expect(documentsInForce("dpa", bumped)?.version).toBe(LEGAL_VERSION);
    expect(legalDocument("terms", LEGAL_VERSION, "en", bumped.documents)?.sha256).toBe(
      LEGAL_DOCUMENTS.find((d) => d.kind === "terms" && d.locale === "en")?.sha256,
    );
    expect(legalDocument("terms", "2.2", "ar", bumped.documents)?.sha256).toBe(sha("b"));
  });

  it("a version named in force without documents cannot be accepted", () => {
    expect(documentsInForce("dpa", { ...LEGAL_REGISTRY, inForce: { dpa: "9.9" } })).toBeNull();
  });
});

describe("re-acceptance when the version in force changes", () => {
  const accepted = [acc("terms", "1.0", "2026-11-01T10:00:00.000Z")];

  it("an acceptance of the version in force is accepted", () => {
    expect(agreementStanding("terms", "1.0", accepted)).toEqual({
      standing: "accepted",
      previous: null,
    });
  });

  it("after a version bump the earlier acceptance no longer counts: renewal is due, naming it", () => {
    expect(agreementStanding("terms", "2.2", accepted)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0", acceptedAt: "2026-11-01T10:00:00.000Z" },
    });
  });

  it("accepting the new version settles it, and records which version it replaced", () => {
    const after = [...accepted, acc("terms", "2.2", "2026-12-01T09:00:00.000Z")];
    expect(agreementStanding("terms", "2.2", after).standing).toBe("accepted");
    expect(supersededVersion("terms", "2.2", accepted)).toBe("1.0");
    expect(supersededVersion("terms", "1.0", [])).toBeNull();
  });

  it("names the latest earlier version when several were accepted", () => {
    const many = [
      acc("terms", "1.0", "2026-01-01T00:00:00.000Z"),
      acc("terms", "1.1", "2026-06-01T00:00:00.000Z"),
    ];
    expect(agreementStanding("terms", "2.2", many).previous?.version).toBe("1.1");
    expect(supersededVersion("terms", "2.2", many)).toBe("1.1");
  });

  it("another agreement's acceptance never counts, and nothing in force means nothing accepted", () => {
    expect(agreementStanding("dpa", "1.0", accepted).standing).toBe("not_accepted");
    expect(agreementStanding("terms", null, accepted)).toEqual({
      standing: "not_accepted",
      previous: null,
    });
  });
});

describe("method, authority and nature", () => {
  it("knows the two methods and nothing else", () => {
    expect(ACCEPTANCE_METHODS).toEqual(["click_through", "sign_up"]);
    expect(isAcceptanceMethod("sign_up")).toBe(true);
    expect(isAcceptanceMethod("upload")).toBe(false);
  });

  it("records the approved signatory letter as the authority when there is one", () => {
    expect(acceptanceAuthorityOf(true)).toBe("signatory_letter");
    expect(acceptanceAuthorityOf(false)).toBe("console_role");
    expect(isAcceptanceAuthority("console_role")).toBe(true);
    expect(isAcceptanceAuthority("guardian")).toBe(false);
  });

  it("the privacy notice is an acknowledgement, never an agreement (it is not consent)", () => {
    const natures = Object.fromEntries(AGREEMENT_KINDS.map((k) => [k, acceptanceNatureOf(k)]));
    expect(natures).toEqual({
      terms: "agreement",
      dpa: "agreement",
      founding_agreement: "agreement",
      privacy_notice: "acknowledgement",
    });
  });
});

describe("the sign-up DPA", () => {
  it("names the documents' version in force, so a sign-up acceptance hashes the same text", () => {
    expect(dpaDocumentVersion(DPA_VERSION)).toBe(documentsInForce("dpa")?.version);
  });

  it("the pre-record backfill names no version", () => {
    expect(dpaDocumentVersion(DPA_VERSION_PRE_RECORD)).toBeNull();
    expect(dpaDocumentVersion("2.2")).toBeNull();
    expect(dpaDocumentVersion("v2.2")).toBe("2.2");
  });

  it("every in-repo document has a 64-hex hash and a public path", () => {
    const docs: readonly AgreementDocument[] = LEGAL_REGISTRY.documents;
    for (const d of docs) {
      expect(d.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(d.path).toMatch(/^\/legal\//);
    }
  });
});
