import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * A venue's picture (ACA-706, venue-picture.ts): who may set it, what it accepts, and that a
 * session's detail carries its venue's picture. An upload of the `venue_picture` purpose is
 * exercised once files accepts that purpose; here: refusals and clearing, which need no upload.
 */

const code = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
};

let w: OpsWorld;
let other: OpsWorld;
let session = "";
let venue = "";
let hall = "";

beforeAll(async () => {
  w = await opsWorld("vpic");
  other = await opsWorld("vpic2");
  session = await oneOff(w, 4, "17:00");
  // The session is on pitch 1, a space under the world's venue.
  venue = w.resources.venue;
  hall = w.resources.pitch1;
});

const setPicture = (
  id: string,
  fileId: string | null,
  authData = w.owner,
  expectedVersion?: number,
) =>
  scheduling.setVenuePicture({ idempotencyKey: idem(), id, fileId, expectedVersion }, { authData });

describe("venue picture", () => {
  it("a session's detail has no venue picture until a manager sets one", async () => {
    const d = await scheduling.event({ id: session }, { authData: w.owner });
    expect(d.venuePicture).toBeNull();
  });

  it("only a manager sets it; another academy's venue is not found", async () => {
    expect(await code(setPicture(venue, null, w.guardian))).toBe("permission_denied");
    expect(await code(setPicture(venue, null, other.owner))).toBe("not_found");
    expect(await code(setPicture(newPublicId("resource"), null))).toBe("not_found");
  });

  it("only a venue takes a picture, not a pitch under it", async () => {
    expect(await code(setPicture(hall, null))).toBe("failed_precondition");
  });

  it("refuses a malformed id and a file that isn't a venue picture", async () => {
    expect(await code(setPicture(venue, "not-a-file"))).toBe("invalid_argument");
    expect(await code(setPicture(venue, newPublicId("file")))).toBe("invalid_argument");
  });

  it("clearing an absent picture changes nothing; a stale version is aborted", async () => {
    const first = await setPicture(venue, null);
    expect(first).toMatchObject({ resourceId: venue, picture: null });
    expect(await code(setPicture(venue, null, w.owner, first.version + 5))).toBe("aborted");
  });

  it("families read a session's detail with no venue file leaking", async () => {
    const d = await scheduling.event({ id: session }, { authData: w.guardian });
    expect(d.venuePicture).toBeNull();
  });
});
