import { newPublicId, withTenant } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { DocRow } from "../database/entities/entities";
import { getOrm } from "../database/orm";
import { onDocumentChanged } from "../modules/documents/listeners/records.listener";

describe("documents ← people.document-changed", () => {
  it("creates a DocRow on pending; updates expiry and resets reminders; clears rejection on non-rejected state; deleted removes the row", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const documentId = newPublicId("document");

    // Create a new document with state pending
    await onDocumentChanged({
      version: 1,
      dedupeKey: "d1",
      tenantId,
      scopePath: "root",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-01-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      details: {
        issuedOn: "2026-01-01",
        uploadedBy: newPublicId("user"),
        verifiedBy: null,
        verifiedByName: null,
        verifiedAt: null,
        numberMasked: "•••• 5678",
      },
    });

    let row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row).toMatchObject({
      id: documentId,
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      expiresOn: "2027-01-01",
      state: "pending",
      remindersSent: [],
      rejection: null,
    });

    // Seed remindersSent with a value
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const d = await em.findOneOrFail(DocRow, { id: documentId as never });
      d.remindersSent = [30];
      await em.flush();
    });

    // Update with a new expiry date - should reset reminders
    await onDocumentChanged({
      version: 1,
      dedupeKey: "d2",
      tenantId,
      scopePath: "root",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-06-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      details: {
        issuedOn: "2026-01-01",
        uploadedBy: newPublicId("user"),
        verifiedBy: null,
        verifiedByName: null,
        verifiedAt: null,
        numberMasked: "•••• 5678",
      },
    });

    row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row?.expiresOn).toBe("2027-06-01");
    expect(row?.remindersSent).toEqual([]);

    // Update with same expiry - reminders should stay
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const d = await em.findOneOrFail(DocRow, { id: documentId as never });
      d.remindersSent = [14];
      await em.flush();
    });

    await onDocumentChanged({
      version: 1,
      dedupeKey: "d3",
      tenantId,
      scopePath: "root",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-06-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      details: {
        issuedOn: "2026-01-01",
        uploadedBy: newPublicId("user"),
        verifiedBy: null,
        verifiedByName: null,
        verifiedAt: null,
        numberMasked: "•••• 5678",
      },
    });

    row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row?.remindersSent).toEqual([14]);

    // Seed a rejection
    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const d = await em.findOneOrFail(DocRow, { id: documentId as never });
      d.rejection = {
        rejectedBy: newPublicId("user"),
        rejectedByName: "Staff",
        rejectedAt: new Date().toISOString(),
        reason: "Blurred",
      };
      await em.flush();
    });

    // State change to non-rejected clears rejection
    await onDocumentChanged({
      version: 1,
      dedupeKey: "d4",
      tenantId,
      scopePath: "root",
      documentId,
      state: "verified",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-06-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
      details: {
        issuedOn: "2026-01-01",
        uploadedBy: newPublicId("user"),
        verifiedBy: newPublicId("user"),
        verifiedByName: "Checker",
        verifiedAt: new Date().toISOString(),
        numberMasked: "•••• 5678",
      },
    });

    row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row?.state).toBe("verified");
    expect(row?.rejection).toBeNull();

    // State deleted removes the row
    await onDocumentChanged({
      version: 1,
      dedupeKey: "d5",
      tenantId,
      scopePath: "root",
      documentId,
      state: "deleted",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-06-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row).toBeNull();
  });

  it("state rejected keeps a seeded rejection", async () => {
    const tenantId = newPublicId("tenant");
    const athleteId = newPublicId("athlete");
    const documentId = newPublicId("document");

    // Create document
    await onDocumentChanged({
      version: 1,
      dedupeKey: "r1",
      tenantId,
      scopePath: "root",
      documentId,
      state: "pending",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-01-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    // Seed a rejection
    const rejectionData = {
      rejectedBy: newPublicId("user"),
      rejectedByName: "Rejecter",
      rejectedAt: new Date().toISOString(),
      reason: "Not readable",
    };

    await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
      const d = await em.findOneOrFail(DocRow, { id: documentId as never });
      d.rejection = rejectionData;
      await em.flush();
    });

    // State rejected keeps existing rejection
    await onDocumentChanged({
      version: 1,
      dedupeKey: "r2",
      tenantId,
      scopePath: "root",
      documentId,
      state: "rejected",
      athleteId,
      athleteName: "Test Athlete",
      type: "passport",
      label: null,
      expiresOn: "2027-01-01",
      uploadedByName: "Front Desk",
      uploadedAt: new Date().toISOString(),
      occurredAt: new Date().toISOString(),
    });

    const row = await withTenant(await getOrm(), { tenantID: tenantId }, (em) =>
      em.findOne(DocRow, { id: documentId as never }),
    );

    expect(row?.rejection).toEqual(rejectionData);
  });
});
