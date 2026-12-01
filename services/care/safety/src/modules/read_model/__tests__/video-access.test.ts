import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { safety } from "~encore/clients";

import { careWorld, type CareWorld } from "../../../__tests__/test-world";
import { VIDEO_ACCESS_RESOURCE, videoAccessLine } from "../functions/video-access.function";

/*
 * The family access-log line for an owner's or admin's view of a team's match video
 * (`video.teamAccess.ownerAdminView`, default "owner_admin_logged"): one line per viewer and
 * child within ten minutes, shown to the child's guardians and console staff like a medical read.
 */

let w: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("vidacc");
  adam = w.u10.athletes[0]!;
});

const videoLines = async () =>
  (await safety.accessLog({ athleteId: adam }, { authData: w.guardian })).entries.filter(
    (e) => e.resource === VIDEO_ACCESS_RESOURCE,
  );

describe("videoAccessLine", () => {
  it("names the viewer and says owner or admin, never what was watched", () => {
    expect(videoAccessLine("  Sara \n Owner ")).toBe(
      "Sara Owner (owner or admin) opened the team's match video",
    );
  });
});

describe("safety.recordVideoAccess", () => {
  it("writes one line for an admin, shown to the child's guardian", async () => {
    const r = await safety.recordVideoAccess({ athleteIds: [adam] }, { authData: w.admin });
    expect(r.written).toBe(1);
    const lines = await videoLines();
    expect(lines).toHaveLength(1);
    expect(lines[0]!.actorUserId).toBe(w.admin.userID);
    expect(lines[0]!.reason).toContain("opened the team's match video");
  });

  it("is one line per viewer and child within ten minutes", async () => {
    const again = await safety.recordVideoAccess({ athleteIds: [adam] }, { authData: w.admin });
    expect(again.written).toBe(0);
    expect(await videoLines()).toHaveLength(1);
  });

  it("console staff see the line too", async () => {
    const rows = (await safety.adminAccessLog({}, { authData: w.admin })).rows.filter(
      (e) => e.resource === VIDEO_ACCESS_RESOURCE && e.athleteId === adam,
    );
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it("a guardian opening their own child's video gets no line", async () => {
    const r = await safety.recordVideoAccess({ athleteIds: [adam] }, { authData: w.guardian });
    expect(r.written).toBe(0);
  });

  it("an unknown id writes nothing", async () => {
    const r = await safety.recordVideoAccess(
      { athleteIds: [newPublicId("athlete"), "not-an-id"] },
      { authData: w.admin },
    );
    expect(r.written).toBe(0);
  });
});
