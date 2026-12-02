import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  PEOPLE_GLOBAL_MOVES,
  PEOPLE_MERGE_MOVES,
} from "../../../academorix/people/src/modules/athletes/actions/account-merge-moves";
import { WORKFORCE_MERGE_MOVES } from "../../../workforce/workforce/src/modules/workforce/functions/account-merge-moves";
import { SAFETY_MERGE_MOVES } from "../../../care/safety/src/modules/safety/functions/account-merge-moves";
import { COMMUNITY_MERGE_MOVES } from "../../../community/community/src/modules/feed/services/account-merge-moves";
import { MARKETING_MERGE_MOVES } from "../../../academorix/marketing/src/modules/site/actions/account-merge-moves";
import { MESSAGING_MERGE_MOVES } from "../../../academorix/messaging/src/modules/messaging/functions/account-merge-moves";
import { ASSISTANT_MERGE_MOVES } from "../../../academorix/assistant/src/modules/ai_consent/functions/account-merge-moves";
import { REPORTS_MERGE_MOVES } from "../../../academorix/reports/src/modules/digests/actions/account-merge-moves";
import { COMMERCE_MERGE_MOVES } from "../../../pay/commerce/src/modules/commerce/actions/account-merge-moves";
import { AI_MERGE_MOVES } from "../../ai/src/modules/ai/functions/account-merge-moves";
import { VIDEO_ALLOWANCE_MERGE_MOVES } from "../../../vision/video-allowance/src/modules/video_allowance/functions/account-merge-moves";
import {
  SUPPORT_GLOBAL_MOVES,
  SUPPORT_MERGE_MOVES,
} from "../../support/src/modules/support/functions/account-merge-moves";
import { VERIFICATION_MERGE_MOVES } from "../../verification/src/modules/verification/functions/account-merge-moves";
import { IAM_MERGE_MOVES } from "../../iam/src/modules/grants/actions/account-merge-moves";
import { NOTIFICATIONS_MERGE_MOVES } from "../../notifications/src/modules/notifications/actions/account-merge-moves";
import {
  TENANCY_GLOBAL_MOVES,
  TENANCY_MERGE_MOVES,
} from "../../tenancy/src/modules/tenancy/actions/account-merge-moves";
import type { MoveSpec } from "../account-merge";
import { moveProblems, tablesOf } from "../account-merge-schema";

/*
 * ACA-2777: every `account-merged` subscriber, checked without a database.
 *
 *   1. Each service's move list against that service's own migrations: the table and column exist,
 *      a tenant table has `tenant_id`, a declared unique key is real, and no plain move touches a
 *      column a unique key holds (it could collide with A's row).
 *   2. The fan-out is complete: every service that subscribes to `account-erased` also subscribes
 *      to `account-merged`, unless it is listed below with why nothing of the person's own is keyed
 *      on their user id there.
 */

const SERVICES = join(dirname(fileURLToPath(import.meta.url)), "../../..");

const MOVES: Record<string, readonly MoveSpec[]> = {
  "academorix/people": [...PEOPLE_MERGE_MOVES, ...PEOPLE_GLOBAL_MOVES],
  "workforce/workforce": WORKFORCE_MERGE_MOVES,
  "pay/commerce": COMMERCE_MERGE_MOVES,
  "platform/notifications": NOTIFICATIONS_MERGE_MOVES,
  "academorix/messaging": MESSAGING_MERGE_MOVES,
  "academorix/marketing": MARKETING_MERGE_MOVES,
  "community/community": COMMUNITY_MERGE_MOVES,
  "platform/tenancy": [...TENANCY_MERGE_MOVES, ...TENANCY_GLOBAL_MOVES],
  "platform/ai": AI_MERGE_MOVES,
  "vision/video-allowance": VIDEO_ALLOWANCE_MERGE_MOVES,
  "academorix/assistant": ASSISTANT_MERGE_MOVES,
  "academorix/reports": REPORTS_MERGE_MOVES,
  "care/safety": SAFETY_MERGE_MOVES,
  "platform/iam": IAM_MERGE_MOVES,
  "platform/support": [...SUPPORT_MERGE_MOVES, ...SUPPORT_GLOBAL_MOVES],
  "platform/verification": VERIFICATION_MERGE_MOVES,
};

/** Services that erase but have nothing of the person's own keyed on their user id. */
const NOTHING_TO_MOVE: Record<string, string> = {
  "care/medical":
    "medical stores no user links: a card, profile and clinical record are the athlete's, and the only user ids are who wrote them (authorship, kept); the athlete-login mirror it reads is safety's, which moves",
  "showcase/mediaday":
    "portrait jobs name only the staff member who asked for or cancelled one (authorship, kept); the portraits are the athlete's",
  "comms/showcase":
    "pieces, sources, renders and outputs name only the staff member who made, changed, confirmed, added, queued or published them (authorship, kept); the pieces and outputs are the academy's",
  "id/identity": "identity itself runs the merge and publishes `account-merged`",
};

function migrationsSql(service: string): string {
  const dir = join(SERVICES, service, "src", "database", "migrations");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".up.sql"))
    .sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10))
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .join("\n");
}

function tsFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "encore.gen" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) tsFiles(p, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"))
      out.push(p);
  }
  return out;
}

/** The service a file belongs to: the nearest folder up with an `encore.service.ts`. */
function serviceOf(file: string): string | null {
  for (let d = dirname(file); d.startsWith(SERVICES) && d !== SERVICES; d = dirname(d)) {
    try {
      if (statSync(join(d, "encore.service.ts")).isFile()) return relative(SERVICES, d);
    } catch {
      // no service file at this level
    }
  }
  return null;
}

function subscribersOf(topic: string): Set<string> {
  const found = new Set<string>();
  const pattern = new RegExp(`new\\s+Subscription\\(\\s*${topic}\\b`);
  for (const f of tsFiles(SERVICES)) {
    if (!pattern.test(readFileSync(f, "utf8"))) continue;
    const s = serviceOf(f);
    if (s) found.add(s);
  }
  return found;
}

describe("each service's moves match its migrations", () => {
  for (const [service, specs] of Object.entries(MOVES)) {
    it(`${service}: every move names a real table, column and key`, () => {
      const tables = tablesOf(migrationsSql(service));
      expect(specs.length).toBeGreaterThan(0);
      expect(specs.flatMap((s) => moveProblems(s, tables))).toEqual([]);
    });
  }
});

describe("the fan-out reaches every service that erases", () => {
  const erased = subscribersOf("accountErased");
  const merged = subscribersOf("accountMerged");

  it("finds the erasure subscribers", () => {
    expect(erased.size).toBeGreaterThan(10);
  });

  it("every erasure subscriber subscribes to the merge, or says why nothing moves", () => {
    const missing = [...erased].filter((s) => !merged.has(s) && !(s in NOTHING_TO_MOVE));
    expect(missing).toEqual([]);
  });

  it("every merge subscriber has its move list checked here", () => {
    expect([...merged].filter((s) => !(s in MOVES)).sort()).toEqual([]);
  });

  it("a service listed as having nothing to move does not subscribe", () => {
    expect(Object.keys(NOTHING_TO_MOVE).filter((s) => merged.has(s))).toEqual([]);
  });
});

describe("tablesOf / moveProblems", () => {
  const sql = `
    CREATE TABLE t (
      tenant_id uuid NOT NULL,
      user_id   uuid NOT NULL, -- a comment, with a comma
      kind      text NOT NULL,
      note      text NULL,
      PRIMARY KEY (tenant_id, user_id, kind)
    );
    ALTER TABLE t ADD COLUMN IF NOT EXISTS payer_user_id uuid NULL;
    CREATE TABLE g (user_id text NOT NULL UNIQUE, n int);
    CREATE UNIQUE INDEX t_note ON t (tenant_id, note) WHERE note IS NOT NULL;
    CREATE UNIQUE INDEX t_lower ON t (lower(note));`;
  const tables = tablesOf(sql);

  it("reads columns, added columns and unique keys", () => {
    expect([...(tables.get("t")?.columns ?? [])].sort()).toEqual(
      ["kind", "note", "payer_user_id", "tenant_id", "user_id"].sort(),
    );
    expect(tables.get("t")?.uniques).toEqual([
      ["tenant_id", "user_id", "kind"],
      ["tenant_id", "note"],
    ]);
    expect(tables.get("g")?.uniques).toEqual([["user_id"]]);
  });

  it("accepts a correct move and a declared key", () => {
    expect(moveProblems({ table: "t", column: "payer_user_id" }, tables)).toEqual([]);
    expect(moveProblems({ table: "t", column: "user_id", unique: ["kind"] }, tables)).toEqual([]);
    expect(
      moveProblems({ table: "g", column: "user_id", unique: [], global: true }, tables),
    ).toEqual([]);
  });

  it("names a missing table, column, tenant column or key", () => {
    expect(moveProblems({ table: "x", column: "user_id" }, tables)).toEqual([
      "x.user_id: no table x",
    ]);
    expect(moveProblems({ table: "t", column: "nope" }, tables)[0]).toContain("no column");
    expect(moveProblems({ table: "g", column: "user_id", unique: [] }, tables)[0]).toContain(
      "no tenant_id",
    );
    expect(moveProblems({ table: "t", column: "user_id", unique: ["note"] }, tables)[0]).toContain(
      "no unique key",
    );
  });

  it("refuses a plain move of a column a unique key holds", () => {
    expect(moveProblems({ table: "t", column: "user_id" }, tables)[0]).toContain("declare it");
  });
});
