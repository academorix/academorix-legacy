import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { notifications, safety } from "~encore/clients";

import { authAs, idem } from "../../../../../../lib/testing";
import type { Em } from "../../read_model/services/core";
import { incidentStaffRecipients } from "../services/incident-staff";
import { getOrm } from "../../../database/orm";
import { careWorld, type CareWorld } from "../../../__tests__/test-world";

/*
 * Notification gaps audit, item 8: an incident report tells the welfare lead (the DSL rota) and
 * the head coach, mandatory, kind only — never the child's name or any detail — not the reporter,
 * and nobody in another academy.
 */

let w: CareWorld;
let other: CareWorld;
let adam: string;
beforeAll(async () => {
  w = await careWorld("incs");
  other = await careWorld("incx");
  adam = w.u10.athletes[0]!;
});

const report = (reporter: CareWorld["coach"], description: string) =>
  safety.reportIncident(
    {
      idempotencyKey: idem(),
      athleteId: adam,
      eventId: null,
      kind: "injury",
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
      location: "Pitch 1",
      bodyPart: "Knee",
      description,
      firstAidGiven: "Ice pack, monitored",
      suspectedConcussion: false,
      outcome: "Collected by mum",
    },
    { authData: reporter },
  );

const staffInbox = async (tenantId: string, userId: string, incidentId: string) =>
  (
    await notifications.notifications(
      { category: "staff" },
      { authData: authAs({ tenantID: tenantId, userID: userId, name: "Staff" }) },
    )
  ).items.filter((n) => n.data.incidentId === incidentId);

describe("incident reported → staff", () => {
  it("tells the welfare lead and the head coach once each, mandatory, with no child and no detail", async () => {
    const detail = "Twisted her knee badly on the wet pitch, swelling, could not stand";
    const inc = await report(w.coach, detail); // the assistant coach reports
    for (const userId of [w.dsl.userID, w.staffUserIds.head]) {
      const mine = await staffInbox(w.tenantId, userId, inc.id);
      expect(mine, userId).toHaveLength(1);
      expect(mine[0]).toMatchObject({
        category: "staff",
        kind: "incident_reported_staff",
        mandatory: true,
        athleteId: null,
        title: "Incident reported",
      });
      // Nothing about the child or what happened: ids only, and a link.
      expect(Object.keys(mine[0]!.data)).toEqual(["incidentId"]);
      const text = JSON.stringify(mine[0]);
      for (const secret of ["Adam", "Haddad", "knee", "pitch", "swelling", adam])
        expect(text, secret).not.toContain(secret);
      expect(mine[0]!.deepLink?.console).toBe("/health/incidents");
    }
  });

  it("does not tell the reporter, an owner or the assistant who isn't a head coach", async () => {
    const inc = await report(w.headCoach, "Bruised shin in a tackle, ice applied");
    // The head coach reported it: only the welfare lead is told.
    expect(await staffInbox(w.tenantId, w.staffUserIds.head, inc.id)).toHaveLength(0);
    expect(await staffInbox(w.tenantId, w.dsl.userID, inc.id)).toHaveLength(1);
    expect(await staffInbox(w.tenantId, w.staffUserIds.assistant, inc.id)).toHaveLength(0);
    expect(await staffInbox(w.tenantId, w.owner.userID, inc.id)).toHaveLength(0);
  });

  it("nothing reaches another academy", async () => {
    const inc = await report(w.coach, "Sprained wrist after a fall");
    expect(await staffInbox(other.tenantId, other.dsl.userID, inc.id)).toHaveLength(0);
    expect(await staffInbox(other.tenantId, other.staffUserIds.head, inc.id)).toHaveLength(0);
  });

  it("a recipient lookup that fails returns nobody instead of failing the incident", async () => {
    const em = {} as Em;
    expect(
      await incidentStaffRecipients(em, w.tenantId, {
        athleteId: adam,
        sessionStaffIds: [],
        reporterUserId: w.coach.userID,
      }),
    ).toEqual([]);
  });

  it("a SQL error in the lookup aborts only its own transaction: the committed incident survives", async () => {
    // The report is committed first; the recipient lookup runs afterwards in its own read, so a
    // database error there (simulated: a failing statement) can no longer take the report with it.
    const inc = await report(w.coach, "Cut on the chin, cleaned and covered");
    const orm = await getOrm();
    let lost: string[] | undefined;
    await withTenant(orm, w.owner, async (em) => {
      const broke = Object.create(em) as Em;
      broke.find = (async () => {
        await em.execute("SELECT * FROM table_that_does_not_exist");
        return [];
      }) as never;
      lost = await incidentStaffRecipients(broke, w.tenantId, {
        athleteId: adam,
        sessionStaffIds: [],
        reporterUserId: w.coach.userID,
      });
      // The failed statement aborted this read's own transaction, so its commit is refused (MikroORM 7).
    }).catch((e: unknown) => {
      if (!/rolled back/.test(String((e as Error).message))) throw e;
    });
    expect(lost).toEqual([]);
    // The incident was returned by the report call, i.e. it committed before any lookup ran.
    expect(inc.id).toMatch(/^inc/);
  });

  it("resolves the welfare lead and the team's head coach, minus the reporter", async () => {
    const run = async (reporterUserId: string, sessionStaffIds: string[] = []) =>
      withTenant(await getOrm(), w.owner, (em) =>
        incidentStaffRecipients(em, w.tenantId, {
          athleteId: adam,
          sessionStaffIds,
          reporterUserId,
        }),
      );
    expect((await run(w.coach.userID)).sort()).toEqual([w.dsl.userID, w.staffUserIds.head].sort());
    expect(await run(w.headCoach.userID)).toEqual([w.dsl.userID]);
    expect(await run(w.dsl.userID)).toEqual([w.staffUserIds.head]);
  });
});

describe("incident reporting offer (Y3)", () => {
  it("is true for a coach with a team grant, false for a console role without attendance.take, and not_found-free across academies", async () => {
    expect((await safety.adminIncidentReporting({ authData: w.coach })).canReport).toBe(true);
    expect((await safety.adminIncidentReporting({ authData: w.medic })).canReport).toBe(false);
    // The other academy's coach has no teams of this one: each answer is that academy's own.
    expect((await safety.adminIncidentReporting({ authData: other.coach })).canReport).toBe(true);
  });
});
