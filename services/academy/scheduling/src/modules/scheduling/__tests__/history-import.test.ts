import { withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { scheduling } from "~encore/clients";

import { authAs, grant, idem } from "../../../../../../lib/testing";
import { EventRow, RsvpRow } from "../../../database/entities/entities";
import { getOrm } from "../../../database/orm";
import { dayFromNow, oneOff, opsWorld, type OpsWorld } from "../../../__tests__/test-world";

/*
 * Backlog J2: the owner-only history import for sessions (history-import.ts). Past sessions load
 * once per external id, dry run writes nothing, nothing is announced (no RSVPs, so no reminder),
 * only an owner may load, and the normal create endpoint still refuses the past.
 */

let w: OpsWorld;
const HEAD = "external_id,team,kind,title,start,duration_minutes,location,status";

const csv = (...rows: string[]) => [HEAD, ...rows].join("\n");
const row = (id: string, days: number, over = "") =>
  `${id},U10 Boys,training,Old training ${id},${dayFromNow(days)} 17:00,60,Old ground,${over}`;

const run = (c: string, dryRun: boolean, key = idem(), authData = w.owner) =>
  scheduling.importSessionHistory({ idempotencyKey: key, csv: c, dryRun }, { authData });

const loaded = async (externalId: string) =>
  withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
    em.find(EventRow, { externalId }, { filters: { scope: false } }),
  );

beforeAll(async () => {
  w = await opsWorld("hist");
});

describe("importSessionHistory", () => {
  it("dry run reports every row and writes nothing", async () => {
    const r = await run(
      csv(
        row("dry-1", -20),
        row("dry-2", 3),
        `dry-3,Nobody,training,T,${dayFromNow(-2)} 17:00,60,,`,
      ),
      true,
    );
    expect([r.valid, r.invalid, r.existing, r.created.length]).toEqual([1, 2, 0, 0]);
    expect(r.rows[1]!.errors[0]!.field).toBe("start");
    expect(r.rows[2]!.errors[0]!.field).toBe("team");
    expect(await loaded("dry-1")).toHaveLength(0);
  });

  it("commits past sessions once; a retry and a new key skip what is loaded", async () => {
    const key = idem();
    const file = csv(row("c-1", -21), row("c-2", -14, "cancelled"));
    const first = await run(file, false, key);
    expect(first.created).toHaveLength(2);
    expect(await run(file, false, key)).toEqual(first);
    const again = await run(file, false);
    expect([again.valid, again.existing, again.created.length]).toEqual([0, 2, 0]);
    const [e] = await loaded("c-1");
    expect(e).toMatchObject({ status: "scheduled", kind: "training", venue: "Old ground" });
    expect(e!.importedAt).toBeInstanceOf(Date);
    expect((await loaded("c-2"))[0]!.status).toBe("cancelled");
    // Seen by the console's session list like any other session.
    const { items } = await scheduling.events(
      { from: new Date(Date.now() - 30 * 86_400_000).toISOString(), to: new Date().toISOString() },
      { authData: w.owner },
    );
    expect(items.some((i) => i.event.id === e!.id)).toBe(true);
  });

  it("is silent: no RSVP is made, so nothing can chase a family", async () => {
    await run(csv(row("quiet-1", -10)), false);
    const [e] = await loaded("quiet-1");
    const rsvps = await withTenant(await getOrm(), { tenantID: w.tenantId }, (em) =>
      em.count(RsvpRow, { eventId: e!.id as never }, { filters: { scope: false } }),
    );
    expect(rsvps).toBe(0);
  });

  it("refuses a file with errors on commit, and anyone who isn't an owner", async () => {
    await expect(run(csv(row("bad-1", 2)), false)).rejects.toMatchObject({
      code: "failed_precondition",
    });
    expect(await loaded("bad-1")).toHaveLength(0);
    for (const who of [w.headCoach, w.frontDesk, w.guardian])
      await expect(run(csv(row("no-1", -5)), true, idem(), who)).rejects.toMatchObject({
        code: "permission_denied",
      });
  });

  it("an admin may load history too (owners and admins only)", async () => {
    const admin = authAs({
      tenantID: w.tenantId,
      grants: [grant("admin", w.owner.grants[0]!.scopePath)],
      name: "Ada Admin",
    });
    const r = await run(csv(row("adm-1", -4)), false, idem(), admin);
    expect(r.created).toHaveLength(1);
    expect(await loaded("adm-1")).toHaveLength(1);
  });

  it("takes JSON rows too, and the normal endpoint still refuses the past", async () => {
    const r = await scheduling.importSessionHistory(
      {
        idempotencyKey: idem(),
        dryRun: false,
        rows: [
          {
            external_id: "json-1",
            team: w.u10.id,
            title: "From JSON",
            start: `${dayFromNow(-9)}T17:00`,
            duration_minutes: 45,
          },
        ],
      },
      { authData: w.owner },
    );
    expect(r.created).toHaveLength(1);
    await expect(oneOff(w, -3)).rejects.toMatchObject({ code: "failed_precondition" });
  });
});
