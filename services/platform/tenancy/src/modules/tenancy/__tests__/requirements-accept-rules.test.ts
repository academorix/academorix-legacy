/**
 * @file requirements-accept-rules.test.ts
 * @description ACA-2585, the pure rules behind the console Requirements centre: who may accept is the
 * server's answer (`canAccept`, off unless the endpoint says so), the terms and the DPA stand apart,
 * a version change asks again, nothing is ticked for an academy that accepted nothing, and the
 * version check refuses every near miss (mutation tests: each line of `checkAcceptance` has a case
 * that fails if it is removed or loosened). No database, no Encore.
 */
import {
  LEGAL_DOCUMENTS,
  LEGAL_REGISTRY,
  LEGAL_VERSION,
  legalDocument,
  type AgreementDocument,
  type AgreementKind,
  type LegalRegistry,
} from "@academorix/domain";
import { describe, expect, it } from "vitest";

import {
  buildRequirements,
  checkAcceptance,
  NO_ACTIONS,
  type AcceptanceRecord,
  type AgreementWire,
  type FoundingAgreementDoc,
  type RequirementsInput,
  type RequirementsWire,
} from "../../requirements/functions/requirements-view.function";

/** The value, or a test failure naming what was missing (no non-null assertions). */
function must<T>(v: T | null | undefined, what: string): T {
  if (v === null || v === undefined) throw new Error(`missing: ${what}`);
  return v;
}

const inRepo = (kind: Exclude<AgreementKind, "founding_agreement">, locale: "en" | "ar" = "en") =>
  must(legalDocument(kind, LEGAL_VERSION, locale), `${kind} ${locale}`);

const record = (
  over: Partial<AcceptanceRecord> & Pick<AcceptanceRecord, "id" | "kind">,
): AcceptanceRecord => ({
  version: LEGAL_VERSION,
  locale: "en",
  documentSha256: inRepo("terms").sha256,
  signerUserId: "usr_signer",
  signerName: "Reem Owner",
  signerRole: "owner",
  method: "click_through",
  authority: "console_role",
  supersedesVersion: null,
  acceptedAt: "2026-11-20T09:00:00.000Z",
  orderForm: false,
  ...over,
});

const input = (
  acceptances: AcceptanceRecord[],
  over: Partial<RequirementsInput> = {},
): RequirementsInput => ({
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
  ...over,
});

const agreement = (page: RequirementsWire, kind: AgreementKind): AgreementWire =>
  must(
    page.agreements.find((g) => g.kind === kind),
    `agreement ${kind}`,
  );

const sha = (c: string) => c.repeat(64);

/** A material version of the DPA only, put in force (the terms stay where they are). */
const dpaBumped: LegalRegistry = {
  documents: [
    ...LEGAL_DOCUMENTS,
    ...(["en", "ar"] as const).map((locale): AgreementDocument => ({
      kind: "dpa",
      version: "2.0",
      locale,
      sha256: sha(locale === "en" ? "c" : "d"),
      path: "/legal/dpa",
    })),
  ],
  inForce: { ...LEGAL_REGISTRY.inForce, dpa: "2.0" },
};

const founding = (version: string, c = "e"): FoundingAgreementDoc => ({
  version,
  sha256: sha(c),
  path: "/legal/founding",
});

describe("who may accept is the server's answer", () => {
  it("a page built without a viewer offers no action (fail closed)", () => {
    expect(buildRequirements(input([])).canAccept).toBe(false);
    expect(buildRequirements(input([]), NO_ACTIONS).canAccept).toBe(false);
  });

  it("the endpoint's answer is passed through as it is", () => {
    expect(buildRequirements(input([]), { canAccept: true }).canAccept).toBe(true);
    expect(buildRequirements(input([]), { canAccept: false }).canAccept).toBe(false);
  });
});

describe("nothing is pre-ticked", () => {
  it("an academy that accepted nothing has every agreement to do, with no acceptance and no renewal", () => {
    const page = buildRequirements(input([]), { canAccept: true });
    expect(page.agreements.map((g) => g.kind)).toEqual(["terms", "dpa", "privacy_notice"]);
    for (const g of page.agreements)
      expect(g).toMatchObject({ status: "todo", acceptance: null, renewal: null });
    expect(page.gate).toMatchObject({ open: false, firstOpen: "terms" });
    expect(page.gate.blocked).toContain("agreements");
  });
});

describe("the terms and the DPA are separate acceptances", () => {
  it("accepting the terms leaves the DPA to do", () => {
    const page = buildRequirements(input([record({ id: "agc_t", kind: "terms" })]));
    expect(agreement(page, "terms").status).toBe("done");
    expect(agreement(page, "dpa")).toMatchObject({ status: "todo", acceptance: null });
    expect(page.gate.blocked).toContain("agreements");
  });

  it("accepting the DPA leaves the terms to do", () => {
    const page = buildRequirements(
      input([record({ id: "agc_d", kind: "dpa", documentSha256: inRepo("dpa").sha256 })]),
    );
    expect(agreement(page, "dpa").status).toBe("done");
    expect(agreement(page, "terms")).toMatchObject({ status: "todo", acceptance: null });
  });

  it("an acceptance of one kind never counts for another, even with the same version", () => {
    const page = buildRequirements(input([record({ id: "agc_t", kind: "terms" })]));
    expect(agreement(page, "privacy_notice").acceptance).toBeNull();
    expect(agreement(page, "dpa").acceptance).toBeNull();
  });

  it("all three accepted: the agreements group of the gate is open", () => {
    const page = buildRequirements(
      input([
        record({ id: "agc_t", kind: "terms" }),
        record({ id: "agc_d", kind: "dpa", documentSha256: inRepo("dpa").sha256 }),
        record({
          id: "agc_p",
          kind: "privacy_notice",
          documentSha256: inRepo("privacy_notice").sha256,
        }),
      ]),
    );
    expect(page.gate.blocked).not.toContain("agreements");
  });
});

describe("a version change asks again, per agreement", () => {
  const both = [
    record({ id: "agc_t", kind: "terms" }),
    record({ id: "agc_d", kind: "dpa", documentSha256: inRepo("dpa").sha256 }),
  ];

  it("a new material DPA re-asks the DPA only, naming what was accepted before", () => {
    const page = buildRequirements(input(both, { registry: dpaBumped }));
    expect(agreement(page, "dpa")).toMatchObject({
      status: "todo",
      version: "2.0",
      acceptance: null,
      renewal: { previousVersion: LEGAL_VERSION, previousAcceptedAt: "2026-11-20T09:00:00.000Z" },
    });
    expect(agreement(page, "terms")).toMatchObject({ status: "done", renewal: null });
    expect(page.gate.blocked).toContain("agreements");
  });

  it("accepting the new version satisfies it; the earlier record stays as it was", () => {
    const page = buildRequirements(
      input(
        [
          ...both,
          record({
            id: "agc_d2",
            kind: "dpa",
            version: "2.0",
            documentSha256: sha("c"),
            supersedesVersion: LEGAL_VERSION,
            acceptedAt: "2026-11-30T09:00:00.000Z",
          }),
        ],
        { registry: dpaBumped },
      ),
    );
    expect(agreement(page, "dpa")).toMatchObject({
      status: "done",
      renewal: null,
      acceptance: { version: "2.0", supersedesVersion: LEGAL_VERSION },
    });
  });

  it("the founding agreement counts only at its exact published version", () => {
    const signed = record({
      id: "agc_f",
      kind: "founding_agreement",
      version: "1.0",
      documentSha256: sha("e"),
      orderForm: true,
    });
    const at = (doc: FoundingAgreementDoc | null) =>
      agreement(
        buildRequirements(input([signed], { foundingOffer: true, founding: doc })),
        "founding_agreement",
      );
    expect(at(founding("1.0")).status).toBe("done");
    expect(at(founding("1.1", "f"))).toMatchObject({
      status: "todo",
      renewal: { previousVersion: "1.0" },
    });
  });

  it("an unpublished founding agreement can't be accepted: no version, no document", () => {
    const g = agreement(
      buildRequirements(input([], { foundingOffer: true, founding: null }), { canAccept: true }),
      "founding_agreement",
    );
    expect(g).toMatchObject({ status: "todo", available: false, version: null, documents: [] });
  });
});

describe("the version check refuses every near miss (mutation tests)", () => {
  const dpa = inRepo("dpa");
  const ok = {
    kind: "dpa" as const,
    version: LEGAL_VERSION,
    locale: "en",
    documentSha256: dpa.sha256,
  };

  it("the document in force, as shown, is accepted and the server's own values are returned", () => {
    expect(checkAcceptance(ok, null)).toEqual({
      ok: true,
      version: LEGAL_VERSION,
      locale: "en",
      sha256: dpa.sha256,
    });
    const ar = inRepo("dpa", "ar");
    expect(checkAcceptance({ ...ok, locale: "ar", documentSha256: ar.sha256 }, null)).toEqual({
      ok: true,
      version: LEGAL_VERSION,
      locale: "ar",
      sha256: ar.sha256,
    });
  });

  it.each([
    ["an older version", { version: "1.0" }],
    ["a newer version nobody published", { version: "9.9" }],
    ["a version with a suffix", { version: `${LEGAL_VERSION}-draft` }],
    ["a version with a space", { version: ` ${LEGAL_VERSION}` }],
    ["no version", { version: "" }],
  ])("%s is refused", (_why, over) => {
    expect(checkAcceptance({ ...ok, ...over }, null)).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
  });

  it.each([
    ["another kind's hash", () => inRepo("terms").sha256],
    ["the other language's hash", () => inRepo("dpa", "ar").sha256],
    [
      "one character changed",
      () => `${dpa.sha256.slice(0, 63)}${dpa.sha256.endsWith("0") ? "1" : "0"}`,
    ],
    ["upper-case hex", () => dpa.sha256.toUpperCase()],
    ["the older version's hash", () => must(legalDocument("dpa", "1.0", "en"), "dpa 1.0").sha256],
  ])("%s is refused", (_why, hash) => {
    expect(checkAcceptance({ ...ok, documentSha256: hash() }, null)).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
  });

  it("a language the document isn't shown in is refused", () => {
    expect(checkAcceptance({ ...ok, locale: "fr" }, null)).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
  });

  it("after a bump, the version accepted before is refused and only the new one is accepted", () => {
    expect(checkAcceptance(ok, null, dpaBumped)).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
    expect(
      checkAcceptance({ ...ok, version: "2.0", documentSha256: sha("c") }, null, dpaBumped),
    ).toMatchObject({ ok: true, version: "2.0" });
  });

  it("the founding agreement: unavailable until published, then only its exact version and hash", () => {
    const req = {
      kind: "founding_agreement" as const,
      version: "1.0",
      locale: "en",
      documentSha256: sha("e"),
    };
    expect(checkAcceptance(req, null)).toEqual({
      ok: false,
      refusal: "tenancy_requirements_agreement_unavailable",
    });
    expect(checkAcceptance(req, founding("1.0"))).toMatchObject({ ok: true, version: "1.0" });
    expect(checkAcceptance(req, founding("1.1"))).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
    expect(checkAcceptance({ ...req, documentSha256: sha("f") }, founding("1.0"))).toEqual({
      ok: false,
      refusal: "tenancy_requirements_document_changed",
    });
  });
});
