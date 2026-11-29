import { createHash } from "node:crypto";
import { withGlobal } from "@academorix/db";
import { info } from "encore.dev/log";
import { iam, identity } from "~encore/clients";

import { coded } from "../../../../../lib/errors";
import { DEMO_ACCOUNTS } from "../../../../../lib/seed/demo-accounts";
import { buildDemoWorld } from "../../../../../lib/seed/demo-world";
import { authAs, grant } from "../../../../../lib/synthetic-auth";
import { isDemoTenantRow } from "./dev-seed";
import { TenantRow } from "../entities/entities";
import { getOrm } from "../orm";

/*
 * Acceptance testers (ACA-2016, part 3): real people the owner names (role -> email) become
 * members of the demo academy on a staging environment, so they can try the product with their
 * own sign-in. It is a mode of the existing key-protected `POST /ops/seed-demo` (demo-ops.ts), not
 * an endpoint of its own, and it is refused wherever the demo world may not be seeded (the seed
 * policy: staging-gcp, staging-aws, dev, previews, local; never production, never plain staging).
 *
 * No account is made here and no password is handled: the demo academy's own admin (Farah) invites
 * each person through the ordinary staff-invite call (`iam.createStaffInvite`), so the person gets
 * the normal invite email and sets their own password when they accept. The roles are the ones that
 * flow can give: admin, front desk and coach (academy-wide). `owner` and `guardian` are not
 * invitable by it and are refused with a clear message: the seeded demo personas (Reem, Sara)
 * stand in for them until the owner decides how those two are given to a real person.
 *
 * Addresses: they arrive in the request body of a `sensitive` endpoint (no payload in traces), are
 * never logged, never returned (the answer holds counts only), never written to the run store, and
 * the idempotency keys are derived from a hash. The invite itself records the address the way every
 * staff invite does (an audit field of class `pii`, masked unless `audit.reveal_pii`).
 * `remove` revokes the pending invites for the listed addresses; a person who already accepted is
 * a member like any other and is removed by the academy's admin in the console.
 */

/** The roles the staff-invite flow can give an academy-wide member. */
export const TESTER_ROLES = ["admin", "front_desk", "coach"] as const;
export type TesterRole = (typeof TESTER_ROLES)[number];

/** Roles that exist but that this path cannot give (named so the refusal says why). */
const NOT_INVITABLE = new Set(["owner", "guardian"]);

const MAX_TESTERS = 10;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** The demo academy's admin, who sends the invites. */
const ADMIN_EMAIL = "farah@elite.academy";

export interface Tester {
  role: TesterRole;
  email: string;
}

export interface TestersResult {
  /** Invites sent. */
  invited: number;
  /** Listed people who already hold an open invite or a seat (nothing sent). */
  skipped: number;
  /** Pending invites revoked (`remove`). */
  removed: number;
}

/**
 * The request's `testers` map (role -> email) as a checked list. Messages name a role, never an
 * address. Exported for tests.
 */
export function parseTesters(raw: unknown): Tester[] {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw))
    throw coded.invalidArgument(
      "tenancy_testers_is_role_to_email",
      "testers is an object of role to email",
    );
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length === 0)
    throw coded.invalidArgument("tenancy_testers_is_empty", "name at least one tester");
  if (entries.length > MAX_TESTERS)
    throw coded.invalidArgument(
      "tenancy_testers_too_many",
      `at most ${MAX_TESTERS} testers at a time`,
    );
  const seen = new Set<string>();
  return entries.map(([role, value]) => {
    if (NOT_INVITABLE.has(role))
      throw coded.invalidArgument(
        "tenancy_tester_role_not_supported",
        `the role "${role}" cannot be given to a tester (use the demo personas); supported: ${TESTER_ROLES.join(", ")}`,
      );
    if (!(TESTER_ROLES as readonly string[]).includes(role))
      throw coded.invalidArgument(
        "tenancy_tester_role_unknown",
        `unknown role; supported: ${TESTER_ROLES.join(", ")}`,
      );
    const email = typeof value === "string" ? value.trim().toLowerCase() : "";
    if (!EMAIL.test(email) || email.length > 254)
      throw coded.invalidArgument(
        "tenancy_tester_email_invalid",
        `the address for "${role}" is not an email address`,
      );
    if (seen.has(email))
      throw coded.invalidArgument(
        "tenancy_tester_email_twice",
        `the same address is listed for more than one role ("${role}")`,
      );
    seen.add(email);
    return { role: role as TesterRole, email };
  });
}

/** A stable, address-free idempotency key part for one tester. */
export const testerKeyPart = (t: Tester): string =>
  `${t.role}-${createHash("sha256").update(t.email).digest("hex").slice(0, 24)}`;

/** What the path needs from the services: swapped for fakes in tests. */
export interface TesterPorts {
  invite(t: Tester, key: string): Promise<"invited" | "skipped">;
  pendingInviteIds(emails: ReadonlySet<string>): Promise<string[]>;
  revoke(inviteId: string, key: string): Promise<void>;
}

/** Add or remove the listed testers through `ports`. Pure of any address output. */
export async function applyTesters(
  testers: readonly Tester[],
  remove: boolean,
  ports: TesterPorts,
): Promise<TestersResult> {
  const out: TestersResult = { invited: 0, skipped: 0, removed: 0 };
  if (remove) {
    const ids = await ports.pendingInviteIds(new Set(testers.map((t) => t.email)));
    for (const id of ids) {
      await ports.revoke(id, `tester-revoke-${id}`);
      out.removed++;
    }
    return out;
  }
  for (const t of testers) {
    const r = await ports.invite(t, `tester-invite-${testerKeyPart(t)}`);
    if (r === "invited") out.invited++;
    else out.skipped++;
  }
  return out;
}

/** The ports against the real services, acting as the demo academy's admin. */
async function livePorts(): Promise<TesterPorts> {
  const world = buildDemoWorld();
  const slug = world.tenant.slug;
  const orm = await getOrm();
  const tenant = await withGlobal(orm, (em) => em.findOne(TenantRow, { slug }));
  // Only the demo academy the seed made: a real academy holding the slug is never touched.
  if (!tenant || !isDemoTenantRow(tenant))
    throw coded.failedPrecondition(
      "tenancy_seed_the_demo_world_first",
      "the demo academy does not exist here yet: seed the demo world first",
    );
  const rootPath =
    world.tenancy.trees.get(world.tenant.id)?.find((n) => n.parentId === null)?.path ?? slug;
  const adminAccount = DEMO_ACCOUNTS.find((a) => a.email === ADMIN_EMAIL);
  if (!adminAccount) throw new Error("the demo admin is not in the demo accounts");
  const [given = adminAccount.name, ...family] = adminAccount.name.split(" ");
  // The account exists (the seed made it): this only reads its id; the stored credential is kept.
  const admin = await identity.ensureDemoAccount({
    email: adminAccount.email,
    name: adminAccount.name,
    givenName: given,
    familyName: family.join(" "),
    password: null,
    useDemoPasswordSecret: true,
  });
  const as = {
    authData: authAs({
      tenantID: tenant.id,
      userID: admin.userId,
      name: adminAccount.name,
      grants: [grant("admin", rootPath)],
    }),
  };
  return {
    async invite(t, key) {
      try {
        await iam.createStaffInvite({ idempotencyKey: key, email: t.email, role: t.role }, as);
        return "invited";
      } catch (e) {
        // An open invite for the address, or a person already on a seat: nothing to send. Only the
        // error's code is kept; its text could name the address.
        const code = (e as { code?: string }).code;
        if (code === "failed_precondition" || code === "already_exists") return "skipped";
        throw e;
      }
    },
    async pendingInviteIds(emails) {
      const { invites } = await iam.staffInvites(as);
      return invites
        .filter((i) => i.status === "pending" && emails.has(i.email.toLowerCase()))
        .map((i) => i.id);
    },
    async revoke(inviteId, key) {
      await iam.revokeStaffInvite({ idempotencyKey: key, inviteId }, as);
    },
  };
}

/** The `testers` mode of `POST /ops/seed-demo`: counts only, never an address. */
export async function runTesters(raw: unknown, remove: boolean): Promise<TestersResult> {
  const testers = parseTesters(raw);
  const result = await applyTesters(testers, remove, await livePorts());
  info("demo testers applied", { ...result, count: testers.length, remove });
  return result;
}
