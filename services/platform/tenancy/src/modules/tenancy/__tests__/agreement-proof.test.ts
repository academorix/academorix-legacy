import { createHash } from "node:crypto";

import {
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  LEGAL_VERSION,
  legalDocument,
  type LegalRegistry,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  agreementArchive,
  agreementProof,
  csvCell,
  isProofFormat,
  PROOF_COLUMNS,
  PROOF_SCHEMA,
} from "../functions/agreement-proof.function";
import {
  buildRequirements,
  checkAcceptance,
  type AcceptanceRecord,
} from "../../requirements/functions/requirements-view.function";

/*
 * T16 (Legal & Compliance Framework v2.2), the pure parts: re-acceptance when the version in force
 * changes, the archive (older versions stay, the latest in-force one counts) and the proof export
 * (CSV / JSON, UTC, hashes, safe to open in a spreadsheet, the same bytes for the same input). No
 * database: agreement-records.test.ts covers the endpoints, tenant isolation and the audit.
 */

const enDoc = (kind: "terms" | "dpa" | "privacy_notice") =>
  legalDocument(kind, LEGAL_VERSION, "en")!;

const record = (
  over: Partial<AcceptanceRecord> & Pick<AcceptanceRecord, "id">,
): AcceptanceRecord => ({
  kind: "terms",
  version: LEGAL_VERSION,
  locale: "en",
  documentSha256: enDoc("terms").sha256,
  signerUserId: "usr_signer",
  signerName: "Reem Owner",
  signerRole: "owner",
  method: "click_through",
  authority: "console_role",
  supersedesVersion: null,
  acceptedAt: "2026-11-01T10:00:00.000Z",
  orderForm: false,
  ...over,
});

const sha = (c: string) => c.repeat(64);

/** Version 2.2 of the terms put in force (a test registry: the real one moves when it is effective). */
const bumped: LegalRegistry = {
  documents: [
    ...LEGAL_DOCUMENTS,
    {
      kind: "terms",
      version: "2.2",
      locale: "en",
      sha256: sha("a"),
      path: "/legal/terms",
    },
    {
      kind: "terms",
      version: "2.2",
      locale: "ar",
      sha256: sha("b"),
      path: "/legal/terms",
    },
  ],
  inForce: { ...LEGAL_REGISTRY.inForce, terms: "2.2" },
};

const pageInput = (acceptances: AcceptanceRecord[], registry?: LegalRegistry) => ({
  businessType: "academy",
  cardPayments: false,
  foundingOffer: false,
  items: [],
  requests: [],
  business: null,
  registerKnown: true,
  acceptances,
  founding: null,
  pay: null,
  safety: null,
  verifiedAt: null,
  ...(registry ? { registry } : {}),
});

describe("re-acceptance when the version in force changes", () => {
  const accepted = [record({ id: "agc_terms10" })];

  it("today: the accepted version is in force, the item is done and nothing is asked again", () => {
    const terms = buildRequirements(pageInput(accepted)).agreements.find(
      (g) => g.kind === "terms",
    )!;
    expect(terms).toMatchObject({ status: "done", version: LEGAL_VERSION, renewal: null });
    expect(terms.acceptance).toMatchObject({
      method: "click_through",
      authority: "console_role",
      supersedesVersion: null,
    });
  });

  it("after a bump the earlier acceptance stops counting: to do again, naming what was accepted", () => {
    const page = buildRequirements(pageInput(accepted, bumped));
    const terms = page.agreements.find((g) => g.kind === "terms")!;
    expect(terms).toMatchObject({
      status: "todo",
      version: "2.2",
      acceptance: null,
      renewal: { previousVersion: LEGAL_VERSION, previousAcceptedAt: "2026-11-01T10:00:00.000Z" },
    });
    expect(terms.documents.map((d) => d.sha256).sort()).toEqual([sha("a"), sha("b")]);
    // The go-live gate asks for the agreements again.
    expect(page.gate.blocked).toContain("agreements");
  });

  it("an acceptance of the old version is refused once the new one is in force (reload, read again)", () => {
    expect(
      checkAcceptance(
        {
          kind: "terms",
          version: LEGAL_VERSION,
          locale: "en",
          documentSha256: enDoc("terms").sha256,
        },
        null,
        bumped,
      ),
    ).toEqual({ ok: false, refusal: "tenancy_requirements_document_changed" });
    expect(
      checkAcceptance(
        { kind: "terms", version: "2.2", locale: "ar", documentSha256: sha("b") },
        null,
        bumped,
      ),
    ).toEqual({ ok: true, version: "2.2", locale: "ar", sha256: sha("b") });
  });

  it("accepting the new version settles it and the renewal clears", () => {
    const after = [
      ...accepted,
      record({
        id: "agc_terms22",
        version: "2.2",
        documentSha256: sha("a"),
        supersedesVersion: LEGAL_VERSION,
        acceptedAt: "2026-12-01T09:00:00.000Z",
      }),
    ];
    const terms = buildRequirements(pageInput(after, bumped)).agreements.find(
      (g) => g.kind === "terms",
    )!;
    expect(terms).toMatchObject({ status: "done", renewal: null });
    expect(terms.acceptance).toMatchObject({ version: "2.2", supersedesVersion: LEGAL_VERSION });
  });
});

describe("v1.0.3 is material: a v1.0, v1.0.1 or v1.0.2 acceptance is asked again, the record kept (ACA-3058)", () => {
  /** The hash of an in-repo document ("" when there is none, which fails every comparison). */
  const hash = (kind: "terms" | "dpa" | "privacy_notice", version: string, locale: "en" | "ar") =>
    legalDocument(kind, version, locale)?.sha256 ?? "";
  const at = (version: string, kind: "terms" | "dpa" | "privacy_notice", id: string) =>
    record({
      id,
      kind,
      version,
      documentSha256: hash(kind, version, "en"),
      acceptedAt: "2026-11-26T10:00:00.000Z",
    });
  const kinds: readonly ("terms" | "dpa" | "privacy_notice")[] = ["terms", "dpa", "privacy_notice"];
  const accepted = [
    at("1.0", "terms", "agc_t10"),
    at("1.0", "dpa", "agc_d10"),
    at("1.0", "privacy_notice", "agc_p10"),
  ];

  it("v1.0.4 (a non-material correction of v1.0.3) is in force, and an academy that accepted v1.0, v1.0.1 or v1.0.2 is asked again", () => {
    expect(LEGAL_VERSION).toBe("1.0.4");
    for (const version of ["1.0", "1.0.1", "1.0.2"]) {
      const page = buildRequirements(
        pageInput(kinds.map((kind) => at(version, kind, `agc_${kind}_${version}`))),
      );
      for (const kind of kinds) {
        const g = page.agreements.find((a) => a.kind === kind);
        expect(g, `${version} ${kind}`).toMatchObject({
          status: "todo",
          version: "1.0.4",
          acceptance: null,
          renewal: { previousVersion: version, previousAcceptedAt: "2026-11-26T10:00:00.000Z" },
        });
        expect(hash(kind, version, "en")).toMatch(/^[0-9a-f]{64}$/);
        // What a signer is shown now is v1.0.4.
        expect(g?.documents.find((d) => d.locale === "en")?.sha256).toBe(hash(kind, "1.0.4", "en"));
      }
    }
  });

  it("an academy that accepted v1.0.3 is not asked again under v1.0.4 (ACA-3058, the brand in Arabic script)", () => {
    const page = buildRequirements(
      pageInput(kinds.map((kind) => at("1.0.3", kind, `agc_${kind}_1.0.3`))),
    );
    for (const kind of kinds)
      expect(
        page.agreements.find((a) => a.kind === kind),
        kind,
      ).toMatchObject({
        status: "done",
        version: "1.0.4",
        renewal: null,
      });
  });

  it("the archive keeps the v1.0 acceptance, no longer the one in force", () => {
    const archive = agreementArchive(accepted, null, null);
    expect(archive.acceptances.every((r) => !r.inForce && r.version === "1.0")).toBe(true);
    expect(archive.acceptances.map((r) => r.documentPath).sort()).toEqual([
      "/legal/dpa",
      "/legal/privacy",
      "/legal/terms",
    ]);
  });

  it("a new acceptance names v1.0.4 and its hash: v1.0, v1.0.1, v1.0.2 and v1.0.3 are no longer offered", () => {
    for (const version of ["1.0", "1.0.1", "1.0.2", "1.0.3"])
      expect(
        checkAcceptance(
          {
            kind: "terms",
            version,
            locale: "en",
            documentSha256: hash("terms", version, "en"),
          },
          null,
        ),
      ).toEqual({ ok: false, refusal: "tenancy_requirements_document_changed" });
    const v104 = hash("dpa", "1.0.4", "ar");
    expect(
      checkAcceptance({ kind: "dpa", version: "1.0.4", locale: "ar", documentSha256: v104 }, null),
    ).toEqual({ ok: true, version: "1.0.4", locale: "ar", sha256: v104 });
  });

  it("a later material version still asks a v1.0 academy again", () => {
    const terms = buildRequirements(pageInput(accepted, bumped)).agreements.find(
      (g) => g.kind === "terms",
    );
    expect(terms).toMatchObject({
      status: "todo",
      version: "2.2",
      acceptance: null,
      renewal: { previousVersion: "1.0", previousAcceptedAt: "2026-11-26T10:00:00.000Z" },
    });
  });
});

describe("the archive", () => {
  const rows = [
    record({ id: "agc_a", acceptedAt: "2026-11-01T10:00:00.000Z" }),
    record({
      id: "agc_b",
      kind: "privacy_notice",
      documentSha256: enDoc("privacy_notice").sha256,
      acceptedAt: "2026-11-02T10:00:00.000Z",
    }),
    record({
      id: "agc_c",
      kind: "terms",
      version: "2.2",
      documentSha256: sha("a"),
      supersedesVersion: LEGAL_VERSION,
      authority: "signatory_letter",
      acceptedAt: "2026-12-01T09:00:00.000Z",
    }),
  ];

  it("keeps every version newest first, and marks the acceptance in force per agreement", () => {
    const today = agreementArchive(rows, null, null).acceptances;
    expect(today.map((r) => [r.id, r.inForce])).toEqual([
      ["agc_c", false], // 2.2 is not in force yet
      ["agc_b", true],
      ["agc_a", true],
    ]);
    const after = agreementArchive(rows, null, null, bumped).acceptances;
    expect(after.map((r) => [r.id, r.inForce])).toEqual([
      ["agc_c", true],
      ["agc_b", true],
      ["agc_a", false], // archived: still listed, no longer the one that counts
    ]);
  });

  it("names where each version's text is published, and the privacy notice as an acknowledgement", () => {
    const byId = new Map(
      agreementArchive(rows, null, null, bumped).acceptances.map((r) => [r.id, r]),
    );
    expect(byId.get("agc_a")).toMatchObject({ documentPath: "/legal/terms", nature: "agreement" });
    expect(byId.get("agc_b")).toMatchObject({
      documentPath: "/legal/privacy",
      nature: "acknowledgement",
    });
    expect(byId.get("agc_c")).toMatchObject({
      documentPath: "/legal/terms",
      authority: "signatory_letter",
      supersedesVersion: LEGAL_VERSION,
    });
    // A version this release does not carry has no path (never a guessed one).
    expect(agreementArchive(rows, null, null).acceptances[0]!.documentPath).toBeNull();
  });

  it("shows the academy record's founding DPA only while no sign-up acceptance row exists", () => {
    const legacy = {
      version: "v1.0",
      acceptedAt: "2026-10-01T08:00:00.000Z",
      acceptedByUserId: "usr_f",
    };
    expect(agreementArchive(rows, null, legacy).foundingDpa).toEqual({
      ...legacy,
      method: "sign_up",
      // The version the founder accepted (v1.0), not the current one: a recorded acceptance keeps
      // the version it was given (ACA-2547; v1.0.1 is a non-material correction).
      documentVersion: "1.0",
      documentPath: "/legal/dpa",
      recorded: true,
    });
    const preRecord = { version: "v1.0 (pre-record)", acceptedAt: null, acceptedByUserId: null };
    expect(agreementArchive([], null, preRecord).foundingDpa).toMatchObject({
      documentVersion: null,
      recorded: false,
    });
    const signedUp = record({
      id: "agc_su",
      kind: "dpa",
      documentSha256: enDoc("dpa").sha256,
      method: "sign_up",
    });
    expect(agreementArchive([signedUp], null, legacy).foundingDpa).toBeNull();
    expect(agreementArchive([], null, null).foundingDpa).toBeNull();
  });
});

describe("the proof export", () => {
  const meta = { academyId: "ten_academy", generatedAt: "2026-11-27T12:34:56.000Z" };
  const archive = agreementArchive(
    [
      record({ id: "agc_one", signerName: '=HYPERLINK("x")' }),
      record({
        id: "agc_two",
        kind: "dpa",
        documentSha256: enDoc("dpa").sha256,
        method: "sign_up",
        signerName: "Reem, Owner",
        acceptedAt: "2026-11-03T10:00:00.000Z",
      }),
    ],
    null,
    null,
  );

  it("knows CSV and JSON only", () => {
    expect(isProofFormat("csv")).toBe(true);
    expect(isProofFormat("json")).toBe(true);
    expect(isProofFormat("xlsx")).toBe(false);
    expect(isProofFormat(undefined)).toBe(false);
  });

  it("CSV: a header, one line per acceptance, UTC times, hashes, and no formula runs", () => {
    const p = agreementProof("csv", archive, meta);
    const lines = p.content.split("\r\n");
    expect(lines[0]).toBe(PROOF_COLUMNS.join(","));
    expect(lines).toHaveLength(4); // header, two rows, the trailing newline
    expect(lines[1]).toContain(`acceptance,agc_two,ten_academy,dpa,agreement,${LEGAL_VERSION},en`);
    expect(lines[1]).toContain(enDoc("dpa").sha256);
    expect(lines[1]).toContain('"Reem, Owner"');
    expect(lines[1]).toContain(",sign_up,");
    expect(lines[1]).toContain("2026-11-03T10:00:00.000Z");
    expect(lines[2]).toContain(`"'=HYPERLINK(""x"")"`);
    expect(p).toMatchObject({
      filename: "agreement-acceptances-ten_academy-20261127.csv",
      contentType: "text/csv; charset=utf-8",
      count: 2,
      ids: ["agc_two", "agc_one"],
    });
  });

  it("JSON: the schema, the academy, the time, every field, and the file's own SHA-256", () => {
    const p = agreementProof("json", archive, meta);
    const body = JSON.parse(p.content);
    expect(body).toMatchObject({
      schema: PROOF_SCHEMA,
      academyId: "ten_academy",
      generatedAt: meta.generatedAt,
      count: 2,
      foundingDpa: null,
    });
    expect(body.acceptances[0]).toEqual({
      id: "agc_two",
      agreement: "dpa",
      nature: "agreement",
      version: LEGAL_VERSION,
      language: "en",
      documentSha256: enDoc("dpa").sha256,
      documentPath: "/legal/dpa",
      acceptedByUserId: "usr_signer",
      acceptedByName: "Reem, Owner",
      role: "owner",
      authority: "console_role",
      method: "sign_up",
      supersedesVersion: null,
      acceptedAt: "2026-11-03T10:00:00.000Z",
      inForce: true,
      orderForm: false,
    });
    expect(p.sha256).toBe(createHash("sha256").update(p.content, "utf8").digest("hex"));
    expect(p.filename).toBe("agreement-acceptances-ten_academy-20261127.json");
  });

  it("the same input gives the same bytes (a copy can be checked against the audited hash)", () => {
    expect(agreementProof("csv", archive, meta).sha256).toBe(
      agreementProof("csv", archive, meta).sha256,
    );
  });

  it("the founding DPA from the academy record is its own line, with nothing it did not record", () => {
    const withLegacy = agreementArchive([], null, {
      version: "v1.0",
      acceptedAt: "2026-10-01T08:00:00.000Z",
      acceptedByUserId: "usr_f",
    });
    const p = agreementProof("csv", withLegacy, meta);
    expect(p.count).toBe(0);
    expect(p.content.split("\r\n")[1]).toBe(
      "academy_record,,ten_academy,dpa,agreement,v1.0,,,/legal/dpa,usr_f,,,,sign_up,,2026-10-01T08:00:00.000Z,,false",
    );
  });

  it("a CSV cell neutralises formulas and quotes separators", () => {
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("-")).toBe("'-");
    expect(csvCell("@x")).toBe("'@x");
    expect(csvCell('a"b')).toBe('"a""b"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(true)).toBe("true");
  });
});
