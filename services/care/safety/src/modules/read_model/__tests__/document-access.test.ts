import { newPublicId } from "@academorix/db";
import { DOCUMENT_OPEN_RESOURCE } from "@academorix/domain";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { careWorld, type CareWorld } from "../../../__tests__/test-world";

/*
 * ACA-3225: the family access-log line for a staff member opening a child's document (documents'
 * `openDocument` writes it before it returns the link). Every open is a line, since each open
 * asked why; the line comes from the closed list of reasons, a note only with "other" and quoted;
 * a guardian opening their own child's document gets none; an unknown child is not_found, so
 * documents refuses the open instead of showing an unlogged file.
 */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("docacc");
  adam = w.u10.athletes[0]!;
});

const docLines = async () =>
  (await safety.accessLog({ athleteId: adam }, { authData: w.guardian })).entries.filter(
    (e) => e.resource === DOCUMENT_OPEN_RESOURCE,
  );

describe("safety.recordDocumentAccess", () => {
  it("writes the reason line for staff, shown to the child's guardian", async () => {
    const r = await safety.recordDocumentAccess(
      { athleteId: adam, documentType: "passport", reason: "checking_upload" },
      { authData: w.admin },
    );
    expect(r.written).toBe(1);
    const lines = await docLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.actorUserId).toBe(w.admin.userID);
    expect(lines[0]!.action).toBe("view");
    expect(lines[0]!.reason).toBe("Passport: Checking the upload");
  });

  it("writes a line for every open, the note only with Other, quoted", async () => {
    const r = await safety.recordDocumentAccess(
      {
        athleteId: adam,
        documentType: "medical_form",
        reason: "other",
        note: 'Coach asked "is it signed"',
      },
      { authData: w.admin },
    );
    expect(r.written).toBe(1);
    const lines = await docLines();
    expect(lines).toHaveLength(2);
    expect(lines.map((l) => l.reason)).toContain(
      "Medical form: Other reason, in their words: \"Coach asked 'is it signed'\"",
    );
  });

  it("refuses Other without a few words, and an unknown reason", async () => {
    await expect(
      safety.recordDocumentAccess(
        { athleteId: adam, documentType: "passport", reason: "other", note: " " },
        { authData: w.admin },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
    await expect(
      safety.recordDocumentAccess(
        { athleteId: adam, documentType: "passport", reason: "browsing" as never },
        { authData: w.admin },
      ),
    ).rejects.toMatchObject({ code: "invalid_argument" });
  });

  it("console staff see the line too", async () => {
    const rows = (await safety.adminAccessLog({}, { authData: w.admin })).rows.filter(
      (e) => e.resource === DOCUMENT_OPEN_RESOURCE && e.athleteId === adam,
    );
    expect(rows.length).toBeGreaterThanOrEqual(2);
  });

  it("a guardian opening their own child's document gets no line", async () => {
    const r = await safety.recordDocumentAccess(
      { athleteId: adam, documentType: "passport", reason: "family_asked" },
      { authData: w.guardian },
    );
    expect(r.written).toBe(0);
  });

  it("an unknown child is not_found (documents then refuses the open)", async () => {
    await expect(
      safety.recordDocumentAccess(
        { athleteId: newPublicId("athlete"), documentType: "passport", reason: "checking_upload" },
        { authData: w.admin },
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});
