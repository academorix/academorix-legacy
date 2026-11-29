import { fromPublicId, withGlobal } from "@academorix/db";
import { info, warn } from "encore.dev/log";
import { marketing, tenancy } from "~encore/clients";

import { DEMO_ORGANIZATION } from "../../../../../lib/seed/demo-accounts";
import type { DemoWorld } from "../../../../../lib/seed/demo-world";
import { authAs, grant } from "../../../../../lib/synthetic-auth";
import { AccountRow, TenantRow } from "../entities/entities";
import { getOrm } from "../orm";

/*
 * The demo organisation (owner, 16 Nov 2026: "/website/hub must not answer Not found for a demo
 * owner who is an organisation admin"). The demo world says Elite Sports Academy and Ace Tennis Club
 * belong to one account (`acc_elite_group`), but the seed provisioned each academy with an account
 * of its own, so no organisation held both and nobody was a member of one. This step, run after the
 * academies' websites are published:
 *
 *   1. puts the academies of that demo account under ONE account (the first academy's) and names it
 *      for the board's hub ("Horizon Sports Group", `DEMO_ORGANIZATION`);
 *   2. makes Reem Aziz its owner and Farah Al Nuaimi an admin, both reaching every academy
 *      (`account_members`): sign in as reem@elite.academy to open Organization and Website hub;
 *   3. saves and publishes the hub through the product's own endpoint as that owner
 *      (`saveOrgSiteHub`: validated, audited), with a free address (`horizon`) and both academies
 *      listed.
 *
 * Idempotent: a second run moves nothing, finds the members and the hub as they are and saves the
 * same hub. A hub waits (no failure) until every academy of the group has a published website.
 * Seed data only: the dev seed's policy gates the caller; only academies the seed created are moved.
 */

export interface OrganizationSeedResult {
  /** The organisation's name, or null when the demo world has no account of several academies. */
  organization: string | null;
  accountId: string | null;
  /** Academies that were under another account and now sit under this one. */
  moved: string[];
  members: string[];
  hub: "saved" | "waiting" | "skipped" | "failed";
  /** The hub's address label when saved. */
  slug: string | null;
  failures: string[];
}

export interface OrganizationSeedInput {
  world: DemoWorld;
  /** Seed user id (`usr_reem`) → the id the identity service made. */
  userIds: ReadonlyMap<string, string>;
  /** Whether a tenant row is the seed's own (never move an academy that is not). */
  isDemo: (row: { flags: Record<string, boolean> | null }) => boolean;
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function seedDemoOrganization(
  input: OrganizationSeedInput,
): Promise<OrganizationSeedResult> {
  const out: OrganizationSeedResult = {
    organization: null,
    accountId: null,
    moved: [],
    members: [],
    hub: "skipped",
    slug: null,
    failures: [],
  };
  const group = input.world.tenancy.accounts.find((a) => a.tenantIds.length >= 2);
  if (!group) return out;
  try {
    const orm = await getOrm();
    const slugs = group.tenantIds.flatMap((id) => {
      const t = input.world.tenancy.tenants.find((x) => x.id === id);
      return t ? [t.slug] : [];
    });
    const rows = await withGlobal(orm, async (em) => {
      const found = await Promise.all(slugs.map((slug) => em.findOne(TenantRow, { slug })));
      return found.flatMap((r) => (r ? [r] : []));
    });
    // Every academy of the group must exist and be the seed's own: otherwise there is no group yet.
    if (rows.length !== slugs.length || rows.some((r) => !input.isDemo(r))) return out;
    const accountId = rows[0]!.accountId as string;
    out.accountId = accountId;
    out.organization = DEMO_ORGANIZATION.name;

    // 1. One account for the group, named for the hub.
    await withGlobal(orm, async (em) => {
      for (const r of rows.slice(1))
        if ((r.accountId as string) !== accountId) {
          await em.execute(`UPDATE tenants SET account_id = ?::uuid WHERE id = ?::uuid`, [
            fromPublicId("account", accountId),
            fromPublicId("tenant", r.id as string),
          ]);
          out.moved.push(r.slug);
        }
      const acc = await em.findOne(AccountRow, { id: accountId as never });
      if (acc && acc.name !== DEMO_ORGANIZATION.name) {
        acc.name = DEMO_ORGANIZATION.name;
        await em.flush();
      }
    });

    // 2. Its members: an owner and an admin, each reaching every academy.
    const ownerId = input.userIds.get(DEMO_ORGANIZATION.owner);
    const adminId = input.userIds.get(DEMO_ORGANIZATION.admin);
    await withGlobal(orm, async (em) => {
      for (const [role, userId] of [
        ["owner", ownerId],
        ["admin", adminId],
      ] as const) {
        if (!userId) continue;
        await em.execute(
          `INSERT INTO account_members (account_id, user_id, role, academy_ids, added_by, created_at, updated_at)
           VALUES (?::uuid, ?, ?, NULL, ?, now(), now())
           ON CONFLICT (account_id, user_id) DO UPDATE
             SET role = EXCLUDED.role, academy_ids = NULL, updated_at = now()`,
          [fromPublicId("account", accountId), userId, role, ownerId ?? null],
        );
        out.members.push(`${role}:${userId}`);
      }
    });
    if (!ownerId) {
      out.failures.push("organization: the owner is not seeded yet");
      out.hub = "failed";
      return out;
    }

    // 3. The hub, once every academy of the group has a published website.
    const { states } = await marketing.siteHubStates({
      tenantIds: rows.map((r) => r.id as string),
    });
    if (states.length < rows.length || states.some((s) => !s.published)) {
      out.hub = "waiting";
      return out;
    }
    const acting = authAs({
      tenantID: rows[0]!.id as string,
      userID: ownerId,
      name: "Organization seed",
      grants: [grant("owner", "root")],
    });
    const saved = await tenancy.saveOrgSiteHub(
      {
        id: accountId,
        idempotencyKey: `org-hub-seed-${accountId}`.slice(0, 128),
        enabled: true,
        slug: DEMO_ORGANIZATION.hubSlug,
        academyIds: rows.map((r) => r.id as string),
      },
      { authData: acting },
    );
    out.hub = "saved";
    out.slug = saved.slug;
    info("demo organization seeded", { moved: out.moved.length, hub: out.hub });
  } catch (e) {
    out.hub = "failed";
    out.failures.push(`organization: ${message(e)}`);
    warn("demo organization not seeded", { error: message(e) });
  }
  return out;
}
