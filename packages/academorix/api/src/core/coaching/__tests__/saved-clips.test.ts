import { describe, expect, it, vi } from "vitest";

import type { AcademorixClient } from "#core/client";
import type { SavedClipView } from "../saved-clips";
import { idempotentWriteOptions } from "#core/react/idempotent-write";
import { savedClipKeys, savedEntryFor } from "#core/react/saved-clips";

const entry = (over: Partial<SavedClipView>): SavedClipView => ({
  id: "svc_1",
  kind: "reel",
  clipId: "hlr_1",
  title: "Saturday highlights",
  savedAt: "2026-11-20T10:00:00.000Z",
  durationSec: 42,
  available: true,
  ...over,
});

describe("saved clips hooks", () => {
  it("keeps every key under the savedClips root the writes refresh", () => {
    expect(savedClipKeys.list()[0]).toBe("savedClips");
    expect(savedClipKeys.all()).toEqual(["savedClips"]);
  });

  it("finds the saved entry by kind and clip id, never by the entry id", () => {
    const items = [entry({}), entry({ id: "svc_2", kind: "community", clipId: "hlr_1" })];
    expect(savedEntryFor(items, "community", "hlr_1")?.id).toBe("svc_2");
    expect(savedEntryFor(items, "reel", "hlr_1")?.id).toBe("svc_1");
    expect(savedEntryFor(items, "reel", "svc_1")).toBeNull();
    expect(savedEntryFor(undefined, "reel", "hlr_1")).toBeNull();
  });

  it("a save sends an idempotency key and refreshes the savedClips root when it settles", async () => {
    const saveClip = vi.fn(async (input: { kind: string; clipId: string }) =>
      entry({ kind: input.kind as SavedClipView["kind"], clipId: input.clipId }),
    );
    const qc = { invalidateQueries: vi.fn(async (_f: unknown) => undefined) };
    const o = idempotentWriteOptions({ saveClip } as unknown as AcademorixClient, qc, "saveClip", {
      roots: ["savedClips"],
    });
    await o.mutationFn({ kind: "community", clipId: "clv_9" });
    const sent = saveClip.mock.calls[0]![0] as unknown as { idempotencyKey: string };
    expect(sent.idempotencyKey.length).toBeGreaterThan(0);
    await o.onSettled(undefined, null, { kind: "community", clipId: "clv_9" });
    expect(qc.invalidateQueries).toHaveBeenCalledWith({ queryKey: ["savedClips"] });
    expect(qc.invalidateQueries).toHaveBeenCalledTimes(1);
  });
});
