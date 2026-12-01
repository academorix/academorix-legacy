import { beforeAll, describe, expect, it, vi } from "vitest";
import { safety } from "~encore/clients";

import { idem } from "#lib/testing";
import * as events from "../infra/topics";
import { careWorld, type CareWorld } from "./test-world";

/*
 * `safety.consent-changed` and `safety.mediaConsents` (PR 874 re-review, finding A): the event
 * carries the decision row's own time, is repeated on a retry and on a no-op request, and never
 * turns a saved consent into an error for the guardian.
 */

let w: CareWorld;
let adam: string;
const g = () => ({ authData: w.guardian });

const set = (kind: string, granted: boolean, idempotencyKey = idem()) =>
  safety.setConsent({ idempotencyKey, athleteId: adam, kind, granted }, g());

beforeAll(async () => {
  w = await careWorld("sfcons");
  adam = w.u10.athletes[0]!;
});

describe("safety.consent-changed", () => {
  it("announces the saved answer with the decision's own time", async () => {
    const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
    try {
      const v = await set("photo", false);
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]![0]).toMatchObject({
        version: 1,
        tenantId: w.tenantId,
        athleteId: adam,
        kind: "photo",
        granted: false,
        occurredAt: v.current.photo.at,
      });
      // Ids, the kind and the answer only: no name, no note.
      expect(Object.keys(spy.mock.calls[0]![0]).sort()).toEqual(
        [
          "athleteId",
          "basis",
          "decisionsThrough",
          "dedupeKey",
          "granted",
          "inForce",
          "inForceUntil",
          "kind",
          "occurredAt",
          "pendingPaper",
          "resolvedAt",
          "tenantId",
          "unattributed",
          "version",
        ].sort(),
      );
    } finally {
      spy.mockRestore();
    }
  });

  it("repeats the current answer on a retry and on a no-op request", async () => {
    const key = idem();
    await set("video", false, key);
    const spy = vi.spyOn(events.consentChanged, "publish").mockResolvedValue("msg");
    try {
      // The same request again (served from the idempotency cache) and a fresh request that
      // changes nothing both announce the current answer again.
      const again = await set("video", false, key);
      const noop = await set("video", false);
      expect(spy).toHaveBeenCalledTimes(2);
      for (const [m] of spy.mock.calls)
        expect(m).toMatchObject({
          kind: "video",
          granted: false,
          occurredAt: again.current.video.at,
        });
      expect(noop.history.filter((h) => h.kind === "video")).toHaveLength(1);
    } finally {
      spy.mockRestore();
    }
  });

  it("a failed publish never fails the guardian's request: the consent is saved", async () => {
    const spy = vi
      .spyOn(events.consentChanged, "publish")
      .mockRejectedValue(new Error("pubsub down"));
    try {
      const v = await set("photo", true);
      expect(v.current.photo.granted).toBe(true);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
    const seen = await safety.consentCenter({ athleteId: adam }, g());
    expect(seen.current.photo.granted).toBe(true);
  });
});

describe("safety.mediaConsents", () => {
  it("answers the latest photo, video and marketing decision per athlete, nothing else", async () => {
    await set("marketing", true);
    await set("data_sharing", true);
    await set("photo", false);
    await set("photo", true);
    const { decisions } = await safety.mediaConsents({ authData: w.owner });
    const mine = decisions.filter((d) => d.athleteId === adam);
    expect(mine.map((d) => d.kind).sort()).toEqual(["marketing", "photo", "video"]);
    expect(mine.find((d) => d.kind === "marketing")).toMatchObject({ granted: true });
    expect(mine.find((d) => d.kind === "photo")).toMatchObject({ granted: true });
    expect(mine.find((d) => d.kind === "video")).toMatchObject({ granted: false });
  });
});
