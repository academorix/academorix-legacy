/**
 * @file grant-changed-testing.ts
 * @description Test support for the suites that wait on `iam.grant-changed` (ACA-2929).
 *
 * Why it exists: `encore test` registers a Pub/Sub subscription only once its module is imported
 * in the test process (dev-seed.test.ts, demo-topup.test.ts). An iam suite calls safety through
 * `~encore/clients`, which loads only the endpoint's own module (care/safety/internal.ts), never
 * care/safety/wiring.ts, so `grant-changed` had NO subscriber in dsl-drawer.test.ts and the rota
 * wait timed out (Lukas's 48001a5ef1 run: zero grant-changed deliveries, 9 other subscriptions
 * delivering). `loadGrantChangedSubscribers` imports every declaring module and fails loudly,
 * naming the subscription, when one is missing.
 *
 * Also: `writeDslGrantRow` / `revokeGrantRow` write a `dsl` grant straight into iam's own table,
 * with no event (the accept path's row, without the request flow): a handler or the rota check
 * must then find the truth in iam, not in a message.
 *
 * Purpose: make every grant-changed suite deliver as production does, and say so when it can't.
 * Boundary: test-only; used by Encore suites, never by a service. iam's own table only.
 * Runtime: `encore test`.
 * Governing contract: Linear ACA-2929.
 */
import { fromPublicId, newPublicId, withTenant } from "@academorix/db";
import { Subscription } from "encore.dev/pubsub";

import { GrantRow } from "../../../database/entities/entities";
import { GRANT_CHANGED_SUBSCRIBERS } from "./grant-changed-subscribers";
import { bumpVersion } from "../services/grants.service";
import { getOrm } from "../../../database/orm";

/** The module of each subscription, imported for its side effect (registering it). */
const MODULES: Record<string, () => Promise<unknown>> = {
  "safety-dsl-rota": () =>
    import("../../../../../../care/safety/src/modules/read_model/listeners/wiring.listener"),
  "community-leavers": () =>
    import("../../../../../../community/community/src/modules/data_lifecycle/actions/lifecycle.action"),
  "marketing-site-coach-role": () =>
    import("../../../../../../academorix/marketing/src/modules/site/listeners/site-coach-cache.listener"),
  "tenancy-staff-photo-leavers": () =>
    import("../../../../../tenancy/src/modules/staff/actions/staff-photos.action"),
  "assistant-channel-leavers": () =>
    import("../../../../../../academorix/assistant/src/modules/ai_consent/functions/consent-channels"),
  "identity-oauth-leavers": () =>
    import("../../../../../../id/identity/src/modules/identity/actions/oauth/lifecycle"),
  "identity-session-rotate-on-grant": () =>
    import("../../../../../../id/identity/src/modules/identity/actions/session-rotation"),
};

/**
 * Import every `grant-changed` subscriber's module so `encore test` delivers to it, and throw a
 * loud error naming any subscription that is not there (a missing module, a renamed export, or an
 * export that is not a Subscription). Call it in `beforeAll` of every suite that waits on one.
 *
 * @returns the subscription names now registered, in list order.
 */
export async function loadGrantChangedSubscribers(): Promise<string[]> {
  const missing: string[] = [];
  for (const s of GRANT_CHANGED_SUBSCRIBERS) {
    const load = MODULES[s.name];
    const mod = (load ? await load() : null) as Record<string, unknown> | null;
    if (!mod || !(mod[s.exportName] instanceof Subscription))
      missing.push(`${s.name} (${s.file} export ${s.exportName})`);
  }
  if (missing.length)
    throw new Error(
      `grant-changed subscription(s) NOT registered in this test process: ${missing.join(", ")}. ` +
        "Without them encore test delivers grant-changed to nobody and every wait on the rota, " +
        "the leavers or the staff photos times out (ACA-2929).",
    );
  return GRANT_CHANGED_SUBSCRIBERS.map((s) => s.name);
}

/**
 * Test only: a `dsl` grant on the academy root written straight into iam's table, with no event
 * (nothing staged in the outbox). Returns the grant's public id. `opts.root` is a provisioned
 * academy's root node (`rootScopeId`, `rootPath`): only a grant on that path is a holder for
 * `safeguardingLeadHolders` (ACA-2910), which reads the root from tenancy. Without it the grant
 * sits on a stand-in node `root`, enough for the event path (iam's resolve).
 */
export async function writeDslGrantRow(
  tenantId: string,
  userId: string,
  opts: { expiresAt?: Date | null; root?: { id: string; path: string } } = {},
): Promise<string> {
  const id = newPublicId("grant");
  const now = new Date();
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    em.create(GrantRow, {
      id: id as never,
      tenantId: tenantId as never,
      scopeId: (opts.root?.id ?? newPublicId("scope")) as never,
      scopePath: opts.root?.path ?? "root",
      subjectUserId: userId as never,
      role: "dsl",
      permission: null,
      conditions: [],
      startsAt: null,
      expiresAt: opts.expiresAt ?? null,
      note: "test: written without an event (ACA-2929)",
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

/** Test only: revoke a grant in iam's table, with no event. */
export async function revokeGrantRow(tenantId: string, grantId: string): Promise<void> {
  await withTenant(await getOrm(), { tenantID: tenantId }, async (em) => {
    const g = await em.findOneOrFail(
      GrantRow,
      { id: grantId as never },
      { filters: { scope: false } },
    );
    g.revokedAt = new Date();
    g.updatedAt = g.revokedAt;
    await em.flush();
    await bumpVersion(em, fromPublicId("tenant", tenantId), fromPublicId("user", g.subjectUserId));
  });
}
