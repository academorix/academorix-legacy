import { buildWorld, DSL_USER_IDS } from "@academorix/api/fixtures";
import { ACADEMORIX_ROLES, fromDomainRole, isTeamScopedConsoleRole } from "@academorix/iam";
import { newPublicId, withGlobal, withTenant } from "@academorix/db";
import { appMeta } from "encore.dev";
import { api, APIError } from "encore.dev/api";
import { iam, identity } from "~encore/clients";

import { authAs, grant } from "../lib/synthetic-auth";
import { ScopeRow, TenantRow } from "./entities";
import { provisionTenant } from "./internal";
import { getOrm } from "./orm";
import { seedDemoWorld, type DemoWorldResult } from "./dev-seed-world";
import { publishScope } from "./tree";

/*
 * `POST /dev/seed` — loads the fixture world (Elite Sports Academy + Ace Tennis Club, their
 * scope trees, the demo accounts, memberships and grants) into local Postgres through the
 * services' own code paths. Local only: any other environment answers not_found.
 *
 * Demo passwords are never stored in the repo: pass one in the request (the seed script reads
 * ACADEMORIX_DEMO_PASSWORD from your shell) or leave it out and sign in with a magic link.
 */

interface SeedRequest {
  demoPassword?: string;
}

interface SeedResult {
  tenants: { slug: string; tenantId: string; created: boolean; nodes: number }[];
  users: { email: string; userId: string }[];
  grants: number;
  /** The demo world loaded through the services (first run of Elite only). */
  world: DemoWorldResult | null;
}

export const seed = api(
  { expose: true, auth: false, method: "POST", path: "/dev/seed" },
  async (req: SeedRequest): Promise<SeedResult> => {
    if (appMeta().environment.cloud !== "local") throw APIError.notFound("not found");
    if (req.demoPassword !== undefined && req.demoPassword.length < 12)
      throw APIError.invalidArgument("demoPassword must be at least 12 characters");
    const world = buildWorld();
    const orm = await getOrm();
    const out: SeedResult = { tenants: [], users: [], grants: 0, world: null };
    const emails = new Map<string, string>();

    // 1. Users (one per fixture user; demo accounts carry the sign-in emails).
    const userIds = new Map<string, string>();
    for (const u of world.users) {
      const demo = world.demoAccounts.find((d) => d.name === `${u.firstName} ${u.lastName}`);
      const email = (demo?.email ?? u.email).toLowerCase();
      const r = await identity.createUser({
        email,
        name: `${u.firstName} ${u.lastName}`,
        password: req.demoPassword ?? null,
        givenName: u.firstName,
        familyName: u.lastName,
      });
      userIds.set(u.id, r.userId);
      emails.set(u.id, email);
      out.users.push({ email, userId: r.userId });
    }

    for (const fixtureTenant of world.tenancy.tenants) {
      const tree = world.tenancy.trees.get(fixtureTenant.id) ?? [];
      const root = tree.find((n) => n.parentId === null);
      if (!root) continue;
      const existing = await withGlobal(orm, (em) =>
        em.findOne(TenantRow, { slug: fixtureTenant.slug }),
      );
      let tenantId: string;
      let created = false;
      const scopeIds = new Map<string, string>();
      if (existing) {
        tenantId = existing.id;
        const nodes = await withTenant(orm, { tenantID: tenantId }, (em) => em.find(ScopeRow, {}));
        for (const n of nodes) {
          const f = tree.find((x) => x.path === n.path);
          if (f) scopeIds.set(f.id, n.id);
        }
      } else {
        created = true;
        const cfg = world.tenancy.scopeConfigs.get(fixtureTenant.id);
        const t = await provisionTenant({
          accountId: null,
          accountName:
            world.tenancy.accounts.find((a) => a.id === fixtureTenant.accountId)?.name ??
            "Demo account",
          slug: fixtureTenant.slug,
          name: fixtureTenant.name,
          businessType: fixtureTenant.businessType,
          brandColor: fixtureTenant.brandColor,
          reportingCurrency: fixtureTenant.reportingCurrency,
          sports: fixtureTenant.sports.map((s) => ({ sportKey: s.sportKey, enabled: s.enabled })),
          flags: { ...world.tenancy.flags.get(fixtureTenant.id) },
          scopeConfig: {
            enabled: [...(cfg?.enabled ?? [])],
            labels: cfg?.labels ? { ...cfg.labels } : undefined,
          },
          rootLabel: root.path,
        });
        tenantId = t.tenantId;
        scopeIds.set(root.id, t.rootScopeId);
        // The fixture's paths are kept as-is, so seeded grants and the apps' demo paths agree.
        const ordered = tree
          .filter((n) => n.parentId !== null)
          .sort((a, b) => a.path.split(".").length - b.path.split(".").length);
        const createdNodes = await withTenant(orm, { tenantID: tenantId }, async (em) => {
          const now = new Date();
          const rows = [];
          for (const n of ordered) {
            const row = em.create(ScopeRow, {
              id: newPublicId("scope"),
              tenantId: tenantId as never,
              type: n.type,
              name: n.name,
              path: n.path,
              parentId: scopeIds.get(n.parentId!) as never,
              status: n.status === "archived" ? "archived" : "active",
              createdAt: now,
              updatedAt: now,
            });
            scopeIds.set(n.id, row.id);
            rows.push(row);
            await em.flush();
          }
          return rows;
        });
        for (const n of createdNodes) await publishScope(tenantId, n, "created");
      }
      out.tenants.push({ slug: fixtureTenant.slug, tenantId, created, nodes: scopeIds.size });
      if (!created) continue;

      // 2. Memberships + grants, as the fixture derives them.
      // The seed is a local-only bootstrap actor: it holds every role at the root so iam's
      // delegation guard (you can only give a restricted permission you hold) lets it recreate
      // the fixture's grants, restricted roles included (medical, dsl). The production guard is
      // unchanged; no real caller is ever built this way.
      const seeder = authAs({
        tenantID: tenantId,
        grants: Object.keys(ACADEMORIX_ROLES).map((r) => grant(r, root.path)),
        name: "Dev seed",
      });
      const give = async (userId: string, role: string, path: string) => {
        const r = fromDomainRole(role);
        const scopeId = [...scopeIds.entries()].find(
          ([fid]) => tree.find((x) => x.id === fid)?.path === path,
        )?.[1];
        if (!r || !scopeId) return;
        await iam.createGrant(
          {
            idempotencyKey: `seed-${tenantId}-${userId}-${r}-${scopeId}`.slice(0, 128),
            subjectUserId: userId,
            role: r,
            scopeId,
          },
          { authData: seeder },
        );
        out.grants++;
      };
      if (fixtureTenant.id === world.tenant.id) {
        for (const u of world.users) {
          const userId = userIds.get(u.id)!;
          const personas = world.personas.get(u.id) ?? [];
          const consoleRole = world.consoleRoles.get(u.id) ?? null;
          const staff = world.staff.find((s) => s.userId === u.id);
          if (!personas.length && !consoleRole && !staff) continue;
          await identity.addMembership({ userId, tenantId, personas: [...personas] });
          // A coach's console access is their team grants (below) — never a tenant-wide grant,
          // which would put every team inside their `own-teams` reach.
          if (consoleRole && !isTeamScopedConsoleRole(consoleRole))
            await give(userId, consoleRole, root.path);
          if (personas.includes("family")) await give(userId, "parent_guardian", root.path);
          // The fixture's DSL rota: a separate, restricted `dsl` grant (owner never implies it).
          if (DSL_USER_IDS.includes(u.id)) await give(userId, "dsl", root.path);
          if (staff)
            for (const a of world.assignments.filter(
              (x) => x.staffId === staff.id && x.endedOn === null,
            )) {
              const team = world.teams.find((t) => t.id === a.teamId);
              if (team)
                await give(
                  userId,
                  a.role === "head_coach" ? "head_coach" : "coach",
                  team.scopePath,
                );
            }
        }
        // 3. The demo world (teams, staff, athletes + guardians, invoices, sessions, safety data)
        //    through the owners' endpoints, so every read model is built by the real events.
        out.world = await seedDemoWorld({ world, tenantId, seeder, scopeIds, userIds, emails });
      } else {
        for (const m of world.tenancy.memberships.filter((x) => x.tenantId === fixtureTenant.id)) {
          const userId = userIds.get(m.userId);
          if (!userId) continue;
          await identity.addMembership({ userId, tenantId, personas: [...m.personas] });
          for (const g of m.grants) await give(userId, g.role, g.scopePath);
        }
      }
    }
    return out;
  },
);
