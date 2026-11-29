import { newPublicId } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * A session's picture (ACA-706, event-picture.ts): who may set it, what it accepts, and that the
 * detail read carries it. An upload of the `event_picture` purpose is exercised once files
 * accepts that purpose; here: refusals and clearing, which need no upload.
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

beforeAll(async () => {
  w = await opsWorld("epic");
  other = await opsWorld("epic2");
  session = await oneOff(w, 3, "17:00");
});

const setPicture = (fileId: string | null, authData = w.owner, expectedVersion?: number) =>
  scheduling.setEventPicture(
    { idempotencyKey: idem(), id: session, fileId, expectedVersion },
    { authData },
  );

describe("session picture", () => {
  it("a session has no picture until a manager sets one", async () => {
    const d = await scheduling.event({ id: session }, { authData: w.owner });
    expect(d.picture).toBeNull();
  });

  it("only a manager sets it; another academy doesn't see the session", async () => {
    expect(await code(setPicture(null, w.guardian))).toBe("permission_denied");
    expect(await code(setPicture(null, other.owner))).toBe("not_found");
  });

  it("refuses a malformed id and a file that isn't a session picture", async () => {
    expect(await code(setPicture("not-a-file"))).toBe("invalid_argument");
    expect(await code(setPicture(newPublicId("file")))).toBe("invalid_argument");
  });

  it("clearing an absent picture changes nothing; a stale version is aborted", async () => {
    const d = await scheduling.event({ id: session }, { authData: w.owner });
    const r = await setPicture(null, w.owner, d.version);
    expect(r).toMatchObject({ eventId: session, picture: null, version: d.version });
    expect(await code(setPicture(null, w.owner, d.version + 5))).toBe("aborted");
  });

  it("families read the detail with no picture field leaking a file", async () => {
    const d = await scheduling.event({ id: session }, { authData: w.guardian });
    expect(d.picture).toBeNull();
  });
});
