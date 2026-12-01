import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import { createIntentKey, isApiError, isCancelled, RESUMABLE_FROM_BYTES } from "../index";
import {
  failureReason,
  initialUploadState,
  runUpload,
  uploadReducer,
  type UploadEvent,
  type UploadPhase,
  type UploadState,
} from "../core/react/upload";

/*
 * The upload a screen runs, at the level of pure functions (the package has no DOM test library):
 * the reducer of its phases and `runUpload` over the fixture's object store.
 */

const file = (text: string, name = "logo.png", type = "image/png") =>
  Object.assign(new Blob([text], { type }), { name });

async function make(role = "head_of_licensing") {
  const clock = { at: Date.parse("2026-11-14T12:00:00Z") };
  const api = createFixtureOversightApi({
    latencyMs: 0,
    authorityId: "auth_nysa",
    clock: () => clock.at,
  });
  const o = (await api.demo!.listDemoOfficials()).find((x) => x.role === role)!;
  await api.demo!.signInAs({ officialId: o.id, idempotencyKey: "upload-hook-in" });
  const events: UploadEvent[] = [];
  let state: UploadState = initialUploadState;
  return {
    api,
    clock,
    events,
    get state() {
      return state;
    },
    dispatch: (e: UploadEvent) => {
      events.push(e);
      state = uploadReducer(state, e);
    },
    /** A wait that moves the fixture's clock instead of the real one. */
    wait: async (ms: number) => void (clock.at += ms),
    phases: () => {
      const seen: UploadPhase[] = [];
      let s = initialUploadState;
      for (const e of events) {
        s = uploadReducer(s, e);
        if (seen.at(-1) !== s.phase) seen.push(s.phase);
      }
      return seen;
    },
  };
}

describe("the upload reducer", () => {
  it("walks the phases of a good upload and fills the progress to the end", () => {
    const events: UploadEvent[] = [
      { type: "start", fileName: "a.png", total: 100 },
      { type: "creating" },
      { type: "uploading" },
      { type: "progress", sent: 40, total: 100 },
      { type: "progress", sent: 20, total: 100 },
      { type: "completing" },
    ];
    let s = initialUploadState;
    for (const e of events) s = uploadReducer(s, e);
    expect(s).toMatchObject({ phase: "completing", fileName: "a.png" });
    // Progress never goes back.
    expect(s.progress).toEqual({ sent: 40, total: 100 });
    const ref = {
      fileId: "f",
      name: "a.png",
      size: 100,
      contentType: "image/png",
      sha256: "0".repeat(64),
      purpose: "brand_logo_light" as const,
      scanState: "clean" as const,
    };
    s = uploadReducer(s, { type: "done", file: ref });
    expect(s).toMatchObject({ phase: "done", file: ref, progress: { sent: 100, total: 100 } });
    expect(uploadReducer(s, { type: "reset" })).toEqual(initialUploadState);
  });

  it("ignores a late progress event outside the upload and names a failure by its reason", () => {
    let s = uploadReducer(initialUploadState, { type: "start", fileName: "a", total: 10 });
    expect(uploadReducer(s, { type: "progress", sent: 5, total: 10 })).toBe(s);
    s = uploadReducer(s, { type: "failed", error: Object.assign(new Error("x"), {}) });
    expect(s).toMatchObject({ phase: "failed", reason: "unknown" });
    expect(uploadReducer(s, { type: "cancelled" }).phase).toBe("cancelled");
    expect(failureReason(null)).toBe("unknown");
  });
});

describe("runUpload", () => {
  it("hashes, asks for a ticket, sends, completes and waits for the scan", async () => {
    const t = await make();
    const done = await runUpload(
      t.api,
      { purpose: "brand_logo_light", file: file("a logo"), intent: createIntentKey() },
      { dispatch: t.dispatch, wait: t.wait },
    );
    expect(done).toMatchObject({
      scanState: "clean",
      name: "logo.png",
      purpose: "brand_logo_light",
    });
    expect(t.phases()).toEqual([
      "hashing",
      "creating",
      "uploading",
      "completing",
      "scanning",
      "done",
    ]);
    expect(t.state.progress).toEqual({ sent: 6, total: 6 });
    expect(t.state.file?.fileId).toBe(done.fileId);
  });

  it("fails with the reason the server gave and keeps nothing as done", async () => {
    const t = await make();
    const error = await runUpload(
      t.api,
      {
        purpose: "brand_logo_light",
        file: file("%PDF", "doc.pdf", "application/pdf"),
        intent: createIntentKey(),
      },
      { dispatch: t.dispatch, wait: t.wait },
    ).catch((e: unknown) => e);
    expect(isApiError(error, "invalid_argument")).toBe(true);
    expect(t.state).toMatchObject({ phase: "failed", reason: "unsupported_type" });
    expect(t.phases()).toEqual(["hashing", "creating", "failed"]);
  });

  it("fails by the scan's reason and keeps the refused file", async () => {
    const t = await make("inspector");
    const error = await runUpload(
      t.api,
      {
        purpose: "visit_photo",
        file: file("p", "team-photo.jpg", "image/jpeg"),
        intent: createIntentKey(),
      },
      { dispatch: t.dispatch, wait: t.wait },
    ).catch((e: unknown) => e);
    expect(isApiError(error) && error.reason).toBe("photo_refused");
    expect(t.state).toMatchObject({ phase: "failed", reason: "photo_refused" });
    expect(t.state.file).toMatchObject({ scanState: "rejected", reason: "photo_refused" });
    // A device tag has the same effect.
    const tagged = await make("inspector");
    await runUpload(
      tagged.api,
      {
        purpose: "visit_photo",
        file: file("q", "court.jpg", "image/jpeg"),
        tags: ["person"],
        intent: createIntentKey(),
      },
      { dispatch: tagged.dispatch, wait: tagged.wait },
    ).catch(() => undefined);
    expect(tagged.state.reason).toBe("photo_refused");
  });

  it("gives up on a scan that never answers", async () => {
    const t = await make();
    const error = await runUpload(
      t.api,
      { purpose: "brand_logo_light", file: file("slow"), intent: createIntentKey() },
      { dispatch: t.dispatch, wait: async () => undefined, maxPolls: 2 },
    ).catch((e: unknown) => e);
    expect(isApiError(error) && error.reason).toBe("scan_timeout");
    expect(t.state.phase).toBe("failed");
  });

  it("cancels through the signal, then carries on under the same intent where the store stopped", async () => {
    const t = await make();
    const size = RESUMABLE_FROM_BYTES + 500_000;
    const big = Object.assign(
      new Blob([new Uint8Array(size).fill(3)], { type: "application/zip" }),
      {
        name: "zones.zip",
      },
    );
    const intent = createIntentKey();
    const controller = new AbortController();
    const first = await runUpload(
      t.api,
      { purpose: "boundary_import", file: big, intent },
      {
        dispatch: (e) => {
          t.dispatch(e);
          if (e.type === "progress" && e.sent >= 2_000_000) controller.abort();
        },
        signal: controller.signal,
        wait: t.wait,
        chunkBytes: 1_000_000,
      },
    ).catch((e: unknown) => e);
    expect(isCancelled(first)).toBe(true);
    expect(t.state.phase).toBe("cancelled");
    const stopped = t.state.progress!.sent;
    expect(stopped).toBeGreaterThanOrEqual(2_000_000);

    t.events.length = 0;
    const done = await runUpload(
      t.api,
      { purpose: "boundary_import", file: big, intent },
      { dispatch: t.dispatch, wait: t.wait, chunkBytes: 1_000_000 },
    );
    expect(done.size).toBe(size);
    const sent = t.events.flatMap((e) => (e.type === "progress" ? [e.sent] : []));
    // It started from what the store held, not from zero.
    expect(Math.min(...sent)).toBeGreaterThanOrEqual(stopped);
    expect(t.state.phase).toBe("done");
  });
});
