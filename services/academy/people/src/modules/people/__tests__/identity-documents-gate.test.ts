import { newPublicId } from "@academorix/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, people } from "~encore/clients";

import type { AuthData } from "../../../../../../lib/auth-data";
import {
  endpointsGatedAs,
  gateTestOperator,
  moduleEndpoints,
  moduleFiles,
  moduleOverride,
  outcomeOf,
} from "../../../../../../lib/testing";
import { gate } from "../functions/gate";
import { buildTestWorld, draft, idem, type TestWorld } from "../../../__tests__/testing";

/*
 * The identity documents module gate (ACA-2583), by document type: with `identityDocuments` off
 * for an academy, adding, editing, replacing, verifying or rejecting a passport, a national /
 * Emirates / GCC ID or a birth certificate refuses with `module_off`, as does creating an athlete
 * with one among its drafts. Every other type is the `documents` module and keeps working. CTO
 * ruling Dev1 (28 Nov 2026, writes only): an identity record on file still reads back masked and
 * can still be archived and deleted (taking it off file is always allowed), and those three keep
 * their own permission checks while the module is off. With the module on, nothing is refused by
 * the gate.
 */

const OFF = "module_off";
const as = (authData: AuthData) => ({ authData });
const PASSPORT = { type: "passport", number: "N5550999", expiresOn: "2030-01-01" };

/** Switches `identityDocuments` for one academy as an operator would, then drops the cached answers. */
async function setModule(tenantId: string, value: boolean | null) {
  await config.setFlagOverride(moduleOverride(tenantId, "identityDocuments", value), {
    authData: gateTestOperator,
  });
  gate.reset();
}

describe("identity documents gate: which endpoints it covers", () => {
  it("every exposed endpoint of documents.ts is gated, minus the open-on-purpose list", () => {
    // through requireIdentityModule (the map's `calls`): it calls the gate for an identity type
    expect(endpointsGatedAs(moduleFiles("identityDocuments"), "identityDocuments")).toEqual(
      moduleEndpoints("identityDocuments"),
    );
    expect(moduleEndpoints("identityDocuments")).toEqual([
      "addDocument",
      "rejectDocument",
      "replaceDocument",
      "updateDocument",
      "verifyDocument",
    ]);
  });
});

describe("identity documents gate: the module is off", () => {
  let w: TestWorld;
  let athleteId = "";
  let passportId = "";

  beforeAll(async () => {
    w = await buildTestWorld("idgate");
    // An athlete registered (with a passport) while the module was on.
    const r = await people.createAthlete(draft(w.teams.u10.id), as(w.frontDesk));
    athleteId = r.athlete.id;
    const passport = r.documents.find((d) => d.type === "passport");
    passportId = passport ? passport.id : "";
    await setModule(w.tenantId, false);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("refuses a new identity document, and a change to one on file", async () => {
    expect(passportId).not.toBe("");
    const doc = { idempotencyKey: idem(), documentId: passportId };
    expect({
      add: await outcomeOf(
        people.addDocument({ idempotencyKey: idem(), athleteId, ...PASSPORT }, as(w.owner)),
      ),
      update: await outcomeOf(people.updateDocument({ ...doc, label: "Renewed" }, as(w.owner))),
      verify: await outcomeOf(people.verifyDocument(doc, as(w.owner))),
      reject: await outcomeOf(people.rejectDocument({ ...doc, reason: "Blurry" }, as(w.owner))),
      replace: await outcomeOf(
        people.replaceDocument({ ...doc, expiresOn: "2031-01-01" }, as(w.owner)),
      ),
    }).toEqual({ add: OFF, update: OFF, verify: OFF, reject: OFF, replace: OFF });
  });

  it("refuses turning another record into an identity document", async () => {
    const other = await people.addDocument(
      { idempotencyKey: idem(), athleteId, type: "other", label: "Club letter" },
      as(w.owner),
    );
    expect(
      await outcomeOf(
        people.updateDocument(
          { idempotencyKey: idem(), documentId: other.id, type: "birth_certificate" },
          as(w.owner),
        ),
      ),
    ).toBe(OFF);
  });

  it("refuses creating an athlete with an identity document among the drafts", async () => {
    expect(await outcomeOf(people.createAthlete(draft(w.teams.u10.id), as(w.frontDesk)))).toBe(OFF);
  });

  it("names the reason", async () => {
    await expect(
      people.addDocument({ idempotencyKey: idem(), athleteId, ...PASSPORT }, as(w.owner)),
    ).rejects.toMatchObject({
      code: "failed_precondition",
      message: expect.stringMatching(/identityDocuments module isn't switched on/),
    });
  });

  it("an identity record on file still reads back masked, to the last 4", async () => {
    const r = await people.getAthlete({ id: athleteId }, as(w.owner));
    const passport = r.documents.find((d) => d.id === passportId);
    expect(passport).toMatchObject({ type: "passport", numberMasked: "•••• 0123" });
    expect(JSON.stringify(r)).not.toContain("N5550123");
  });

  it("read, archive and delete keep their permission checks while the module is off", async () => {
    const doc = { idempotencyKey: idem(), documentId: passportId };
    // The athlete's coach reads the athlete, but holds no documents.manage.
    expect({
      archive: await outcomeOf(people.archiveDocument({ ...doc, archived: true }, as(w.coach))),
      delete: await outcomeOf(people.deleteDocument(doc, as(w.coach))),
    }).toEqual({
      archive: "people_your_role_cannot_archive_documents",
      delete: "people_only_staff_can_delete_this_document",
    });
    // A guardian of nobody here never reads the athlete page (nor its documents).
    expect(
      await outcomeOf(
        people.getAthlete({ id: athleteId }, as(w.guardianAuth(newPublicId("user")))),
      ),
    ).toMatch(/^people_(missing_permission_athletes_view|athlete_not_found)$/);
  });

  it("every other type keeps working, and an identity record can still be archived", async () => {
    expect(
      await outcomeOf(
        people.addDocument(
          { idempotencyKey: idem(), athleteId, type: "photo_consent" },
          as(w.owner),
        ),
      ),
    ).toBe("ok");
    expect(
      await outcomeOf(
        people.archiveDocument(
          { idempotencyKey: idem(), documentId: passportId, archived: true },
          as(w.owner),
        ),
      ),
    ).toBe("ok");
  });

  it("an identity record on file can still be deleted", async () => {
    expect(
      await outcomeOf(
        people.deleteDocument({ idempotencyKey: idem(), documentId: passportId }, as(w.owner)),
      ),
    ).toBe("ok");
    const r = await people.getAthlete({ id: athleteId }, as(w.owner));
    expect(r.documents.map((d) => d.id)).not.toContain(passportId);
  });
});

describe("identity documents gate: the module is on", () => {
  let w: TestWorld;

  beforeAll(async () => {
    w = await buildTestWorld("idon");
    await setModule(w.tenantId, true);
  });

  afterAll(async () => {
    await setModule(w.tenantId, null);
  });

  it("an athlete with a passport and a new identity document are accepted", async () => {
    const r = await people.createAthlete(draft(w.teams.u10.id), as(w.frontDesk));
    const added = await people.addDocument(
      { idempotencyKey: idem(), athleteId: r.athlete.id, ...PASSPORT },
      as(w.owner),
    );
    expect(added.type).toBe("passport");
    const passportId = r.documents.find((d) => d.type === "passport")?.id ?? "";
    expect(passportId).not.toBe("");
    expect(
      await outcomeOf(
        people.verifyDocument({ idempotencyKey: idem(), documentId: passportId }, as(w.owner)),
      ),
    ).toBe("ok");
  });
});
