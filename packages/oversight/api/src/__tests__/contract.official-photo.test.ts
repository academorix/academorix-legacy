import { describe, expect, it } from "vitest";

import { SCAN_MS } from "../core/fixture/files";
import {
  AUTHORITIES,
  failure,
  key,
  make,
  RENEWAL,
  type World,
} from "../testing/inspection-spine-test-kit";
import {
  OFFICIAL_PHOTO_URL_SECONDS,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  sha256Hex,
  uploadBytes,
  UPLOAD_LIMITS,
} from "../index";

/*
 * The inspector's official photo shown to the academy at the door (ACA-1479): the member uploads it, an
 * administrator approves it, and only the visited academy reads it, signed per read, from the visit notice until
 * the visit closes. Written against `OversightApi` and run for both sample authorities.
 */

/** Inspector one's planned visit to Elite, announced (the academy has been told), and a visit of another academy. */
const ELITE_VISIT = "ins_planned_elite";
const ON_SITE_ELSEWHERE = "ins_today_3";

async function uploadPhoto(t: World, name = "me.jpg") {
  const bytes = new TextEncoder().encode(`an official photo ${name} ${Math.random()}`);
  const ticket = await t.api.createUpload({
    purpose: "official_photo",
    fileName: name,
    contentType: "image/jpeg",
    size: bytes.length,
    sha256: sha256Hex(bytes),
    idempotencyKey: key(),
  });
  await uploadBytes(ticket, new Blob([bytes as BlobPart]));
  const file = await t.api.completeUpload({ uploadId: ticket.uploadId, idempotencyKey: key() });
  t.advance(SCAN_MS + 1);
  return file.fileId;
}

/** Inspector one sends a photo and an administrator approves it. */
async function approvedInspector(t: World) {
  const inspector = await t.official("inspector");
  const fileId = await uploadPhoto(t);
  const sent = await t.api.submitOfficialPhoto({ fileId, idempotencyKey: key() });
  expect(sent).toMatchObject({ state: "pending", approvedInUse: false });
  await t.official("head_of_licensing");
  const waiting = await t.api.listOfficialPhotoReviews();
  expect(waiting.items.map((i) => i.official.id)).toContain(inspector.id);
  const approved = await t.api.decideOfficialPhoto({
    officialId: inspector.id,
    decision: "approve",
    idempotencyKey: key(),
  });
  expect(approved).toMatchObject({ state: "approved", approvedInUse: true });
  return inspector;
}

describe("the registry of the official photo", () => {
  it("lists the calls, the writes as writes, and a private purpose that may show a person", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getMyOfficialPhoto).toBe("access");
    expect(OVERSIGHT_METHOD_DOMAINS.submitOfficialPhoto).toBe("access");
    expect(OVERSIGHT_METHOD_DOMAINS.listOfficialPhotoReviews).toBe("access");
    expect(OVERSIGHT_METHOD_DOMAINS.decideOfficialPhoto).toBe("access");
    expect(OVERSIGHT_METHOD_DOMAINS.getVisitInspectorPhoto).toBe("academySide");
    expect(OVERSIGHT_WRITES).toContain("submitOfficialPhoto");
    expect(OVERSIGHT_WRITES).toContain("decideOfficialPhoto");
    expect(OVERSIGHT_WRITES).not.toContain("getVisitInspectorPhoto");
    expect(UPLOAD_LIMITS.official_photo.facilityOnly).toBe(false);
  });
});

describe.each(AUTHORITIES)("the inspector's official photo (%s)", (authorityId) => {
  it("is sent by the member, waits, and is approved by an administrator, never by the member", async () => {
    const t = make(authorityId);
    const inspector = await t.official("inspector");
    expect(await t.api.getMyOfficialPhoto()).toMatchObject({ state: "none", approvedInUse: false });
    const fileId = await uploadPhoto(t);
    await t.api.submitOfficialPhoto({ fileId, idempotencyKey: key() });
    // The inspector is not an administrator: no list, no decision.
    expect((await failure(() => t.api.listOfficialPhotoReviews())).code).toBe("permission_denied");
    const own = await failure(() =>
      t.api.decideOfficialPhoto({
        officialId: inspector.id,
        decision: "approve",
        idempotencyKey: key(),
      }),
    );
    expect(own.code).toBe("permission_denied");
    await t.official("head_of_licensing");
    const short = await failure(() =>
      t.api.decideOfficialPhoto({
        officialId: inspector.id,
        decision: "refuse",
        reason: "blurry",
        idempotencyKey: key(),
      }),
    );
    expect(short.code).toBe("invalid_argument");
    const refused = await t.api.decideOfficialPhoto({
      officialId: inspector.id,
      decision: "refuse",
      reason: "The face is hidden by a cap.",
      idempotencyKey: key(),
    });
    expect(refused).toMatchObject({
      state: "refused",
      refusedReason: "The face is hidden by a cap.",
    });
    const nothing = await failure(() =>
      t.api.decideOfficialPhoto({
        officialId: inspector.id,
        decision: "approve",
        idempotencyKey: key(),
      }),
    );
    expect(nothing.reason).toBe("nothing_waiting");
  });

  it("takes only the member's own file of the photo purpose", async () => {
    const t = make(authorityId);
    await t.official("inspector");
    const place = await t.photo("gate.jpg");
    const wrong = await failure(() =>
      t.api.submitOfficialPhoto({ fileId: place.fileId, idempotencyKey: key() }),
    );
    expect(wrong.reason).toBe("wrong_purpose");
    const unknown = await failure(() =>
      t.api.submitOfficialPhoto({ fileId: "fil_nope", idempotencyKey: key() }),
    );
    expect(unknown.code).toBe("not_found");
  });

  it("is shown to the visited academy only, signed for each read, with the name and the authority", async () => {
    const t = make(authorityId);
    const inspector = await approvedInspector(t);
    const viewers = await t.api.demo!.listAcademyViewers();
    const owners = viewers.filter((v) => v.role === "owner");
    // Find the academy whose visits hold the visit (Elite), and one that does not.
    let visited: string | null = null;
    for (const o of owners) {
      await t.academy(o.academyId);
      const { visits } = await t.api.getAcademyVisits();
      if (visits.some((v) => v.id === ELITE_VISIT)) {
        visited = o.academyId;
        break;
      }
    }
    expect(visited).not.toBeNull();
    await t.academy(visited!);
    const first = await t.api.getVisitInspectorPhoto({ visitId: ELITE_VISIT });
    expect(first.inspector.name.en).toBe(inspector.name.en);
    expect(first.authority.name).toBeTruthy();
    expect(first.photo).not.toBeNull();
    // A private file behind a link signed for this read: never a public address, never the same link twice.
    expect(first.photo!.url).toMatch(/^fixture-object:\/\/.+\/file\/.+\?exp=\d+&sig=/);
    expect(first.photo!.lastsSeconds).toBe(OFFICIAL_PHOTO_URL_SECONDS);
    expect(Date.parse(first.photo!.expiresAt) - t.clock.at).toBe(OFFICIAL_PHOTO_URL_SECONDS * 1000);
    const second = await t.api.getVisitInspectorPhoto({ visitId: ELITE_VISIT });
    expect(second.photo!.url).not.toBe(first.photo!.url);
    // Another academy gets nothing, the same answer as a visit that does not exist.
    const other = owners.find((o) => o.academyId !== visited)!;
    await t.academy(other.academyId);
    const elsewhere = await failure(() => t.api.getVisitInspectorPhoto({ visitId: ELITE_VISIT }));
    expect(elsewhere.code).toBe("not_found");
    const none = await failure(() => t.api.getVisitInspectorPhoto({ visitId: "ins_nothing" }));
    expect(none.code).toBe("not_found");
  });

  it("gives nothing outside the window: a visit that is over, and one closed today", async () => {
    const t = make(authorityId);
    await approvedInspector(t);
    const viewers = await t.api.demo!.listAcademyViewers();
    for (const o of viewers.filter((v) => v.role === "owner")) {
      await t.academy(o.academyId);
      // A done visit of the past (Elite's renewal) is outside every academy's window.
      const past = await failure(() => t.api.getVisitInspectorPhoto({ visitId: RENEWAL }));
      expect(past.code).toBe("not_found");
    }
    // The visit on site today, closed by its inspector: from then on, nothing.
    await t.official("inspector");
    await t.answerAll(ON_SITE_ELSEWHERE);
    let visited: string | null = null;
    for (const o of viewers.filter((v) => v.role === "owner")) {
      await t.academy(o.academyId);
      try {
        await t.api.getVisitInspectorPhoto({ visitId: ON_SITE_ELSEWHERE });
        visited = o.academyId;
        break;
      } catch {
        /* not this academy's visit */
      }
    }
    expect(visited).not.toBeNull();
    await t.official("inspector");
    const preview = await t.api.getVisitClosePreview({ inspectionId: ON_SITE_ELSEWHERE });
    for (const m of preview.missing) {
      if (m.kind === "finding_missing")
        await t.api.recordFinding({
          inspectionId: ON_SITE_ELSEWHERE,
          itemId: m.itemKey,
          severity: "minor",
          what: "Seen on the day.",
          idempotencyKey: key(),
        });
      if (m.kind === "evidence_missing" || m.kind === "reason_missing") {
        const item = (await t.api.getVisitChecklist({ inspectionId: ON_SITE_ELSEWHERE })).sections
          .flatMap((s) => s.items)
          .find((i) => i.id === m.itemKey)!;
        await t.api.answerChecklistItem({
          inspectionId: ON_SITE_ELSEWHERE,
          itemId: m.itemKey,
          answer: item.answer ?? "met",
          note: "Seen on the day.",
          photos: ["place.jpg"],
          idempotencyKey: key(),
        });
      }
    }
    await t.api.closeVisit({
      inspectionId: ON_SITE_ELSEWHERE,
      receipt: "declined",
      idempotencyKey: key(),
    });
    await t.academy(visited!);
    const closed = await failure(() =>
      t.api.getVisitInspectorPhoto({ visitId: ON_SITE_ELSEWHERE }),
    );
    expect(closed.code).toBe("not_found");
  });

  it("shows no photo while none is approved, and the approved one while a newer one waits", async () => {
    const t = make(authorityId);
    const inspector = await t.official("inspector");
    const fileId = await uploadPhoto(t);
    await t.api.submitOfficialPhoto({ fileId, idempotencyKey: key() });
    const viewers = await t.api.demo!.listAcademyViewers();
    let visited: string | null = null;
    for (const o of viewers.filter((v) => v.role === "owner")) {
      await t.academy(o.academyId);
      if ((await t.api.getAcademyVisits()).visits.some((v) => v.id === ELITE_VISIT)) {
        visited = o.academyId;
        break;
      }
    }
    const waiting = await t.api.getVisitInspectorPhoto({ visitId: ELITE_VISIT });
    expect(waiting.photo).toBeNull();
    await t.official("head_of_licensing");
    await t.api.decideOfficialPhoto({
      officialId: inspector.id,
      decision: "approve",
      idempotencyKey: key(),
    });
    await t.official("inspector");
    const newer = await uploadPhoto(t, "newer.jpg");
    const status = await t.api.submitOfficialPhoto({ fileId: newer, idempotencyKey: key() });
    expect(status).toMatchObject({ state: "pending", approvedInUse: true });
    await t.academy(visited!);
    expect((await t.api.getVisitInspectorPhoto({ visitId: ELITE_VISIT })).photo).not.toBeNull();
  });
});
