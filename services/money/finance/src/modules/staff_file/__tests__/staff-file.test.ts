import { fromPublicId, newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, finance } from "~encore/clients";

import { makeWorld, type World } from "../../../../../commerce/src/__tests__/test-world";
import { onFileUploaded } from "../../../../../../platform/files/src/modules/files/actions/scan";
import { careFiles } from "../../../../../../platform/files/src/modules/files/services/bucket";
import type { AuthData } from "../../../../../../lib/auth-data";
import { idem } from "../../../../../../lib/testing";
import { expiryStatus } from "../actions/staff-file";

/*
 * The staff file (Staff 360 / Coach 360): documents, experience, benefits, achievements, the pay
 * profile, payslips and expenses in one read, gated per section; idempotent writes; archive.
 */

let W: World;
let staffId: string;
const iso = (offsetDays: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
};

async function staffUpload(by: AuthData) {
  const up = await files.requestUpload(
    {
      idempotencyKey: idem(),
      purpose: "staff_document",
      name: "passport.pdf",
      mime: "application/pdf",
      sizeBytes: 5,
    },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", W.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "application/pdf" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: W.tenantId,
    fileId: up.file.id,
    purpose: "staff_document",
    ownerId: null,
    mime: "application/pdf",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

beforeAll(async () => {
  W = await makeWorld("sfile");
  staffId = newPublicId("staff");
  await finance.savePayProfile(
    {
      idempotencyKey: idem(),
      staffId,
      displayName: "Nadia Coach",
      branchScopeId: W.dubai.id,
      currency: "AED",
      startsOn: "2025-01-01",
      endsOn: null,
      salaryMonthlyMinor: 900_000,
      allowances: [{ label: "Housing", monthlyMinor: 200_000 }],
      perSessionMinor: 0,
      perMatchMinor: null,
      assistantRateBps: 10_000,
      commissionBps: 0,
      active: true,
    },
    { authData: W.finance },
  );
});

describe("expiry status", () => {
  it("expired before today, expiring within 60 days, valid after, none without a date", () => {
    expect(expiryStatus("2026-01-09", "2026-01-10")).toBe("expired");
    expect(expiryStatus("2026-03-11", "2026-01-10")).toBe("expiring");
    expect(expiryStatus("2026-03-12", "2026-01-10")).toBe("valid");
    expect(expiryStatus(null, "2026-01-10")).toBe("none");
  });
});

describe("staff file", () => {
  it("records a passport with its scan (last 4 only) and lists it as expiring", async () => {
    const fileId = await staffUpload(W.finance);
    const doc = await finance.saveStaffDocument(
      {
        idempotencyKey: idem(),
        staffId,
        kind: "passport",
        title: "Passport",
        numberLast4: "a123",
        issuedOn: "2020-01-01",
        expiresOn: iso(30),
        fileId,
      },
      { authData: W.finance },
    );
    expect(doc).toMatchObject({ numberLast4: "A123", status: "expiring", file: { id: fileId } });
    const f = await finance.staffFile({ staffId }, { authData: W.admin });
    expect(f.documents.map((d) => d.id)).toContain(doc.id);
    expect(f.expiries[0]).toMatchObject({ source: "document", id: doc.id, status: "expiring" });
    expect(f.compensation?.salaryMonthly.amountMinor).toBe(900_000);
    // payroll staff read the attached scan
    expect((await files.downloadUrl({ fileId }, { authData: W.admin })).file.id).toBe(fileId);
  });

  it("rejects a full number, a reversed date range and someone else's upload", async () => {
    const base = {
      staffId,
      kind: "visa",
      title: "Residence visa",
      numberLast4: null,
      issuedOn: "2025-01-01",
      expiresOn: "2027-01-01",
    };
    await expect(
      finance.saveStaffDocument(
        { ...base, idempotencyKey: idem(), numberLast4: "123456789" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      finance.saveStaffDocument(
        { ...base, idempotencyKey: idem(), expiresOn: "2024-01-01" },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    const theirs = await staffUpload(W.admin);
    await expect(
      finance.saveStaffDocument(
        { ...base, idempotencyKey: idem(), fileId: theirs },
        { authData: W.finance },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("a replayed key returns the same entry without a second row", async () => {
    const key = idem();
    const req = {
      idempotencyKey: key,
      staffId,
      kind: "annual_leave",
      provider: "",
      annualMinor: null,
      quantity: 30,
      renewsOn: iso(200),
      notes: "Calendar year",
    };
    const a = await finance.saveStaffBenefit(req, { authData: W.finance });
    const b = await finance.saveStaffBenefit(req, { authData: W.finance });
    expect(b.id).toBe(a.id);
    const f = await finance.staffFile({ staffId }, { authData: W.finance });
    expect(f.benefits.filter((x) => x.kind === "annual_leave")).toHaveLength(1);
    expect(f.benefits[0]).toMatchObject({ quantity: 30, status: "valid" });
  });

  it("experience and achievements: saved, edited, archived, newest first", async () => {
    const x = await finance.saveStaffExperience(
      {
        idempotencyKey: idem(),
        staffId,
        organisation: "City FC Academy",
        role: "U12 coach",
        startsOn: "2019-09-01",
        endsOn: "2024-06-30",
        summary: "",
      },
      { authData: W.admin },
    );
    await finance.saveStaffExperience(
      {
        idempotencyKey: idem(),
        id: x.id,
        staffId,
        organisation: "City FC Academy",
        role: "U12 head coach",
        startsOn: "2019-09-01",
        endsOn: "2024-06-30",
        summary: "Two league titles",
      },
      { authData: W.admin },
    );
    const m = await finance.saveStaffAchievement(
      {
        idempotencyKey: idem(),
        staffId,
        kind: "milestone",
        title: "100 sessions coached",
        achievedOn: iso(-1),
        details: "",
        teamId: null,
      },
      { authData: W.admin },
    );
    let f = await finance.staffFile({ staffId }, { authData: W.admin });
    expect(f.experience[0]).toMatchObject({ role: "U12 head coach", summary: "Two league titles" });
    expect(f.achievements.map((a) => a.id)).toEqual([m.id]);
    await expect(
      finance.saveStaffAchievement(
        {
          idempotencyKey: idem(),
          staffId,
          kind: "milestone",
          title: "Later",
          achievedOn: iso(5),
          details: "",
          teamId: null,
        },
        { authData: W.admin },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await finance.archiveStaffFileEntry(
      { idempotencyKey: idem(), staffId, section: "achievements", entryId: m.id },
      { authData: W.admin },
    );
    f = await finance.staffFile({ staffId }, { authData: W.admin });
    expect(f.achievements).toEqual([]);
  });

  it("sections follow permissions: front desk is refused; writes need payroll.manage", async () => {
    await expect(finance.staffFile({ staffId }, { authData: W.frontDesk })).rejects.toMatchObject({
      code: "permission_denied",
    });
    await expect(
      finance.saveStaffBenefit(
        {
          idempotencyKey: idem(),
          staffId,
          kind: "flights",
          provider: "",
          annualMinor: 250_000,
          quantity: 1,
          renewsOn: null,
          notes: "",
        },
        { authData: W.frontDesk },
      ),
    ).rejects.toMatchObject({ code: "permission_denied" });
  });

  it("an unknown staff member is not found", async () => {
    await expect(
      finance.staffFile({ staffId: newPublicId("staff") }, { authData: W.admin }),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
