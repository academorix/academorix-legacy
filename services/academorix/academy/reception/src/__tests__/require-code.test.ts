import { beforeAll, describe, expect, it } from "vitest";
import { reception as frontdesk, settings } from "~encore/clients";

import { idem } from "#lib/testing";
import {
  laterToday,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../operations/scheduling/src/__tests__/test-world";

/*
 * Spec 057 V.28: with `reception.checkin.requireCode` on (here for one branch), the desk's
 * tap-to-check-in is refused; members are checked in by their card or band code at the gate.
 */

const code = (p: Promise<unknown>) =>
  p.then(
    () => "ok",
    (e: { code?: string }) => e.code ?? `unknown: ${String(e)}`,
  );

let w: OpsWorld;
let session: string;
beforeAll(async () => {
  w = await opsWorld("deskcode");
  session = await oneOff(w, 0, laterToday());
});

const tap = () =>
  frontdesk.deskCheckIn(
    {
      idempotencyKey: idem(),
      eventId: session,
      athleteIds: [w.u10.athletes[0]!],
      stage: "arrived",
    },
    { authData: w.frontDesk },
  );

describe("check-in needs a code", () => {
  it("refuses a tap check-in once the branch requires a code, and allows it again when off", async () => {
    expect(await code(tap())).toBe("ok");
    const put = (value: boolean) =>
      settings.putValue(
        {
          idempotencyKey: idem(),
          scope: `node:${w.branch.id}`,
          key: "reception.checkin.requireCode",
          value,
        },
        { authData: w.owner },
      );
    await put(true);
    expect(await code(tap())).toBe("failed_precondition");
    await put(false);
    expect(await code(tap())).toBe("ok");
  });
});
