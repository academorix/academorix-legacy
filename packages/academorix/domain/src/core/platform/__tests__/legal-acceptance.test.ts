import { describe, expect, it } from "vitest";

import {
  acceptanceSatisfies,
  LEGAL_VERSIONS,
  materialVersionOf,
  satisfyingAcceptance,
  satisfyingVersions,
  type LegalVersionInfo,
} from "../legal-acceptance";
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
  LEGAL_MATERIAL_VERSION,
  LEGAL_REGISTRY,
  LEGAL_VERSION,
  legalDocument,
  supersededVersion,
  type AcceptedVersion,
  type AgreementDocument,
  type LegalRegistry,
} from "../requirements";
import { DPA_VERSION, DPA_VERSION_PRE_RECORD } from "../signup";

/*
 * Versioned acceptance (Legal & Compliance Framework v2.2, T16): the version in force, re-acceptance
 * when it changes, method, authority and the privacy acknowledgement's nature.
 */

const sha = (c: string) => c.repeat(64);

/** A (hypothetical) later terms version, both languages. */
const terms = (version: string, c: [string, string]): AgreementDocument[] => [
  { kind: "terms", version, locale: "en", sha256: sha(c[0]), path: "/legal/terms" },
  { kind: "terms", version, locale: "ar", sha256: sha(c[1]), path: "/legal/terms" },
];

/** The legal versions with (hypothetical) later ones added: `LEGAL_VERSIONS` says what each corrects. */
const withVersions = (...more: LegalVersionInfo[]): readonly LegalVersionInfo[] => [
  ...LEGAL_VERSIONS,
  ...more,
];

/** The registry after a (hypothetical) version 2.2 is put in force for the terms. */
const bumped: LegalRegistry = {
  documents: [...LEGAL_DOCUMENTS, ...terms("2.2", ["a", "b"])],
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
      LEGAL_DOCUMENTS.find(
        (d) => d.kind === "terms" && d.version === LEGAL_VERSION && d.locale === "en",
      )?.sha256,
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

  it("a correction that is not material keeps the earlier acceptance: no renewal (ACA-2547)", () => {
    expect(agreementStanding("terms", "1.0.1", accepted)).toEqual({
      standing: "accepted",
      previous: null,
    });
    // The founding agreement is a platform setting: only its exact version counts.
    const founding = [acc("founding_agreement", "1.0", "2026-11-01T10:00:00.000Z")];
    expect(agreementStanding("founding_agreement", "1.0.1", founding).standing).toBe("renewal_due");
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

describe("v1.0.1 and v1.0.2, non-material changes (CTO ruling on FIG-88, ACA-2547; owner, ACA-2753)", () => {
  const KINDS: readonly ("terms" | "dpa" | "privacy_notice")[] = ["terms", "dpa", "privacy_notice"];
  const LOCALES: readonly ("en" | "ar")[] = ["en", "ar"];
  const v10 = [acc("terms", "1.0", "2026-11-26T10:00:00.000Z")];

  it("v1.0.6 is the version in force, and v1.0 to v1.0.5 stay carried as the archive", () => {
    expect(LEGAL_VERSION).toBe("1.0.6");
    for (const kind of KINDS)
      for (const locale of LOCALES) {
        expect(legalDocument(kind, "1.0.5", locale)?.version).toBe("1.0.5");
        expect(legalDocument(kind, "1.0.4", locale)?.version).toBe("1.0.4");
        expect(legalDocument(kind, "1.0.3", locale)?.version).toBe("1.0.3");
        const cur = legalDocument(kind, "1.0.2", locale);
        expect(cur?.version).toBe("1.0.2");
        expect(legalDocument(kind, "1.0.1", locale)?.version).toBe("1.0.1");
        expect(legalDocument(kind, "1.0", locale)?.version).toBe("1.0");
        expect(legalDocument(kind, "1.0", locale)?.sha256).not.toBe(cur?.sha256);
      }
    // v1.0.1 corrects v1.0 and v1.0.2 changes v1.0.1, neither materially; v1.0 is the first, material version.
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.1")).toMatchObject({
      material: false,
      supersedes: "1.0",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.2")).toMatchObject({
      material: false,
      supersedes: "1.0.1",
    });
    // v1.0.4 (ACA-3058) writes the brand in Arabic script: a non-material correction of v1.0.3.
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.4")).toMatchObject({
      material: false,
      supersedes: "1.0.3",
    });
    // v1.0.5 (ACA-3137) moves the hosting to Helsinki, Finland, for now: a material version.
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.5")).toMatchObject({
      material: true,
      supersedes: "1.0.4",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0")).toMatchObject({
      material: true,
      supersedes: null,
    });
  });

  it("v1.0 entries are the hashes production published (apps/academorix/docs/src/internal/policies/legal/v1.0/SHA256SUMS at 1867a1d118)", () => {
    const v1 = Object.fromEntries(
      LEGAL_DOCUMENTS.filter((d) => d.version === "1.0").map((d) => [
        `${d.kind}.${d.locale}`,
        d.sha256,
      ]),
    );
    expect(v1).toEqual({
      "terms.en": "8892da38a29c3b6f9f618f49644c49faefd05925a406f4a808904aad0070caf2",
      "terms.ar": "db2e11ed84d9b67617a0002a04bf7f66f671e66aac0bda853191aad821ad969b",
      "dpa.en": "f3f13e94aaa19dffe04a1dd65fc2a3c47cde4c18fbc805450d519b64d7ab78b5",
      "dpa.ar": "4567ea3af205e52b2f32b755ac71c9a100336e2de6c0ada7980a03905c659d56",
      "privacy_notice.en": "086530d025da7c9316c869d43ad64988e972db4c39a395c520d8ad47d84db2e3",
      "privacy_notice.ar": "eae7096a030e0f5594b991a12e6633de4c5429a3cfe615500b416de47a8c0162",
    });
  });

  it("a v1.0 acceptance stood under v1.0.2 (the archive): nobody was asked again", () => {
    expect(satisfyingVersions("1.0.2")).toEqual(["1.0.2", "1.0.1", "1.0"]);
    for (const kind of KINDS)
      expect(
        agreementStanding(kind, "1.0.2", [acc(kind, "1.0", "2026-11-26T10:00:00.000Z")]),
      ).toEqual({ standing: "accepted", previous: null });
    // A new acceptance records v1.0.2; the v1.0 one is never rewritten (it is what was accepted).
    expect(
      agreementStanding("terms", "1.0.2", [acc("terms", "1.0.2", "2026-12-02T09:00:00.000Z")]),
    ).toEqual({ standing: "accepted", previous: null });
  });

  it("a future material version still asks again, the v1.0 and v1.0.1 acceptances alike", () => {
    const material = withVersions({ version: "1.1", material: true, supersedes: null });
    expect(satisfyingVersions("1.1", material)).toEqual(["1.1"]);
    expect(agreementStanding("terms", "1.1", v10, material)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0", acceptedAt: "2026-11-26T10:00:00.000Z" },
    });
    const both = [...v10, acc("terms", "1.0.1", "2026-12-02T09:00:00.000Z")];
    expect(agreementStanding("terms", "1.1", both, material)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0.1", acceptedAt: "2026-12-02T09:00:00.000Z" },
    });
    // A material version that names what it replaces still asks again: `supersedes` counts only
    // on a non-material correction.
    const named = withVersions({ version: "1.2", material: true, supersedes: "1.0.1" });
    expect(agreementStanding("terms", "1.2", v10, named).standing).toBe("renewal_due");
  });

  it("a chain of non-material corrections keeps the first acceptance standing, up to a material one", () => {
    const chain = withVersions(
      { version: "1.0.4", material: false, supersedes: "1.0.3" },
      { version: "2.0", material: true, supersedes: null },
      { version: "2.0.1", material: false, supersedes: "2.0" },
    );
    // v1.0.3 (ACA-3058) is material, so the chain from 1.0.4 stops there.
    expect(satisfyingVersions("1.0.4", chain)).toEqual(["1.0.4", "1.0.3"]);
    expect(agreementStanding("terms", "1.0.4", v10, chain).standing).toBe("renewal_due");
    expect(
      agreementStanding(
        "terms",
        "1.0.4",
        [acc("terms", "1.0.3", "2026-12-03T10:00:00.000Z")],
        chain,
      ).standing,
    ).toBe("accepted");
    expect(satisfyingVersions("1.0.2", chain)).toEqual(["1.0.2", "1.0.1", "1.0"]);
    expect(agreementStanding("terms", "1.0.2", v10, chain).standing).toBe("accepted");
    expect(satisfyingVersions("2.0.1", chain)).toEqual(["2.0.1", "2.0"]);
    expect(agreementStanding("terms", "2.0.1", v10, chain).standing).toBe("renewal_due");
    // A loop in the data ends instead of spinning.
    const loop: readonly LegalVersionInfo[] = [
      { version: "9.1", material: false, supersedes: "9.2" },
      { version: "9.2", material: false, supersedes: "9.1" },
    ];
    expect(satisfyingVersions("9.1", loop)).toEqual(["9.1", "9.2"]);
  });

  it("every correction is not material and corrects a version this release carries, in every language", () => {
    // Material or not is a property of the version (`LEGAL_VERSIONS`), so every language agrees.
    const corrections = LEGAL_VERSIONS.filter((v) => v.supersedes !== null && !v.material);
    expect(corrections.map((v) => v.version)).toEqual(["1.0.1", "1.0.2", "1.0.4"]);
    for (const v of corrections) {
      expect(v.material, v.version).toBe(false);
      for (const kind of KINDS)
        for (const locale of LOCALES) {
          expect(legalDocument(kind, v.version, locale), `${kind}@${v.version}`).not.toBeNull();
          expect(
            legalDocument(kind, v.supersedes ?? "", locale),
            `${kind}@${v.version}`,
          ).not.toBeNull();
        }
    }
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
    expect(DPA_VERSION).toBe("v1.0.6");
    expect(dpaDocumentVersion(DPA_VERSION)).toBe(documentsInForce("dpa")?.version);
  });

  it("an academy founded under v1.0, v1.0.1 or v1.0.2 keeps its word; under v1.0.3 (material) it is asked again; v1.0.5 (material) asks a v1.0.3 or v1.0.4 academy again", () => {
    expect(dpaDocumentVersion("v1.0")).toBe("1.0");
    expect(dpaDocumentVersion("v1.0.1")).toBe("1.0.1");
    expect(dpaDocumentVersion("v1.0.2")).toBe("1.0.2");
    expect(satisfyingVersions("1.0.2")).toContain(dpaDocumentVersion("v1.0"));
    expect(satisfyingVersions("1.0.2")).toContain(dpaDocumentVersion("v1.0.1"));
    for (const word of ["v1.0", "v1.0.1", "v1.0.2"])
      expect(satisfyingVersions(LEGAL_VERSION)).not.toContain(dpaDocumentVersion(word));
    // v1.0.4 is a non-material correction of v1.0.3: an academy founded under v1.0.3 was not asked again.
    expect(dpaDocumentVersion("v1.0.3")).toBe("1.0.3");
    expect(satisfyingVersions("1.0.4")).toContain(dpaDocumentVersion("v1.0.3"));
    // v1.0.5 (the interim EU hosting, ACA-3137) is material: both are asked again.
    for (const word of ["v1.0.3", "v1.0.4"])
      expect(satisfyingVersions(LEGAL_VERSION)).not.toContain(dpaDocumentVersion(word));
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

/*
 * Non-material corrections (ACA-2547): which recorded acceptance still satisfies the version in force.
 */
/** A recorded acceptance as tenancy stores it (version and hash as accepted, never rewritten). */
const recorded = (kind: string, version: string, acceptedAt: string) => ({
  kind,
  version,
  acceptedAt,
  documentSha256: legalDocument("terms", version, "en")?.sha256 ?? "founding",
});

/** A later material version, as a future legal release would add it. */
const WITH_MATERIAL: readonly LegalVersionInfo[] = [
  ...LEGAL_VERSIONS,
  { version: "1.1", material: true, supersedes: "1.0.1" },
];

describe("legal versions (ACA-2547)", () => {
  it("v1.0.5 is current and material; v1.0.4 a non-material correction of v1.0.3, which is material; v1.0.2 a non-material change of v1.0.1, itself a non-material correction of v1.0", () => {
    expect(LEGAL_VERSIONS.map((v) => v.version)).toEqual([
      "1.0",
      "1.0.1",
      "1.0.2",
      "1.0.3",
      "1.0.4",
      "1.0.5",
      "1.0.6",
    ]);
    expect(LEGAL_VERSIONS[LEGAL_VERSIONS.length - 1]?.version).toBe(LEGAL_VERSION);
    // The Hetzner hosting (ACA-4070, 9 Dec 2026): a new provider and place, material.
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.6")).toEqual({
      version: "1.0.6",
      material: true,
      supersedes: "1.0.5",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.5")).toEqual({
      version: "1.0.5",
      material: true,
      supersedes: "1.0.4",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.4")).toEqual({
      version: "1.0.4",
      material: false,
      supersedes: "1.0.3",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.3")).toEqual({
      version: "1.0.3",
      material: true,
      supersedes: "1.0.2",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.2")).toEqual({
      version: "1.0.2",
      material: false,
      supersedes: "1.0.1",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0.1")).toEqual({
      version: "1.0.1",
      material: false,
      supersedes: "1.0",
    });
    expect(LEGAL_VERSIONS.find((v) => v.version === "1.0")?.material).toBe(true);
  });
  it("every version an academy can accept is listed", () => {
    const listed = new Set(LEGAL_VERSIONS.map((v) => v.version));
    for (const d of LEGAL_DOCUMENTS) expect(listed.has(d.version), d.version).toBe(true);
  });
  it("satisfying versions follow non-material corrections back, and stop at a material one", () => {
    expect(satisfyingVersions("1.0.5")).toEqual(["1.0.5"]);
    expect(satisfyingVersions("1.0.4")).toEqual(["1.0.4", "1.0.3"]);
    expect(satisfyingVersions("1.0.3")).toEqual(["1.0.3"]);
    expect(satisfyingVersions("1.0.2")).toEqual(["1.0.2", "1.0.1", "1.0"]);
    expect(satisfyingVersions("1.0.1")).toEqual(["1.0.1", "1.0"]);
    expect(satisfyingVersions("1.0")).toEqual(["1.0"]);
    expect(satisfyingVersions("1.1", WITH_MATERIAL)).toEqual(["1.1"]);
    const corrected: readonly LegalVersionInfo[] = [
      ...WITH_MATERIAL,
      { version: "1.1.1", material: false, supersedes: "1.1" },
    ];
    expect(satisfyingVersions("1.1.1", corrected)).toEqual(["1.1.1", "1.1"]);
    expect(satisfyingVersions("9.9")).toEqual(["9.9"]);
  });
});

describe("re-acceptance (ACA-2547)", () => {
  it("v1.0.3 (the AI route, ACA-3058) and v1.0.5 (the interim EU hosting, ACA-3137) are material: no earlier acceptance satisfies them; v1.0.4 was a non-material correction of v1.0.3", () => {
    expect(LEGAL_VERSION).toBe("1.0.6");
    for (const v of ["1.0", "1.0.1", "1.0.2"]) {
      expect(acceptanceSatisfies(v, LEGAL_VERSION, true), v).toBe(false);
      expect(acceptanceSatisfies(v, "1.0.3", true), v).toBe(false);
    }
    expect(acceptanceSatisfies("1.0.3", "1.0.3", true)).toBe(true);
    // v1.0.4 (the brand in Arabic script) was not material: a v1.0.3 acceptance counted under it.
    expect(acceptanceSatisfies("1.0.3", "1.0.4", true)).toBe(true);
    // v1.0.5 is material: neither a v1.0.3 nor a v1.0.4 acceptance counts; a v1.0.5 one does.
    expect(acceptanceSatisfies("1.0.3", LEGAL_VERSION, true)).toBe(false);
    expect(acceptanceSatisfies("1.0.4", LEGAL_VERSION, true)).toBe(false);
    expect(acceptanceSatisfies("1.0.5", "1.0.5", true)).toBe(true);
    // v1.0.6 (the Hetzner hosting, ACA-4070) is material too: a v1.0.5 acceptance does not count; a v1.0.6 one does.
    expect(acceptanceSatisfies("1.0.5", LEGAL_VERSION, true)).toBe(false);
    expect(acceptanceSatisfies("1.0.6", LEGAL_VERSION, true)).toBe(true);
    expect(
      agreementStanding("terms", LEGAL_VERSION, [acc("terms", "1.0.6", "2026-12-09T16:00:00Z")]),
    ).toEqual({ standing: "accepted", previous: null });
    expect(
      agreementStanding("terms", LEGAL_VERSION, [acc("terms", "1.0.4", "2026-12-03T10:00:00Z")]),
    ).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0.4", acceptedAt: "2026-12-03T10:00:00Z" },
    });
    const old = [
      recorded("terms", "1.0", "2026-11-25T10:00:00Z"),
      recorded("terms", "1.0.2", "2026-12-01T10:00:00Z"),
    ];
    expect(satisfyingAcceptance("terms", LEGAL_VERSION, old, true)).toBeNull();
    expect(
      agreementStanding("terms", LEGAL_VERSION, [
        acc("terms", "1.0", "2026-11-25T10:00:00Z"),
        acc("terms", "1.0.2", "2026-12-01T10:00:00Z"),
      ]),
    ).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0.2", acceptedAt: "2026-12-01T10:00:00Z" },
    });
  });
  it("a v1.0 acceptance still satisfied while v1.0.2 was current: no forced re-acceptance then", () => {
    expect(acceptanceSatisfies("1.0", "1.0.2", true)).toBe(true);
    expect(acceptanceSatisfies("1.0.1", "1.0.2", true)).toBe(true);
    const v10 = recorded("terms", "1.0", "2026-11-25T10:00:00Z");
    const got = satisfyingAcceptance("terms", "1.0.2", [v10], true);
    // The record is the one stored: the version and hash the person accepted (v1.0's).
    expect(got).toBe(v10);
    expect(got?.version).toBe("1.0");
    expect(got?.documentSha256).toBe(legalDocument("terms", "1.0", "en")?.sha256);
  });
  it("a future material version still requires acceptance", () => {
    expect(acceptanceSatisfies("1.0", "1.1", true, WITH_MATERIAL)).toBe(false);
    expect(acceptanceSatisfies("1.0.1", "1.1", true, WITH_MATERIAL)).toBe(false);
    expect(acceptanceSatisfies("1.1", "1.1", true, WITH_MATERIAL)).toBe(true);
    const old = [
      recorded("terms", "1.0", "2026-11-25T10:00:00Z"),
      recorded("terms", "1.0.1", "2026-12-02T10:00:00Z"),
    ];
    expect(satisfyingAcceptance("terms", "1.1", old, true, WITH_MATERIAL)).toBeNull();
  });
  it("the latest satisfying acceptance of the same kind counts", () => {
    const list = [
      recorded("terms", "1.0", "2026-11-25T10:00:00Z"),
      recorded("terms", "1.0.1", "2026-12-02T10:00:00Z"),
      recorded("dpa", "1.0.1", "2026-12-03T10:00:00Z"),
    ];
    expect(satisfyingAcceptance("terms", "1.0.2", list, true)?.version).toBe("1.0.1");
    expect(satisfyingAcceptance("privacy_notice", "1.0.2", list, true)).toBeNull();
    expect(satisfyingAcceptance("terms", null, list, true)).toBeNull();
  });
  it("the founding agreement (a platform setting) counts only at its exact version", () => {
    expect(acceptanceSatisfies("1.0", "1.0.1", false)).toBe(false);
    expect(acceptanceSatisfies("1.0.1", "1.0.1", false)).toBe(true);
    const signed = recorded("founding_agreement", "1.0", "2026-11-25T10:00:00Z");
    expect(satisfyingAcceptance("founding_agreement", "1.0.1", [signed], false)).toBeNull();
  });
});

/*
 * v1.0.2 (ACA-2753): the Terms' trial clause and the "pilot agreement" naming. Not material (owner, 29 Nov
 * 2026): nobody who accepted v1.0 or v1.0.1 is asked again, and a new member accepts v1.0.2 and its hash.
 * Pure: it runs against the real `LEGAL_VERSIONS` and `LEGAL_DOCUMENTS`.
 */
describe("v1.0.2 is not material: no re-accept prompt (ACA-2753)", () => {
  const KINDS = ["terms", "dpa", "privacy_notice"] as const;
  /** v1.0.2 is the archive since v1.0.3 (ACA-3058); its own rules are read at its version. */
  const V102 = "1.0.2";
  /** The SHA-256 of `apps/academorix/docs/src/internal/policies/legal/v1.0.2/terms.<locale>.md` (SHA256SUMS). */
  const TERMS_V102 = {
    en: "e83a1eca36cd2a1983576c57eaa525941e0b8444e300201df06d4f9c50150f8a",
    ar: "5c218f4b31f3c2aaa017a6ff3685cb3328bb17cc7cef660f6822dbe7e00ea275",
  };

  it("was the version in force until v1.0.3, not material, and supersedes v1.0.1", () => {
    expect(LEGAL_VERSIONS.find((v) => v.version === V102)).toEqual({
      version: "1.0.2",
      material: false,
      supersedes: "1.0.1",
    });
    for (const kind of KINDS) expect(legalDocument(kind, V102, "en")?.version).toBe("1.0.2");
  });

  it("a member who accepted v1.0.1 stands as accepted under v1.0.2: not renewal due, never asked again", () => {
    for (const kind of KINDS) {
      const accepted = [acc(kind, "1.0.1", "2026-12-02T09:00:00.000Z")];
      expect(agreementStanding(kind, V102, accepted)).toEqual({
        standing: "accepted",
        previous: null,
      });
      expect(acceptanceSatisfies("1.0.1", V102, true)).toBe(true);
    }
    // The record counts as stored: the version and hash the person accepted, not rewritten.
    const stored = recorded("terms", "1.0.1", "2026-12-02T09:00:00.000Z");
    const got = satisfyingAcceptance("terms", V102, [stored], true);
    expect(got).toBe(stored);
    expect(got?.version).toBe("1.0.1");
    expect(got?.documentSha256).toBe(legalDocument("terms", "1.0.1", "en")?.sha256);
  });

  it("a member who accepted v1.0 stands as accepted under v1.0.2 too, through v1.0.1", () => {
    for (const kind of KINDS)
      expect(agreementStanding(kind, V102, [acc(kind, "1.0", "2026-11-26T10:00:00.000Z")])).toEqual(
        { standing: "accepted", previous: null },
      );
    const stored = recorded("terms", "1.0", "2026-11-26T10:00:00.000Z");
    expect(satisfyingAcceptance("terms", V102, [stored], true)).toBe(stored);
  });

  it("a new member has nothing accepted, then accepts and records v1.0.2 with its hash", () => {
    for (const kind of KINDS)
      expect(agreementStanding(kind, V102, [])).toEqual({
        standing: "not_accepted",
        previous: null,
      });
    for (const locale of ["en", "ar"] as const) {
      const shown = legalDocument("terms", V102, locale);
      // What the signer is shown is the v1.0.2 Terms, named by the hash of its approved source.
      expect(shown?.version).toBe("1.0.2");
      expect(shown?.sha256).toBe(TERMS_V102[locale]);
      const made = {
        ...acc("terms", shown?.version ?? "", "2026-12-03T10:00:00.000Z"),
        documentSha256: shown?.sha256 ?? "",
      };
      expect(made).toMatchObject({ version: "1.0.2", documentSha256: TERMS_V102[locale] });
      expect(satisfyingAcceptance("terms", V102, [made], true)).toBe(made);
      expect(agreementStanding("terms", V102, [made])).toEqual({
        standing: "accepted",
        previous: null,
      });
    }
  });

  it("only the Terms changed: the privacy notice and the DPA hash as in v1.0.1, the Terms do not", () => {
    for (const locale of ["en", "ar"] as const) {
      expect(legalDocument("terms", "1.0.2", locale)?.sha256).not.toBe(
        legalDocument("terms", "1.0.1", locale)?.sha256,
      );
      for (const kind of ["dpa", "privacy_notice"] as const)
        expect(legalDocument(kind, "1.0.2", locale)?.sha256).toBe(
          legalDocument(kind, "1.0.1", locale)?.sha256,
        );
    }
  });

  it("a future material version still asks everyone again, v1.0.2 acceptances included", () => {
    const material = withVersions({ version: "1.1", material: true, supersedes: "1.0.2" });
    const accepted = [acc("terms", "1.0.2", "2026-12-03T10:00:00.000Z")];
    expect(agreementStanding("terms", "1.1", accepted, material)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0.2", acceptedAt: "2026-12-03T10:00:00.000Z" },
    });
  });
});

/*
 * Only a material version asks again (CTO ruling of 3 Dec 2026, ACA-3953): every row declares
 * `material`, and the academy re-acceptance key (the material version the one in force rests on)
 * moves only on a material version.
 */
describe("only a material legal version asks academies again (ACA-3953)", () => {
  it("every LEGAL_VERSIONS row declares material, and every non-first row names what it supersedes", () => {
    for (const [i, v] of LEGAL_VERSIONS.entries()) {
      expect(Object.keys(v).sort(), v.version).toEqual(["material", "supersedes", "version"]);
      expect(typeof v.material, v.version).toBe("boolean");
      const previous = i === 0 ? null : (LEGAL_VERSIONS[i - 1]?.version ?? null);
      expect(v.supersedes, v.version).toBe(previous);
    }
  });

  it("with the real table the key is v1.0.6, the newest material version and the one in force", () => {
    expect(LEGAL_VERSION).toBe("1.0.6");
    expect(materialVersionOf(LEGAL_VERSION)).toBe("1.0.6");
    expect(LEGAL_MATERIAL_VERSION).toBe("1.0.6");
    expect(materialVersionOf("1.0.5")).toBe("1.0.5");
    expect(materialVersionOf("1.0.4")).toBe("1.0.3");
    const newestMaterial = [...LEGAL_VERSIONS].reverse().find((v) => v.material)?.version;
    expect(LEGAL_MATERIAL_VERSION).toBe(newestMaterial);
    expect(materialVersionOf("1.0.3")).toBe("1.0.3");
    expect(materialVersionOf("1.0.2")).toBe("1.0");
    expect(materialVersionOf("1.0.1")).toBe("1.0");
    expect(materialVersionOf("1.0")).toBe("1.0");
    expect(materialVersionOf("9.9")).toBe("9.9");
  });

  it("a non-material bump keeps the key and asks no academy again", () => {
    const table = withVersions({ version: "1.0.7", material: false, supersedes: LEGAL_VERSION });
    expect(materialVersionOf("1.0.7", table)).toBe(LEGAL_MATERIAL_VERSION);
    for (const accepted of ["1.0.6"])
      expect(
        agreementStanding("dpa", "1.0.7", [acc("dpa", accepted, "2026-12-02T10:00:00Z")], table),
        accepted,
      ).toEqual({ standing: "accepted", previous: null });
  });

  it("a material bump moves the key and asks every academy again", () => {
    const table = withVersions({ version: "1.1", material: true, supersedes: LEGAL_VERSION });
    expect(materialVersionOf("1.1", table)).toBe("1.1");
    expect(materialVersionOf("1.1", table)).not.toBe(LEGAL_MATERIAL_VERSION);
    for (const accepted of ["1.0.3", "1.0.4"])
      expect(
        agreementStanding("dpa", "1.1", [acc("dpa", accepted, "2026-12-02T10:00:00Z")], table),
        accepted,
      ).toEqual({
        standing: "renewal_due",
        previous: { version: accepted, acceptedAt: "2026-12-02T10:00:00Z" },
      });
  });
});
