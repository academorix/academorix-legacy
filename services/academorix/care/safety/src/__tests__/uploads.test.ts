import { fromPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { files, safety } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem } from "#lib/testing";
import { soonSession } from "../../../../operations/scheduling/src/__tests__/test-world";
import { careFiles } from "../../../../../platform/files/src/modules/files/services/bucket.service";
import { onFileUploaded } from "../../../../../platform/files/src/modules/files/actions/scan.action";
import { careWorld, code, type CareWorld } from "./test-world";

/* Row 15.30: pickup photos and incident photos are real uploads, read only through safety. */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("upl");
  adam = w.u10.athletes[0]!;
});

async function cleanUpload(by: AuthData, purpose: string): Promise<string> {
  const up = await files.requestUpload(
    { idempotencyKey: idem(), purpose, name: "face.png", mime: "image/png", sizeBytes: 5 },
    { authData: by },
  );
  const key = `${fromPublicId("tenant", w.tenantId)}/${fromPublicId("file", up.file.id)}`;
  await careFiles.upload(key, Buffer.from("12345"), { contentType: "image/png" });
  await files.completeUpload({ idempotencyKey: idem(), fileId: up.file.id }, { authData: by });
  await onFileUploaded({
    version: 1,
    dedupeKey: up.file.id,
    tenantId: w.tenantId,
    fileId: up.file.id,
    purpose,
    ownerId: null,
    mime: "image/png",
    sizeBytes: 5,
    occurredAt: new Date().toISOString(),
  });
  return up.file.id;
}

const person = (photoRef: string | null) => ({
  idempotencyKey: idem(),
  athleteId: adam,
  name: "Aunt Mona",
  relationship: "relative",
  phone: null,
  photoRef,
  validFrom: "2020-01-01",
  validUntil: null,
  days: null,
});

describe("pickup photo", () => {
  it("is attached for the guardians, shown to the on-duty coach inside the window and logged", async () => {
    const g = { authData: w.guardian };
    const wrong = await cleanUpload(w.guardian, "document");
    expect(await code(safety.savePickupPerson(person(wrong), g))).toBe("invalid_argument");

    const photo = await cleanUpload(w.guardian, "pickup_photo");
    const mona = await safety.savePickupPerson(person(photo), g);
    expect(mona.photoRef).toBe(photo);
    // Attached: the guardian reads it; another family can't.
    expect((await files.downloadUrl({ fileId: photo }, g)).url).toBeTruthy();
    expect(await code(files.downloadUrl({ fileId: photo }, { authData: w.otherGuardian }))).toBe(
      "not_found",
    );

    const eventId = await soonSession(w);
    const coach = { authData: w.headCoach };
    const signed = await safety.pickupPersonPhoto({ eventId, authorisationId: mona.id }, coach);
    expect(signed.url).toBeTruthy();
    const log = await safety.accessLog({ athleteId: adam }, g);
    expect(log.entries.some((e) => e.resource === "photos" && e.eventId === eventId)).toBe(true);

    // A guardian is not the gate; a session hours away is outside the window.
    expect(await code(safety.pickupPersonPhoto({ eventId, authorisationId: mona.id }, g))).toBe(
      "not_found",
    );
    const later = await soonSession(w, 300);
    expect(
      await code(safety.pickupPersonPhoto({ eventId: later, authorisationId: mona.id }, coach)),
    ).toBe("failed_precondition");
  });

  it("a device URI from an older app build is kept as a reference, with nothing to show", async () => {
    const g = { authData: w.guardian };
    const old = await safety.savePickupPerson(person("file:///var/mobile/photo.jpg"), g);
    const eventId = await soonSession(w);
    expect(
      await code(
        safety.pickupPersonPhoto({ eventId, authorisationId: old.id }, { authData: w.headCoach }),
      ),
    ).toBe("not_found");
  });
});

describe("incident attachments", () => {
  const draft = (attachmentFileIds?: string[]) => ({
    idempotencyKey: idem(),
    athleteId: adam,
    eventId: null,
    kind: "injury",
    occurredAt: new Date(Date.now() - 60_000).toISOString(),
    location: "Pitch 2",
    bodyPart: "Knee",
    description: "Fell in a tackle",
    firstAidGiven: "Ice pack",
    suspectedConcussion: false,
    outcome: "Sat out the rest",
    ...(attachmentFileIds ? { attachmentFileIds } : {}),
  });

  it("the reporter attaches photos; guardians and coaches read them, another family can't", async () => {
    const coach = { authData: w.headCoach };
    const wrong = await cleanUpload(w.headCoach, "document");
    expect(await code(safety.reportIncident(draft([wrong]), coach))).toBe("invalid_argument");
    // Someone else's upload can't be attached.
    const theirs = await cleanUpload(w.coach, "incident_attachment");
    expect(await code(safety.reportIncident(draft([theirs]), coach))).toBe("invalid_argument");

    const pic = await cleanUpload(w.headCoach, "incident_attachment");
    const i = await safety.reportIncident(draft([pic]), coach);
    expect(i.attachmentFileIds).toEqual([pic]);
    const ask = (who: AuthData) =>
      safety.incidentAttachmentUrl({ incidentId: i.id, fileId: pic }, { authData: who });
    expect((await ask(w.guardian)).url).toBeTruthy();
    expect((await ask(w.coach)).url).toBeTruthy();
    expect(await code(ask(w.otherGuardian))).toBe("not_found");
    // A file that isn't on the report is a miss.
    expect(
      await code(
        safety.incidentAttachmentUrl(
          { incidentId: i.id, fileId: theirs },
          { authData: w.guardian },
        ),
      ),
    ).toBe("not_found");
    // No attachments stays the old shape.
    expect((await safety.reportIncident(draft(), coach)).attachmentFileIds).toEqual([]);
  });
});

describe("safeguarding evidence", () => {
  it("is sealed to the case's readers: the raiser can't read it back, the DSL can and adds more", async () => {
    const coach = w.headCoach;
    const pic = await cleanUpload(coach, "safeguarding_evidence");
    const r = await safety.raiseConcern(
      {
        idempotencyKey: idem(),
        athleteId: adam,
        category: "welfare",
        severity: "medium",
        summary: "Bruising on both arms, says he fell at home.",
        evidenceFileIds: [pic],
      },
      { authData: coach },
    );
    const dsl = { authData: w.dsl };
    const all = await safety.safeguardingCases(dsl);
    const row = [...all.queue, ...all.closed].find((c) => c.reference === r.reference)!;
    const detail = await safety.safeguardingCase({ id: row.id }, dsl);
    expect(detail.evidenceFileIds).toEqual([pic]);
    expect((await safety.caseEvidenceUrl({ caseId: row.id, fileId: pic }, dsl)).url).toBeTruthy();
    // Sealed: neither through the case nor straight from files.
    expect(
      await code(safety.caseEvidenceUrl({ caseId: row.id, fileId: pic }, { authData: coach })),
    ).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: pic }, { authData: coach }))).toBe("not_found");

    const more = await cleanUpload(w.dsl, "safeguarding_evidence");
    const after = await safety.updateSafeguardingCase(
      { idempotencyKey: idem(), caseId: row.id, note: "", addEvidence: [more] },
      dsl,
    );
    expect(after.evidenceFileIds).toEqual([pic, more]);
    // Another kind of upload is not evidence.
    const doc = await cleanUpload(w.dsl, "document");
    expect(
      await code(
        safety.updateSafeguardingCase(
          { idempotencyKey: idem(), caseId: row.id, note: "x", addEvidence: [doc] },
          dsl,
        ),
      ),
    ).toBe("invalid_argument");
  });
});
