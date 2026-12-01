import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { uuidv7 } from "@academorix/db";
import { describe, expect, it } from "vitest";

import { testSlug } from "../../../../../../platform/service-kit/testing";
import { db } from "../../../database/database";

/*
 * Migration 41 (ACA-2640): jsonb values stored as JSON strings become the objects and arrays they
 * spell: security_events.details, sso_connections.attribute_map / last_test_steps and
 * sso_group_roles.reach. Encore applied it before this file ran (on rows that did not exist yet),
 * so the test seeds rows the old way and runs the file again, as is: it converts what parses to
 * the column's shape, leaves anything else untouched, moves no other column, walks more than one
 * batch, and a second run changes nothing.
 */

const MIGRATION = readFileSync(
  join(__dirname, "../../../database/migrations/41_jsonb_strings_to_values.up.sql"),
  "utf8",
);

/** What the old writers stored: a jsonb string holding the value's JSON. */
const asString = (v: unknown) => JSON.stringify(v);

interface EventRow {
  id: string;
  kind: string;
  text: string;
  details: unknown;
}

async function eventsOf(actorId: string) {
  return db.queryAll<EventRow>`
    SELECT id::text AS id, jsonb_typeof(details) AS kind, details::text AS text, details
    FROM security_events WHERE actor_id = ${actorId} ORDER BY id`;
}

describe("migration 41: jsonb strings to values (ACA-2640)", () => {
  it("turns old security event details into objects, leaves anything else, and re-runs as a no-op", async () => {
    const actor = `usr_${testSlug("mig41")}`;
    const legacy = uuidv7();
    const junk = uuidv7();
    const arrayText = uuidv7();
    const current = uuidv7();
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, realm_kind, realm_id, details)
      VALUES (${legacy}, 'sign_in.refused', ${actor}, 'organization', 'acc_mig41',
        to_jsonb(${asString({ reason: "organization_sso_required", method: "other", tries: 2, ok: false })}::text))`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details)
      VALUES (${junk}, 'step_up.failed', ${actor}, to_jsonb(${"not json {"}::text))`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details)
      VALUES (${arrayText}, 'passkey.added', ${actor}, to_jsonb(${"[1,2]"}::text))`;
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details)
      VALUES (${current}, 'passkey.removed', ${actor}, ${asString({ reason: "kept" })}::text::jsonb)`;
    // More than one batch of 1000, each row's own value kept.
    await db.exec`
      INSERT INTO security_events (id, action, actor_id, details)
      SELECT gen_random_uuid(), 'step_up.failed', ${actor},
             to_jsonb(json_build_object('reason', 'wrong_code', 'n', g)::text)
      FROM generate_series(1, 1205) AS g`;
    const before = await db.queryRow<{ at: string; n: number }>`
      SELECT max(at)::text AS at, count(*)::int AS n FROM security_events WHERE actor_id = ${actor}`;

    await db.rawExec(MIGRATION);

    const rows = await eventsOf(actor);
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(legacy)).toMatchObject({
      kind: "object",
      details: { reason: "organization_sso_required", method: "other", tries: 2, ok: false },
    });
    // Not an object once parsed: left exactly as it was, never dropped.
    expect(byId.get(junk)).toMatchObject({ kind: "string", text: JSON.stringify("not json {") });
    expect(byId.get(arrayText)).toMatchObject({ kind: "string", text: JSON.stringify("[1,2]") });
    expect(byId.get(current)).toMatchObject({ kind: "object", details: { reason: "kept" } });

    const batch = await db.queryRow<{ objects: number; strings: number; distinct_n: number }>`
      SELECT count(*) FILTER (WHERE jsonb_typeof(details) = 'object')::int AS objects,
             count(*) FILTER (WHERE jsonb_typeof(details) = 'string')::int AS strings,
             count(DISTINCT (details->>'n')::int) FILTER (WHERE details->>'reason' = 'wrong_code')::int
               AS distinct_n
      FROM security_events WHERE actor_id = ${actor} AND action = 'step_up.failed' AND id <> ${junk}`;
    expect(batch).toEqual({ objects: 1205, strings: 0, distinct_n: 1205 });
    // No event lost or added, and no time moved.
    const after = await db.queryRow<{ at: string; n: number }>`
      SELECT max(at)::text AS at, count(*)::int AS n FROM security_events WHERE actor_id = ${actor}`;
    expect(after).toEqual(before);

    // A second run changes nothing.
    await db.rawExec(MIGRATION);
    expect(await eventsOf(actor)).toEqual(rows);
  });

  it("turns old single sign-on maps, reach and test steps into values, moving nothing else", async () => {
    const connection = randomUUID();
    const realmId = `acc_${testSlug("mig41sso")}`;
    const attributeMap = { email: "email", name: "name", groups: "groups" };
    const steps = [{ step: "reachable", passed: true }];
    await db.exec`
      INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, attribute_map,
        last_test_steps, revision, created_by, updated_by, updated_at)
      VALUES (${connection}, 'organization', ${realmId}, 'oidc', 'Microsoft Entra ID',
        to_jsonb(${asString(attributeMap)}::text), to_jsonb(${asString(steps)}::text), 3,
        'usr_mig41', 'usr_mig41', '2026-11-01T10:00:00Z')`;
    await db.exec`
      INSERT INTO sso_group_roles (connection_id, group_name, role, reach, position)
      VALUES (${connection}, 'Coaches', 'viewer', to_jsonb(${asString({ academyIds: null })}::text), 0),
             (${connection}, 'Odd', 'viewer', to_jsonb(${"not json {"}::text), 1)`;

    await db.rawExec(MIGRATION);

    const conn = await db.queryRow<{
      map_kind: string;
      steps_kind: string;
      email: string | null;
      first_step: string | null;
      revision: number;
      updated_at: string;
    }>`
      SELECT jsonb_typeof(attribute_map) AS map_kind, jsonb_typeof(last_test_steps) AS steps_kind,
             attribute_map->>'email' AS email, last_test_steps->0->>'step' AS first_step,
             revision, to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS') AS updated_at
      FROM sso_connections WHERE id = ${connection}`;
    expect(conn).toEqual({
      map_kind: "object",
      steps_kind: "array",
      email: "email",
      first_step: "reachable",
      revision: 3,
      updated_at: "2026-11-01T10:00:00",
    });
    // Every academy (`academyIds: null`) still reads as such; the unparsable one is left alone.
    const groups = await db.queryAll<{ group_name: string; kind: string; ids: string | null }>`
      SELECT group_name, jsonb_typeof(reach) AS kind, jsonb_typeof(reach->'academyIds') AS ids
      FROM sso_group_roles WHERE connection_id = ${connection} ORDER BY position`;
    expect(groups).toEqual([
      { group_name: "Coaches", kind: "object", ids: "null" },
      { group_name: "Odd", kind: "string", ids: null },
    ]);

    const snapshot = await db.queryAll<{ t: string }>`
      SELECT attribute_map::text || last_test_steps::text AS t FROM sso_connections WHERE id = ${connection}
      UNION ALL
      SELECT reach::text FROM sso_group_roles WHERE connection_id = ${connection}`;
    await db.rawExec(MIGRATION);
    expect(
      await db.queryAll<{ t: string }>`
        SELECT attribute_map::text || last_test_steps::text AS t FROM sso_connections WHERE id = ${connection}
        UNION ALL
        SELECT reach::text FROM sso_group_roles WHERE connection_id = ${connection}`,
    ).toEqual(snapshot);
    await db.exec`DELETE FROM sso_connections WHERE id = ${connection}`;
  });
});
