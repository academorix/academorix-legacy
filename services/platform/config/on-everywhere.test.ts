import { FLAG_CATALOGUE, MODULE_SERVER_GATES } from "@academorix/api";
import { fromPublicId, withGlobal, withTenant } from "@academorix/db";
import { beforeAll, describe, expect, it } from "vitest";
import { config } from "~encore/clients";

import { outcomeOf } from "../../lib/testing";
import { getOrm } from "./orm";
import { effectiveFlags } from "./store";
import { configAcademy, idem, operatorAuth, type ConfigAcademy } from "./test-world";

/*
 * CTO ruling D2 (b), ACA-2583 (28 Nov 2026): a module may stay without a server gate (an
 * `on-everywhere` row in packages/academorix/api/src/flags.gates.ts) ONLY if config refuses a
 * tenant override AND a user override for its flag. Each such module is named below with the one
 * line that says why it is on for every academy; config refuses both overrides for each, writes no
 * history for the attempt, and a stored row from before the ruling changes nothing. A module whose
 * override config takes is server-gated instead (tools/scripts/module-gates.mjs refuses a module
 * that is neither).
 */

const ON_EVERYWHERE: Readonly<Record<string, string>> = {
  structure: "The academy tree: every grant, scope and screen hangs on it.",
  regions: "Regions group branches in the academy tree: structure, not a feature.",
  seasons: "Seasons frame every team, roster and fee: core data.",
  sports: "Sports and their terminology word every screen: core.",
  facilities:
    "Spaces and opening hours the schedule reads; staff bookings are the gated `bookings`.",
  athletes: "The athlete record every module reads.",
  families: "Guardians: consent, pickup and billing read them.",
  staff: "The staff file: grants, duty and pay hang on it.",
  coaches: "The coaching view of the staff file (same source as staff).",
  documents:
    "Registration and consent paperwork; identity documents are the gated `identityDocuments`.",
  teams: "Teams: every roster, session and grant uses them.",
  rosters: "Who is on which team: attendance, schedule and billing read it.",
  schedule: "The calendar every role works from.",
  attendance: "Registers: emergency roll calls and safeguarding read them.",
  attendanceAnalytics: "Read-only figures over the registers.",
  medical: "The on-duty coach's medical status read: a safety read that must always answer.",
  medicalRecords: "Medical profiles and clearances: restricted medical.profile.read decides who.",
  incidents: "Incidents and injuries: a duty-of-care record staff must always be able to file.",
  pickup: "Safe pickup: the release check at the gate must always answer.",
  safeguarding: "Safeguarding cases (DSL rota only): a concern must always land in a queue.",
  raiseConcern: "Raising a concern must always work (kept on with `safeguarding`).",
  credentials: "Staff credentials: the credential board and check-in read them.",
  consents: "A guardian's yes or no must always be recordable and readable.",
  accessLog: "A family's right to see who viewed their child's data.",
  emergency: "Emergency alerts and roll call must always answer.",
  invoices: "Issue, record a payment, void and remind: the pilot bills from day one.",
  memberships: "The pilot sells and renews memberships from day one.",
  announcements: "The academy's own notices and their delivery log.",
  reports: "Read-only reports over modules that gate themselves.",
  frontDesk: "Check-in and the till; the day pass calls commerce's internal desk endpoints.",
};

/** The modules flags.gates.ts lists without a server gate, sorted. */
const ungated = () =>
  Object.entries(MODULE_SERVER_GATES)
    .filter(([, row]) => row.gate === "on-everywhere")
    .map(([key]) => key)
    .sort();

const historyCount = async (key: string) => {
  const rows = await withGlobal(await getOrm(), (em) =>
    em.execute<{ n: string }[]>(`SELECT count(*)::text AS n FROM override_history WHERE key = ?`, [
      key,
    ]),
  );
  return Number(rows[0]?.n ?? "0");
};

describe("on-everywhere modules (no server gate): config refuses both overrides", () => {
  let A: ConfigAcademy;
  const op = operatorAuth();
  const set = (
    layer: "tenant" | "user",
    key: string,
    value: boolean | null,
    who: { tenantId?: string; userId?: string },
  ) =>
    config.setFlagOverride(
      { idempotencyKey: idem(), layer, key, value, reason: "on-everywhere test", ...who },
      { authData: op },
    );

  beforeAll(async () => {
    A = await configAcademy("onevr");
  });

  it("names every module the map leaves ungated, each with a one-line reason", () => {
    expect(Object.keys(ON_EVERYWHERE).sort()).toEqual(ungated());
    for (const [key, reason] of Object.entries(ON_EVERYWHERE)) {
      expect({ key, ok: reason.trim().length > 0 && !reason.includes("\n") }).toEqual({
        key,
        ok: true,
      });
    }
  });

  it("the catalogue takes neither override for any of them", () => {
    for (const key of Object.keys(ON_EVERYWHERE)) {
      const def = Object.entries(FLAG_CATALOGUE).find(([k]) => k === key)?.[1];
      expect({ key, tenant: def?.tenantOverridable, user: def?.userOverridable }).toEqual({
        key,
        tenant: false,
        user: false,
      });
    }
  });

  it.each(Object.keys(ON_EVERYWHERE))(
    "%s: a tenant and a user override are refused, on, off or removed, and leave no history",
    async (key) => {
      const before = await historyCount(key);
      for (const value of [false, true, null]) {
        expect({
          key,
          value,
          tenant: await outcomeOf(set("tenant", key, value, { tenantId: A.tenantId })),
          user: await outcomeOf(set("user", key, value, { userId: A.owner.userID })),
        }).toEqual({
          key,
          value,
          tenant: "config_flag_cannot_be_overridden_at_layer",
          user: "config_flag_cannot_be_overridden_at_layer",
        });
      }
      expect(await historyCount(key)).toBe(before);
    },
  );

  it("a stored override from before the ruling is ignored: every one stays on for the academy", async () => {
    const keys = Object.keys(ON_EVERYWHERE);
    const actor = fromPublicId("user", op.userID);
    await withTenant(await getOrm(), { tenantID: A.tenantId }, async (em) => {
      for (const key of keys)
        await em.execute(
          `INSERT INTO flag_overrides_tenant (tenant_id, key, value, updated_by, updated_at)
           VALUES (?::uuid, ?, 'false'::jsonb, ?, now())
           ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [fromPublicId("tenant", A.tenantId), key, actor],
        );
    });
    await withGlobal(await getOrm(), async (em) => {
      for (const key of keys)
        await em.execute(
          `INSERT INTO flag_overrides_user (user_id, key, value, updated_by, updated_at)
           VALUES (?, ?, 'false'::jsonb, ?, now())
           ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value`,
          [fromPublicId("user", A.owner.userID), key, actor],
        );
    });
    const f = await effectiveFlags({ tenantID: A.tenantId, userID: A.owner.userID });
    expect(f.source).toBe("store");
    for (const key of keys) {
      expect({ key, on: Object.entries(f.values).find(([k]) => k === key)?.[1] }).toEqual({
        key,
        on: true,
      });
      expect({ key, on: (await config.moduleFlag({ key }, { authData: A.owner })).on }).toEqual({
        key,
        on: true,
      });
    }
  });
});
