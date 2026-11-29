import { withTenant } from "@academorix/db";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { medical } from "~encore/clients";

import { idem } from "../../../../../../lib/testing";
import { careWorld, type CareWorld } from "../../../../../safety/src/__tests__/test-world";
import { ClearanceReminderRow } from "../../../database/entities/entities";
import { runClearancesFor } from "../actions/lifecycle";
import { getOrm } from "../../../database/orm";

/* Row 2.55: the clearance lifecycle cron — once-per-threshold reminders and the lapse. */

let w: CareWorld;
let ath: string;
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  w = await careWorld("mlc");
  ath = w.u10.athletes[0]!;
  await medical.recordClearance(
    {
      idempotencyKey: idem(),
      athleteId: ath,
      kind: "pre_participation",
      outcome: "cleared",
      issuedOn: day(-5),
      expiresOn: day(40),
      reference: "CL-9",
    },
    { authData: w.medic },
  );
});

afterEach(() => vi.useRealTimers());

const word = async () =>
  (await medical.teamMedicalStatus({ teamId: w.u10.id }, { authData: w.headCoach })).athletes.find(
    (x) => x.athleteId === ath,
  )?.clearance;

describe("clearance lifecycle cron", () => {
  it("one reminder per threshold, then one lapse that flips eligibility", async () => {
    const run = (n: number) => runClearancesFor(w.tenantId, day(n));
    expect(await run(0)).toEqual({ reminders: 0, lapsed: 0 });
    expect(await run(10)).toEqual({ reminders: 1, lapsed: 0 }); // 30 days
    expect(await run(11)).toEqual({ reminders: 0, lapsed: 0 });
    expect(await run(26)).toEqual({ reminders: 1, lapsed: 0 }); // 14
    expect(await run(33)).toEqual({ reminders: 1, lapsed: 0 }); // 7
    expect(await run(40)).toEqual({ reminders: 1, lapsed: 0 }); // the day
    expect(await run(40)).toEqual({ reminders: 0, lapsed: 0 });

    expect(await word()).toBe("valid");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${day(41)}T06:00:00Z`));
    expect(await word()).toBe("expired");
    vi.useRealTimers();

    expect(await run(41)).toEqual({ reminders: 0, lapsed: 1 });
    expect(await run(42)).toEqual({ reminders: 0, lapsed: 0 });

    const steps = await withTenant(await getOrm(), w.owner, async (em) =>
      (await em.find(ClearanceReminderRow, {})).map((m) => m.step).sort(),
    );
    expect(steps).toEqual(["0", "14", "30", "7", "lapsed"]);
  });
});
