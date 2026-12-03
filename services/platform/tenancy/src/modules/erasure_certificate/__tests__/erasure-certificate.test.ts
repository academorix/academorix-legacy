import { newPublicId, withGlobal } from "@academorix/db";
import { afterEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import { authAs, grant, idem, testSlug } from "#lib/testing";
import { auditRecorded } from "../../../../../audit/src/infra/topics";
import { completeStepUp } from "../../../../../../id/identity/src/__tests__/step-up/testing";
import { TenantRow } from "../../../database/entities/entities";
import { onErasureHandled } from "../../erasure/actions/erasure.action";
import { issueErasureCertificate } from "../actions/erasure-certificate.action";
import {
  certificateKeptUntil,
  certificateModel,
} from "../functions/erasure-certificate-model.function";
import { ERASURE_SERVICES } from "../../erasure/functions/erasure-services.function";
import { getOrm } from "../../../database/orm";

/*
 * The certificate of erasure (ACA-854): a factual record with no person data, issued once per
 * erased academy (idempotent, audited `erasure_certificate.issued`), readable only by the
 * owner recorded at closing, and deleted after the academy's retention.audit.years.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the certificate's content", () => {
  const input = {
    academyName: "Falcons Academy",
    closingAt: "2026-10-01T09:00:00.000Z",
    erasingAt: "2026-10-31T09:00:00.000Z",
    erasedAt: "2026-11-01T10:00:00.000Z",
    issuedAt: "2026-11-01T10:00:05.000Z",
    financialYears: 5,
    safeguardingYears: 7,
    auditYears: 7,
    receipts: [
      { service: "people", handledAt: "2026-10-31T09:05:00.000Z", retained: [] },
      {
        service: "commerce",
        handledAt: "2026-10-31T09:04:00.000Z",
        retained: ["ledger_entries", "invoices"],
      },
    ],
  };

  it("carries the academy, the stage dates, every receipt and the carve-outs, nothing personal", () => {
    const m = certificateModel(input);
    expect(m.academyName).toBe("Falcons Academy");
    expect(m.stages.map((s) => s.value)).toEqual(["2026-10-01", "2026-10-31", "2026-11-01"]);
    expect(m.receipts).toEqual([
      { label: "commerce", value: "2026-10-31" },
      { label: "people", value: "2026-10-31" },
    ]);
    expect(m.carveOuts).toEqual([{ label: "commerce", value: "invoices, ledger_entries" }]);
    expect(m.keptUntil.slice(0, 10)).toBe("2033-11-01");
    const text = JSON.stringify(m);
    // No person data: no address, no user / person / athlete id.
    expect(text).not.toMatch(/@|usr_|per_|ath_/);
  });

  it("states facts only: no warranty or legal-attestation wording", () => {
    const text = JSON.stringify(certificateModel(input)).toLowerCase();
    for (const word of ["warrant", "guarantee", "certify that", "attest", "hereby", "liabil"])
      expect(text).not.toContain(word);
  });

  it("is kept for the audit years after the erasure", () => {
    expect(certificateKeptUntil("2026-11-01T00:00:00Z", 9).toISOString().slice(0, 10)).toBe(
      "2035-11-01",
    );
  });
});

async function erasedAcademy(tag: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${tag} group`,
    slug: testSlug(tag),
    name: `${tag} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  // A real member (ACA-3565): closing is the always-asked `closeAcademy` act, which claims the proof
  // identity's step-up ledger holds, so the owner who closes it is a person who confirms for real.
  const ownerUser = await identity.createUser({
    email: `${testSlug(`${tag}-owner`)}@example.test`,
    name: "Olivia Owner",
    password: null,
    givenName: "Olivia",
    familyName: "Owner",
  });
  // The owner proved a second factor a minute ago with an authenticator app: closing needs a
  // strong one, a code mailed to their own address does not count (platform/service-kit/step-up.ts).
  const owner = {
    ...authAs({
      tenantID: t.tenantId,
      userID: ownerUser.userId,
      name: "Test owner",
      grants: [grant("owner", t.rootPath)],
    }),
    secondFactor: "totp" as const,
    secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
  };
  // A second owner who did not close the academy: never the certificate's reader.
  const coOwner = authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] });
  // Closed after a real "Confirm it's you" (identity's shared `completeStepUp`).
  await tenancy.closeAcademy(
    { idempotencyKey: idem(), academyName: `${tag} academy` },
    { authData: await completeStepUp(owner) },
  );
  await withGlobal(await getOrm(), async (em) => {
    const row = await em.findOneOrFail(TenantRow, { id: t.tenantId as never });
    row.eraseAfter = new Date(Date.now() - 60_000);
    await em.flush();
  });
  await tenancy.erasureSweep();
  return { tenantId: t.tenantId, owner, coOwner };
}

const reportAll = async (tenantId: string) => {
  for (const service of ERASURE_SERVICES)
    await onErasureHandled({
      version: 1,
      dedupeKey: `erasure-handled:${tenantId}:${service}`,
      tenantId,
      service,
      deleted: 1,
      anonymised: 0,
      retained: service === "commerce" ? ["ledger_entries"] : [],
      occurredAt: new Date().toISOString(),
    });
};

const row = async (tenantId: string) =>
  withGlobal(await getOrm(), (em) => em.findOneOrFail(TenantRow, { id: tenantId as never }));

describe("the operator's written deletion confirmation (ACA-2110)", () => {
  it("is the certificate of an erased academy, issued on demand; nothing before", async () => {
    const A = await erasedAcademy("opconfirm");
    // Erasing, not erased: there is nothing to confirm yet.
    expect(await code(tenancy.erasureConfirmationLink({ tenantId: A.tenantId }))).toBe("not_found");
    await reportAll(A.tenantId);
    // A lost run left no certificate: the operator's request issues it.
    await withGlobal(await getOrm(), async (em) => {
      const t = await em.findOneOrFail(TenantRow, { id: A.tenantId as never });
      t.erasureCertificateFileId = null;
      t.erasureCertificateIssuedAt = null;
      await em.flush();
    });
    const link = await tenancy.erasureConfirmationLink({ tenantId: A.tenantId });
    expect(link.url).toBeTruthy();
    expect(new Date(link.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect((await row(A.tenantId)).erasureCertificateFileId).toMatch(/^fil_/);
  });

  it("carries the academy, the request and completion dates and the services, nothing personal", () => {
    const m = certificateModel({
      academyName: "Falcons FC",
      closingAt: "2026-10-01T10:00:00.000Z",
      erasingAt: "2026-10-31T10:00:00.000Z",
      erasedAt: "2026-11-01T10:00:00.000Z",
      issuedAt: "2026-11-01T10:05:00.000Z",
      financialYears: 5,
      safeguardingYears: 7,
      auditYears: 7,
      receipts: ERASURE_SERVICES.map((service) => ({
        service,
        handledAt: "2026-11-01T09:00:00.000Z",
        retained: [],
      })),
    });
    const text = JSON.stringify(m);
    expect(text).toContain("Falcons FC");
    expect(text).toContain("2026-10-01");
    expect(text).toContain("2026-11-01");
    for (const service of ERASURE_SERVICES) expect(text).toContain(service);
    expect(text).not.toMatch(/@|usr_|\+\d{6,}/);
  });
});

describe("issuing and reading the certificate", () => {
  it("is issued once when the academy is erased, audited, and read only by the owner who closed it", async () => {
    const A = await erasedAcademy("cert");
    expect((await row(A.tenantId)).closureOwnerUserId).toBe(A.owner.userID);
    const audit = vi.spyOn(auditRecorded, "publish");

    // Receipts show while erasing; no certificate yet.
    const erasing = await tenancy.closureStatus({ authData: A.owner });
    expect(erasing.status).toBe("erasing");
    expect(erasing.certificateFileId).toBeNull();
    expect(erasing.expectedServices).toBe(ERASURE_SERVICES.length);

    await reportAll(A.tenantId);
    const erased = await row(A.tenantId);
    expect(erased.status).toBe("erased");
    const fileId = erased.erasureCertificateFileId as string;
    expect(fileId).toMatch(/^fil_/);
    expect(erased.erasureCertificateIssuedAt).toBeTruthy();

    // Idempotent: a repeat answers the same certificate and audits nothing new.
    expect(await issueErasureCertificate(A.tenantId)).toBe(fileId);
    expect((await tenancy.erasureCertificateSweep()).issued).toBe(0);
    const issued = audit.mock.calls.filter(
      ([m]) => m.action === "erasure_certificate.issued" && m.tenantId === A.tenantId,
    );
    expect(issued).toHaveLength(1);
    expect(issued[0]![0].actor.userId).toBeNull();

    // The owner who closed it sees the receipts and the certificate; another owner does not.
    const mine = await tenancy.closureStatus({ authData: A.owner });
    expect(mine.receipts).toHaveLength(ERASURE_SERVICES.length);
    expect(mine.receipts.find((r) => r.service === "commerce")?.retained).toEqual([
      "ledger_entries",
    ]);
    expect(mine.certificateFileId).toBe(fileId);
    expect((await tenancy.closureStatus({ authData: A.coOwner })).certificateFileId).toBeNull();

    expect((await tenancy.closureCertificate({ authData: A.owner })).url).toBeTruthy();
    expect(await code(tenancy.closureCertificate({ authData: A.coOwner }))).toBe("not_found");
    expect(
      await code(
        tenancy.certificateLinkForOwner({
          tenantId: A.tenantId,
          ownerUserId: newPublicId("user"),
        }),
      ),
    ).toBe("not_found");
    const link = await tenancy.certificateLinkForOwner({
      tenantId: A.tenantId,
      ownerUserId: A.owner.userID,
    });
    expect(link.url).toBeTruthy();
  });

  it("is deleted after the academy's audit retention, audited", async () => {
    const A = await erasedAcademy("certold");
    await reportAll(A.tenantId);
    expect((await row(A.tenantId)).erasureCertificateFileId).toBeTruthy();
    const audit = vi.spyOn(auditRecorded, "publish");

    // Not yet: the certificate stays.
    await tenancy.erasureCertificateSweep();
    expect((await row(A.tenantId)).erasureCertificateFileId).toBeTruthy();

    await withGlobal(await getOrm(), async (em) => {
      const t = await em.findOneOrFail(TenantRow, { id: A.tenantId as never });
      t.erasedAt = new Date(Date.now() - 8 * 366 * 86_400_000);
      await em.flush();
    });
    expect((await tenancy.erasureCertificateSweep()).deleted).toBeGreaterThanOrEqual(1);
    const gone = await row(A.tenantId);
    expect(gone.erasureCertificateFileId).toBeNull();
    expect(gone.erasureCertificateDeletedAt).toBeTruthy();
    expect(
      audit.mock.calls.some(
        ([m]) => m.action === "erasure_certificate.deleted" && m.tenantId === A.tenantId,
      ),
    ).toBe(true);
    expect(await code(tenancy.closureCertificate({ authData: A.owner }))).toBe("not_found");
    // Never issued again.
    expect(await issueErasureCertificate(A.tenantId)).toBeNull();
  });
});
