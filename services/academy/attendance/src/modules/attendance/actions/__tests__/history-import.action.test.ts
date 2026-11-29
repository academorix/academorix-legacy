import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { attendance, scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../../lib/testing";
import {
  dayFromNow,
  oneOff,
  opsWorld,
  type OpsWorld,
} from "../../../../../../scheduling/src/__tests__/test-world";
import { MarkRow, RegisterRow } from "../../../../database/entities/entities";
import { getOrm } from "../../../../database/orm";

/*
 * Backlog J2: the attendance history import (history-import.ts). Marks are written to a
 * confirmed register, born recorded (no entitlement is consumed, no absence alert is raised),
 * only for imported sessions, athletes on the team, once per (session, athlete); owner only.
 */

let w: OpsWorld;
let sessionIds: Record<string, string>;
const HEAD = "external_id,athlete,status,note";

const run = (rows: string[], dryRun: boolean, key = idem(), authData = w.owner) =>
  attendance.importAttendanceHistory(
    { idempotencyKey: key, csv: [HEAD, ...rows].join("\n"), dryRun },
    { authData },
  );

beforeAll(async () => {
  w = await opsWorld("atthist");
  const loaded = await scheduling.importSessionHistory(
    {
      idempotencyKey: idem(),
      dryRun: false,
      csv: [
        "external_id,team,title,start,duration_minutes,status",
        `ah-1,U10 Boys,Old training,${dayFromNow(-12)} 17:00,60,`,
        `ah-2,U10 Boys,Old training two,${dayFromNow(-11)} 17:00,60,`,
        `ah-x,U10 Boys,Called off,${dayFromNow(-10)} 17:00,60,cancelled`,
      ].join("\n"),
    },
    { authData: w.owner },
  );
  if (loaded.created.length !== 3) throw new Error("the history sessions were not loaded");
  sessionIds = Object.fromEntries(
    (
      await scheduling.importedSessions(
        { externalIds: ["ah-1", "ah-2", "ah-x"] },
        { authData: w.owner },
      )
    ).sessions.map((s) => [s.externalId, s.eventId]),
  );
});

describe("importAttendanceHistory", () => {
  it("dry run reports rows and writes nothing", async () => {
    const [p, q] = w.u10.athletes;
    const r = await run(
      [`ah-1,${p},present,`, `ah-1,${q},late,traffic`, "nope,ath_x,present,"],
      true,
    );
    expect([r.valid, r.invalid, r.written]).toEqual([2, 1, 0]);
    const sheet = await attendance.attendance(
      { eventId: sessionIds["ah-1"]! },
      { authData: w.owner },
    );
    expect(sheet.state).toBe("draft");
  });

  it("commits to a confirmed register, silently, and a re-run changes nothing", async () => {
    const [p, q, r3] = w.u10.athletes;
    const key = idem();
    const file = [
      `ah-1,${p},present,`,
      `ah-1,${q},excused,Family trip`,
      `ah-2,${p},absent,`,
      `ah-2,${r3},late,`,
    ];
    const first = await run(file, false, key);
    expect([first.written, first.sessions.length]).toEqual([4, 2]);
    expect(await run(file, false, key)).toEqual(first);
    const again = await run(file, false);
    expect([again.valid, again.existing, again.written]).toEqual([0, 4, 0]);

    const sheet = await attendance.attendance(
      { eventId: sessionIds["ah-1"]! },
      { authData: w.owner },
    );
    expect(sheet).toMatchObject({ state: "confirmed", locked: true });
    expect(sheet.marks.find((m) => m.athleteId === q)).toMatchObject({
      status: "excused",
      note: "Family trip",
    });

    // Born recorded: commerce is never told, so no unit is consumed; no streak was computed.
    const { marks, reg } = await withTenant(
      await getOrm(),
      { tenantID: w.tenantId },
      async (em) => ({
        marks: await em.find(
          MarkRow,
          { eventId: sessionIds["ah-2"] as never },
          { filters: { scope: false } },
        ),
        reg: await em.findOne(
          RegisterRow,
          { eventId: sessionIds["ah-2"] as never },
          { filters: { scope: false } },
        ),
      }),
    );
    expect(marks).toHaveLength(2);
    for (const m of marks) {
      expect(m.revision).toBe(0);
      expect(m.recordedStatus).toBe(m.status);
    }
    expect(reg).toMatchObject({ state: "confirmed", version: 1 });
  });

  it("refuses a different status for a recorded mark, other teams' athletes, and cancelled sessions", async () => {
    const [p] = w.u10.athletes;
    const r = await run(
      [`ah-1,${p},absent,`, `ah-2,${w.u12.athletes[0]},present,`, `ah-x,${p},present,`],
      true,
    );
    expect(r.rows.map((x) => x.errors.map((e) => e.field))).toEqual([
      ["status"],
      ["athlete"],
      ["external_id"],
    ]);
    await expect(run([`ah-1,${p},absent,`], false)).rejects.toMatchObject({
      code: "failed_precondition",
    });
  });

  it("only imported sessions answer; a normal session can't take history", async () => {
    const normal = await oneOff(w, 5);
    expect(normal).toBeTruthy();
    const [p] = w.u10.athletes;
    const r = await run([`${normal},${p},present,`], true);
    expect(r.rows[0]!.errors[0]!.field).toBe("external_id");
  });

  it("an admin may dry-run it too", async () => {
    const admin = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.owner.grants[0]!.scopePath)],
      name: "Ada Admin",
    });
    const [p] = w.u10.athletes;
    const r = await run([`ah-1,${p},present,`], true, idem(), admin);
    expect(r.invalid).toBe(0);
  });

  it("is for owners and admins only", async () => {
    const [p] = w.u10.athletes;
    for (const who of [w.headCoach, w.frontDesk, w.guardian])
      await expect(run([`ah-1,${p},present,`], true, idem(), who)).rejects.toMatchObject({
        code: "permission_denied",
      });
  });
});
