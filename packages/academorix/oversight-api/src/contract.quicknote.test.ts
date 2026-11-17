import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "./fixture/index";
import { isApiError, OVERSIGHT_METHOD_DOMAINS, OVERSIGHT_WRITES } from "./index";

/*
 * The inspector's quick note (design canvas, board CcInspectorPhone), in the style of
 * contract.field.test.ts: written against `OversightApi`, run for both sample authorities.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const ON_SITE = "ins_today_3";
const OTHER_INSPECTOR_VISIT = "ins_today_4";

const key = (() => {
  let n = 0;
  return () => `quicknote-test-${(n += 1)}`;
})();

function make(authorityId: string) {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  return {
    api,
    async signInAs(role: string, nth = 0) {
      const official = (await api.demo!.listDemoOfficials()).filter((o) => o.role === role)[nth];
      if (!official) throw new Error(`no sample official ${nth} with role ${role}`);
      await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
      return official;
    },
  };
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

describe.each(AUTHORITIES)("the inspector's quick note (%s)", (authorityId) => {
  it("lists its calls in the registry", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.getQuickNotes).toBe("inspections");
    expect(OVERSIGHT_METHOD_DOMAINS.saveQuickNote).toBe("inspections");
    expect(OVERSIGHT_WRITES).toContain("saveQuickNote");
    expect(OVERSIGHT_WRITES).not.toContain("getQuickNotes");
  });

  it("offers the caller's own visits, today's first and the one on site marked", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const { targets, notes } = await api.getQuickNotes();
    expect(notes).toEqual([]);
    expect(targets.length).toBeGreaterThanOrEqual(3);
    const today = targets.filter((t) => t.today);
    expect(targets.slice(0, today.length)).toEqual(today);
    expect(today.map((t) => t.time)).toEqual(today.map((t) => t.time).sort());
    expect(targets.find((t) => t.onSite)?.inspectionId).toBe(ON_SITE);
    // Nobody else's visit is on the list.
    expect(targets.map((t) => t.inspectionId)).not.toContain(OTHER_INSPECTOR_VISIT);
  });

  it("puts a note on a visit, trimmed, newest first", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const first = await api.saveQuickNote({
      inspectionId: ON_SITE,
      text: "  Car park gate beside court 4 has no self-closing latch.  ",
      photo: "Gate, court 4.jpg",
      idempotencyKey: key(),
    });
    expect(first).toMatchObject({
      inspectionId: ON_SITE,
      text: "Car park gate beside court 4 has no self-closing latch.",
      photo: "Gate, court 4.jpg",
      date: "2026-11-14",
      pending: false,
    });
    const target = (await api.getQuickNotes()).targets.find((t) => t.inspectionId !== ON_SITE)!;
    const second = await api.saveQuickNote({
      inspectionId: target.inspectionId,
      text: "Ask for the new fire plan.",
      idempotencyKey: key(),
    });
    expect(second.photo).toBeUndefined();
    const { notes } = await api.getQuickNotes();
    expect(notes.map((n) => n.id)).toEqual([second.id, first.id]);
    expect(notes[1]!.academy.id).toBe(first.academy.id);
  });

  it("replays the same key without a second note", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const k = key();
    const a = await api.saveQuickNote({ inspectionId: ON_SITE, text: "Once.", idempotencyKey: k });
    const b = await api.saveQuickNote({ inspectionId: ON_SITE, text: "Once.", idempotencyKey: k });
    expect(b).toEqual(a);
    expect((await api.getQuickNotes()).notes).toHaveLength(1);
  });

  it("refuses an empty or long note and a photo a person may be in", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const attempt = (over: { text?: string; photo?: string }) =>
      failure(() =>
        api.saveQuickNote({
          inspectionId: ON_SITE,
          text: "A note.",
          idempotencyKey: key(),
          ...over,
        }),
      );
    for (const [over, field] of [
      [{ text: "   " }, "text"],
      [{ text: "x".repeat(501) }, "text"],
      [{ photo: "team photo.jpg" }, "photo"],
      [{ photo: "" }, "photo"],
    ] as const) {
      const error = await attempt(over);
      expect(isApiError(error, "invalid_argument")).toBe(true);
      expect((error as { details?: { field: string }[] }).details?.[0]?.field).toBe(field);
    }
    expect((await api.getQuickNotes()).notes).toEqual([]);
  });

  it("answers not_found for a visit that is not the caller's own", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    for (const inspectionId of [OTHER_INSPECTOR_VISIT, "ins_nope"]) {
      const error = await failure(() =>
        api.saveQuickNote({ inspectionId, text: "A note.", idempotencyKey: key() }),
      );
      expect(isApiError(error, "not_found")).toBe(true);
    }
  });

  it("is for an inspector only", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("head_of_licensing");
    for (const run of [
      () => api.getQuickNotes(),
      () => api.saveQuickNote({ inspectionId: ON_SITE, text: "A note.", idempotencyKey: key() }),
    ]) {
      const error = await failure(run);
      expect(isApiError(error, "permission_denied") || isApiError(error, "not_found")).toBe(true);
    }
  });

  it("keeps a note on the device while offline, and sends it when online again", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    const before = (await api.getInspectorHome()).device.pending;
    await api.setInspectorDeviceOffline({ offline: true, idempotencyKey: key() });
    const note = await api.saveQuickNote({
      inspectionId: ON_SITE,
      text: "Saved without a connection.",
      idempotencyKey: key(),
    });
    expect(note.pending).toBe(true);
    const home = await api.getInspectorHome();
    expect(home.device.pending).toBe(before + 1);
    expect(home.outbox.filter((e) => e.kind === "note")).toMatchObject([
      { inspectionId: ON_SITE, count: 1 },
    ]);
    expect((await api.getQuickNotes()).device.pending).toBe(before + 1);

    const back = await api.setInspectorDeviceOffline({ offline: false, idempotencyKey: key() });
    expect(back.sent).toBeGreaterThanOrEqual(1);
    expect((await api.getQuickNotes()).notes[0]!.pending).toBe(false);
    expect((await api.getInspectorHome()).outbox.filter((e) => e.kind === "note")).toEqual([]);
  });

  it("is cleared by the reset", async () => {
    const { api, signInAs } = make(authorityId);
    const official = await signInAs("inspector");
    await api.saveQuickNote({ inspectionId: ON_SITE, text: "A note.", idempotencyKey: key() });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    expect((await api.getQuickNotes()).notes).toEqual([]);
  });

  it("holds no field that could name a child", async () => {
    const { api, signInAs } = make(authorityId);
    await signInAs("inspector");
    await api.saveQuickNote({ inspectionId: ON_SITE, text: "A note.", idempotencyKey: key() });
    expect(JSON.stringify(await api.getQuickNotes())).not.toMatch(
      /"(athleteName|childName|firstName|lastName|dateOfBirth|dob|guardian\w*)"/i,
    );
  });
});
