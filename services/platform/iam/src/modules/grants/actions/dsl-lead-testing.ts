/**
 * @file dsl-lead-testing.ts
 * @description Test support for ACA-3088 (one safeguarding lead rule): a `dsl` grant written straight
 * into iam's table on any node and with any conditions, with no event, so a suite can hold a person
 * who leads only a branch, holds a conditioned grant, or holds a grant with a window, next to the
 * academy root's lead (ACA-3088 rework: grants ∩ scope). `writeDslGrantRow`
 * (grant-changed-testing.ts) stays the root-only helper of the ACA-2929 suites.
 *
 * Purpose: let the safety and iam suites prove the rota and iam agree on who is a lead.
 * Boundary: test-only; used by Encore suites, never by a service. iam's own table only; ids only.
 * Runtime: `encore test`.
 * Governing contract: Linear ACA-3088.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";

import { GrantRow } from "../../../database/entities/entities";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/** Where the grant sits and how it is narrowed. */
export interface DslGrantAt {
  /**
   * The node's scope id (`scp_…`; a made-up one is enough: grants keep the path, not a foreign key).
   * Never a team id (`tea_…`): the column is a scope public id and the flush rejects any other prefix.
   */
  scopeId?: string;
  /** The node's ltree path: the academy root, or a branch under it (`<root>.<label>`). */
  scopePath: string;
  /** The grant's conditions (`own-records` …); empty for an unconditioned grant. */
  conditions?: string[];
  /** When the grant starts (its window); absent = already started. */
  startsAt?: Date | null;
  /** When the grant ends, exclusive (its window); absent = open-ended. */
  expiresAt?: Date | null;
}

/**
 * Test only: a `dsl` grant on `at.scopePath` with `at.conditions`, written straight into iam's
 * table with no event (nothing staged in the outbox). Returns the grant's public id.
 */
export async function writeDslGrantAt(
  tenantId: string,
  userId: string,
  at: DslGrantAt,
): Promise<string> {
  const id = newPublicId("grant");
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    em.create(GrantRow, {
      id: id as never,
      tenantId: tenantId as never,
      scopeId: (at.scopeId ?? newPublicId("scope")) as never,
      scopePath: at.scopePath,
      subjectUserId: userId as never,
      role: "dsl",
      permission: null,
      conditions: (at.conditions ?? []) as never,
      startsAt: at.startsAt ?? null,
      expiresAt: at.expiresAt ?? null,
      note: "test: written without an event (ACA-3088)",
      createdBy: null,
      createdAt: now,
      updatedAt: now,
      revokedAt: null,
      revokedBy: null,
    });
    await em.flush();
    await bumpVersion(em, fromPublicId("tenant", tenantId), fromPublicId("user", userId));
  });
  return id;
}
