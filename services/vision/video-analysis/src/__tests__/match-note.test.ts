// Academorix file contract:
// Purpose: proves the coach's spoken note on a match (ACA-1430): off means not_found; the coach keeps, replaces, plays and removes one; it stays with the match and goes with it; nobody but the team's coach and the staff who may open the match can reach it.
// Boundary: encore test world of video-analysis with the local fake file scan; synthetic academies and users; no real audio.
// Runtime: vitest (encore test), written to run on the testbed
// Governing contract: apps/academorix/docs/src/internal/adr/0041-video-analysis-pipeline.md

import { withTenant } from "@academorix/db";
import { MATCH_NOTE_PURPOSE } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { files, settings, video_analysis } from "~encore/clients";

import type { AuthData } from "../../../../platform/service-kit/auth-data";
import { code } from "../../../../care/safety/src/__tests__/test-world";
import { idem } from "../../../../platform/service-kit/testing";
import { VideoMatchNoteRow } from "../database/entities/entities";
import { M4A_BYTES, recording } from "../modules/video_analysis/functions/test-fixtures";
import { getOrm } from "../database/orm";
import { forgetSkillsSettings } from "../modules/skills_challenges/listeners/skills-settings.listener";
import { setTenantFlag, videoWorld, type VideoWorld } from "./test-world";

/*
 * The coach's spoken note on a match (`video.matchNote`, off everywhere), Encore test:
 * - off (the default): every endpoint is not_found for the coach, and nothing is stored;
 * - on: the coach keeps a recording they uploaded (purpose `match_note`, clean, theirs) with the
 *   match, plays it through a five-minute link, replaces it (the earlier file goes) and removes it;
 * - what it refuses: a file someone else uploaded, a message's voice note, a file still being
 *   checked, a file already kept with another match;
 * - staff only: another team's coach, guardians, the adult athlete and another academy get
 *   not_found; the owner reads it by the academy's logged policy and is closed out when the
 *   academy chooses "coaches and families only";
 * - the generic download answers nobody; deleting the match deletes the file and the row.
 */

let w: VideoWorld;
let other: VideoWorld;
let matchId = "";
let secondMatchId = "";
const as = () => ({ authData: w.coach });

const note = (who: AuthData = w.coach, id = matchId) =>
  video_analysis.videoMatchNote({ id }, { authData: who });
const keep = (fileId: string, who: AuthData = w.coach, id = matchId) =>
  video_analysis.setVideoMatchNote({ idempotencyKey: idem(), id, fileId }, { authData: who });
const remove = (who: AuthData = w.coach, id = matchId) =>
  video_analysis.removeVideoMatchNote({ idempotencyKey: idem(), id }, { authData: who });
const play = (who: AuthData = w.coach, id = matchId) =>
  video_analysis.playVideoMatchNote({ id }, { authData: who });
/** Whether the files service still signs this file for the match that kept it. */
const signed = async (fileId: string, owner = matchId) =>
  code(files.ownedFileUrl({ fileId, ownerId: owner, purpose: MATCH_NOTE_PURPOSE }, as()));
const rows = async (tenantId: string) =>
  withTenant(await getOrm(), { tenantID: tenantId }, (em) => em.count(VideoMatchNoteRow, {}));

beforeAll(async () => {
  w = await videoWorld("vmn");
  other = await videoWorld("vmx");
  for (const x of [w, other]) await setTenantFlag(x.tenantId, "video.analysis", true);
  matchId = (
    await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId: w.fixtureId }, as())
  ).id;
  secondMatchId = (
    await video_analysis.createVideoMatch({ idempotencyKey: idem(), fixtureId: w.fixture2Id }, as())
  ).id;
});
afterAll(async () => {
  for (const x of [w, other])
    for (const k of ["video.analysis", "video.matchNote"]) await setTenantFlag(x.tenantId, k, null);
});

describe("video.matchNote off (the default)", () => {
  it("every endpoint is not_found, for the coach too, and nothing is stored", async () => {
    const file = await recording(w.coach, w.tenantId);
    expect(await code(note())).toBe("not_found");
    expect(await code(keep(file))).toBe("not_found");
    expect(await code(remove())).toBe("not_found");
    expect(await code(play())).toBe("not_found");
    expect(await rows(w.tenantId)).toBe(0);
  });
});

describe("keeping, playing, replacing and removing a note", () => {
  let first = "";
  let noteId = "";

  it("a match has no note until the coach keeps one", async () => {
    await setTenantFlag(w.tenantId, "video.matchNote", true);
    expect(await note()).toEqual({ matchId, note: null });
    expect(await code(play())).toBe("not_found");
    expect(await code(remove())).toBe("not_found");
  });

  it("keeps the coach's own clean recording with the match", async () => {
    first = await recording(w.coach, w.tenantId, { durationSeconds: 42 });
    const kept = await keep(first);
    expect(kept.matchId).toBe(matchId);
    expect(kept.note).toMatchObject({ durationS: 42, mine: true });
    expect(kept.note?.id).toMatch(/^vmn_/);
    noteId = kept.note?.id ?? "";
    expect(await note()).toEqual(kept);
    // The files service now signs it for this match and purpose, and for no other match.
    expect(await signed(first)).toBe("ok");
    expect(await signed(first, secondMatchId)).toBe("not_found");
    expect(await rows(w.tenantId)).toBe(1);
  });

  it("the same intent again is the same note, not a second one", async () => {
    const key = idem();
    const a = await video_analysis.setVideoMatchNote(
      { idempotencyKey: key, id: matchId, fileId: first },
      as(),
    );
    const b = await video_analysis.setVideoMatchNote(
      { idempotencyKey: key, id: matchId, fileId: first },
      as(),
    );
    expect(b).toEqual(a);
    expect(a.note?.id).toBe(noteId);
    expect(await rows(w.tenantId)).toBe(1);
  });

  it("plays through a short-lived signed link; the generic download answers nobody", async () => {
    const link = await play();
    expect(link.url).toBeTruthy();
    expect(link.durationS).toBe(42);
    expect(Date.parse(link.expiresAt)).toBeGreaterThan(Date.now());
    expect(Date.parse(link.expiresAt)).toBeLessThanOrEqual(Date.now() + 6 * 60_000);
    expect(await code(files.downloadUrl({ fileId: first }, as()))).toBe("not_found");
    expect(await code(files.downloadUrl({ fileId: first }, { authData: w.owner }))).toBe(
      "not_found",
    );
  });

  it("recording again replaces the note and removes the earlier file", async () => {
    const second = await recording(w.coach, w.tenantId, { durationSeconds: 90 });
    const kept = await keep(second);
    expect(kept.note).toMatchObject({ id: noteId, durationS: 90, mine: true });
    expect(await signed(second)).toBe("ok");
    expect(await signed(first)).toBe("not_found");
    expect(await rows(w.tenantId)).toBe(1);
    first = second;
  });

  it("refuses a file someone else uploaded, a message's voice note, one still being checked and one kept with another match", async () => {
    const theirs = await recording(w.owner, w.tenantId);
    expect(await code(keep(theirs))).toBe("not_found");
    const message = await recording(w.coach, w.tenantId, { purpose: "message" });
    expect(await code(keep(message))).toBe("invalid_argument");
    const pending = await files.requestUpload(
      {
        idempotencyKey: idem(),
        purpose: MATCH_NOTE_PURPOSE,
        name: "later.m4a",
        mime: "audio/mp4",
        sizeBytes: M4A_BYTES.length,
        durationSeconds: 10,
      },
      as(),
    );
    expect(await code(keep(pending.file.id))).toBe("failed_precondition");
    // The recording kept with this match belongs to it for good.
    expect(await code(keep(first, w.coach, secondMatchId))).toBe("not_found");
    // None of that touched the note.
    expect((await note()).note).toMatchObject({ id: noteId, durationS: 90 });
  });

  it("removes the note and its file; a second removal finds nothing", async () => {
    await remove();
    expect(await note()).toEqual({ matchId, note: null });
    expect(await signed(first)).toBe("not_found");
    expect(await code(play())).toBe("not_found");
    expect(await rows(w.tenantId)).toBe(0);
    expect(await code(remove())).toBe("not_found");
  });
});

describe("who can reach a note", () => {
  let file = "";

  it("the owner reads it by the academy's logged policy; their own recording is not 'mine'", async () => {
    file = await recording(w.coach, w.tenantId);
    await keep(file);
    const seen = await note(w.owner);
    expect(seen.note).toMatchObject({ durationS: 42, mine: false });
    expect((await play(w.owner)).url).toBeTruthy();
  });

  it("staff who are not on the team, guardians, the adult athlete and another academy get not_found", async () => {
    await setTenantFlag(other.tenantId, "video.matchNote", true);
    for (const who of [w.otherCoach, w.guardian, w.g3, w.g4, w.adult, other.coach, other.owner]) {
      expect(await code(note(who))).toBe("not_found");
      expect(await code(play(who))).toBe("not_found");
      expect(await code(remove(who))).toBe("not_found");
      expect(await code(keep(file, who))).toBe("not_found");
    }
    // The note is untouched by all of it.
    expect((await note()).note).not.toBeNull();
  });

  it("the academy's choice 'coaches and families only' closes it to the owner, not to the coach", async () => {
    const put = (value: string) =>
      settings.putValue(
        { idempotencyKey: idem(), scope: "tenant", key: "video.teamAccess.ownerAdminView", value },
        { authData: w.owner },
      );
    await put("coaches_and_families_only");
    await forgetSkillsSettings(w.tenantId);
    try {
      expect(await code(note(w.owner))).toBe("not_found");
      expect(await code(play(w.owner))).toBe("not_found");
      expect((await note()).note).not.toBeNull();
    } finally {
      await put("owner_admin_logged");
      await forgetSkillsSettings(w.tenantId);
    }
  });

  it("another academy's rows are invisible to this one's isolation boundary", async () => {
    expect(await rows(w.tenantId)).toBe(1);
    expect(await rows(other.tenantId)).toBe(0);
  });
});

describe("deleting the match", () => {
  it("deletes the note's file and its row with it", async () => {
    const file = await recording(w.coach, w.tenantId, { durationSeconds: 7 });
    await keep(file);
    expect(await signed(file)).toBe("ok");
    await video_analysis.deleteVideoMatch({ idempotencyKey: idem(), id: matchId }, as());
    expect(await signed(file)).toBe("not_found");
    expect(await rows(w.tenantId)).toBe(0);
  });
});
