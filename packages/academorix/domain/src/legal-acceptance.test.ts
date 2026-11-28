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
  standingVersions,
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

/** A (hypothetical) later terms version, both languages. */
const terms = (
  version: string,
  material: boolean,
  supersedes: string | null,
  c: [string, string],
): AgreementDocument[] => [
  {
    kind: "terms",
    version,
    locale: "en",
    sha256: sha(c[0]),
    path: "/legal/terms",
    material,
    supersedes,
  },
  {
    kind: "terms",
    version,
    locale: "ar",
    sha256: sha(c[1]),
    path: "/legal/terms",
    material,
    supersedes,
  },
];

/** The registry after a (hypothetical) version 2.2 is put in force for the terms. */
const bumped: LegalRegistry = {
  documents: [...LEGAL_DOCUMENTS, ...terms("2.2", true, null, ["a", "b"])],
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
        (d) => d.kind === "terms" && d.locale === "en" && d.version === LEGAL_VERSION,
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

describe("v1.0.1, a non-material correction of v1.0 (CTO ruling on FIG-88, ACA-2547)", () => {
  const KINDS: readonly ("terms" | "dpa" | "privacy_notice")[] = ["terms", "dpa", "privacy_notice"];
  const LOCALES: readonly ("en" | "ar")[] = ["en", "ar"];
  const v10 = [acc("terms", "1.0", "2026-11-26T10:00:00.000Z")];

  it("is the version in force, and v1.0 stays carried as the archive", () => {
    expect(LEGAL_VERSION).toBe("1.0.1");
    for (const kind of KINDS)
      for (const locale of LOCALES) {
        const cur = legalDocument(kind, "1.0.1", locale);
        expect(cur).toMatchObject({ material: false, supersedes: "1.0" });
        expect(legalDocument(kind, "1.0", locale)).toMatchObject({
          material: true,
          supersedes: null,
        });
        expect(legalDocument(kind, "1.0", locale)?.sha256).not.toBe(cur?.sha256);
      }
  });

  it("v1.0 entries are the hashes production published (docs/legal/v1.0/SHA256SUMS at 1867a1d118)", () => {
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

  it("a v1.0 acceptance still stands after v1.0.1 is in force: nobody is asked again", () => {
    expect(standingVersions("terms", LEGAL_VERSION)).toEqual(["1.0.1", "1.0"]);
    for (const kind of KINDS)
      expect(
        agreementStanding(kind, documentsInForce(kind)?.version ?? null, [
          acc(kind, "1.0", "2026-11-26T10:00:00.000Z"),
        ]),
      ).toEqual({ standing: "accepted", previous: null });
    // A new acceptance records v1.0.1; the v1.0 one is never rewritten (it is what was accepted).
    expect(
      agreementStanding("terms", "1.0.1", [acc("terms", "1.0.1", "2026-12-02T09:00:00.000Z")]),
    ).toEqual({ standing: "accepted", previous: null });
  });

  it("a future material version still asks again, the v1.0 and v1.0.1 acceptances alike", () => {
    const material: LegalRegistry = {
      documents: [...LEGAL_DOCUMENTS, ...terms("1.1", true, null, ["c", "d"])],
      inForce: { ...LEGAL_REGISTRY.inForce, terms: "1.1" },
    };
    expect(standingVersions("terms", "1.1", material.documents)).toEqual(["1.1"]);
    expect(agreementStanding("terms", "1.1", v10, material.documents)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0", acceptedAt: "2026-11-26T10:00:00.000Z" },
    });
    const both = [...v10, acc("terms", "1.0.1", "2026-12-02T09:00:00.000Z")];
    expect(agreementStanding("terms", "1.1", both, material.documents)).toEqual({
      standing: "renewal_due",
      previous: { version: "1.0.1", acceptedAt: "2026-12-02T09:00:00.000Z" },
    });
    // A material version that names what it replaces still asks again: `supersedes` counts only
    // on a non-material correction.
    const named = [...LEGAL_DOCUMENTS, ...terms("1.2", true, "1.0.1", ["e", "f"])];
    expect(agreementStanding("terms", "1.2", v10, named).standing).toBe("renewal_due");
  });

  it("a chain of non-material corrections keeps the first acceptance standing, up to a material one", () => {
    const chain = [
      ...LEGAL_DOCUMENTS,
      ...terms("1.0.2", false, "1.0.1", ["1", "2"]),
      ...terms("2.0", true, null, ["3", "4"]),
      ...terms("2.0.1", false, "2.0", ["5", "6"]),
    ];
    expect(standingVersions("terms", "1.0.2", chain)).toEqual(["1.0.2", "1.0.1", "1.0"]);
    expect(agreementStanding("terms", "1.0.2", v10, chain).standing).toBe("accepted");
    expect(standingVersions("terms", "2.0.1", chain)).toEqual(["2.0.1", "2.0"]);
    expect(agreementStanding("terms", "2.0.1", v10, chain).standing).toBe("renewal_due");
    // A loop in the data ends instead of spinning.
    const loop = [
      ...terms("9.1", false, "9.2", ["7", "8"]),
      ...terms("9.2", false, "9.1", ["9", "0"]),
    ];
    expect(standingVersions("terms", "9.1", loop)).toEqual(["9.1", "9.2"]);
  });

  it("every language of a version agrees on whether it is material and what it corrects", () => {
    const byVersion = new Map<string, string>();
    for (const d of LEGAL_DOCUMENTS) {
      const key = `${d.kind}@${d.version}`;
      const note = JSON.stringify({ material: d.material, supersedes: d.supersedes });
      expect(byVersion.get(key) ?? note, key).toBe(note);
      byVersion.set(key, note);
    }
    // A correction is never material, and corrects a version this release carries.
    const corrections = LEGAL_DOCUMENTS.filter((d) => d.supersedes !== null);
    expect(corrections.length).toBe(6);
    for (const d of corrections) {
      expect(d.material, `${d.kind}@${d.version}`).toBe(false);
      expect(
        legalDocument(d.kind, d.supersedes ?? "", d.locale),
        `${d.kind}@${d.version}`,
      ).not.toBeNull();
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
    expect(DPA_VERSION).toBe("v1.0.1");
    expect(dpaDocumentVersion(DPA_VERSION)).toBe(documentsInForce("dpa")?.version);
  });

  it("an academy founded under v1.0 keeps its word, and its DPA still stands under v1.0.1", () => {
    expect(dpaDocumentVersion("v1.0")).toBe("1.0");
    expect(standingVersions("dpa", LEGAL_VERSION)).toContain(dpaDocumentVersion("v1.0"));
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
