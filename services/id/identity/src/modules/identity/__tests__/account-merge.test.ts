import { randomBytes, randomUUID } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { identity, tenancy } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import {
  authAs,
  grant,
  idem,
  outcomeOf,
  testSlug,
} from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import {
  overrideEmailSender,
  type EmailInput,
} from "../../../../../../platform/notifications/src/modules/notifications/services/channels.service";
import { eraseDeletedAccounts } from "../../account/actions/account-erase-job.action";
import { refuseDeletedAccount } from "../../account/services/account-deleted-check.service";
import { accountMergeGate } from "../actions/account-merge";
import { mergeOpsPorts } from "../actions/account-merge-ops";
import { mergeStorePorts } from "../actions/account-merge-store";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { accountErased, accountMerged } from "../../../infra/topics";
import { UAE_PASS_PROVIDER_ID } from "../services/uae-pass.service";

/*
 * ACA-2777: duplicate accounts, link and merge. Written for `encore test` (not run on the box).
 * The acceptance tests of the issue and the HIGH treatment:
 *   - a merge moves memberships (and publishes `account-merged`, which moves guardian links in people:
 *     people/account-merge.test.ts) and B can't sign in afterwards; B's address reaches A for 90 days;
 *   - refused without proof of B (no ticket, a wrong or spent ticket, A's address mistyped, an old
 *     sign-in, B's second step missing, a narrowed token) and in each case of the issue (an operator or
 *     official, unreadable roster, an SSO domain, mid-deletion, mid-recovery, two different national
 *     identities, an unconfirmed address, already in another merge, the same account);
 *   - the Ops-assisted merge: two operators (never the asker approving, never one of the accounts),
 *     both accounts told, 72 hours to stop it, either account can stop it, it runs when due;
 *   - audited on both sides; the flag off answers not_found; the kept account's erasure erases B.
 */

const password = randomBytes(18).toString("base64url");
const address = (label: string) => `${testSlug(label)}@example.test`;

interface Person {
  userId: string;
  uuid: string;
  email: string;
  auth: () => Promise<AuthData>;
}

/** A verified account with a fresh password session. */
async function person(label: string, verified = true): Promise<Person> {
  const email = address(label);
  const u = await identity.createUser({
    email,
    name: "Rana Merge",
    password,
    givenName: "Rana",
    familyName: "Merge",
  });
  const uuid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uuid}`;
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  // An unconfirmed address is made after the sign-in (a sign-in may need a confirmed one).
  if (!verified) await db.exec`UPDATE "user" SET "emailVerified" = false WHERE id = ${uuid}`;
  return {
    userId: u.userId,
    uuid,
    email,
    auth: () => resolveAuth({ authorization: `Bearer ${token}` }),
  };
}

const fresh = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date().toISOString(),
});

const start = async (a: Person) =>
  identity.startMerge({ idempotencyKey: idem() }, { authData: fresh(await a.auth()) });
const prove = async (b: Person, ticket: string, intoEmail: string, auth?: AuthData) =>
  identity.proveMerge(
    { idempotencyKey: idem(), ticket, intoEmail },
    { authData: auth ?? (await b.auth()) },
  );
const confirm = async (a: Person, mergeId: string, keepEmail: "kept" | "merged" = "kept") =>
  identity.confirmMerge(
    { idempotencyKey: idem(), mergeId, keepEmail },
    { authData: fresh(await a.auth()) },
  );

/** A and B proved, ready for A to confirm. */
async function proved(a: Person, b: Person): Promise<string> {
  const s = await start(a);
  const p = await prove(b, s.ticket, a.email);
  return p.mergeId;
}

const eventsOf = (userId: string, action: string) =>
  db.queryAll<{ details: Record<string, unknown> }>`
    SELECT details FROM security_events
     WHERE action = ${action} AND (actor_id = ${userId} OR subject_id = ${userId})`;

const mergeRow = (id: string) =>
  db.queryRow<{ status: string; due_at: Date | null }>`
    SELECT status, due_at FROM account_merges WHERE id = ${id}::uuid`;

async function provision(label: string) {
  const t = await tenancy.provisionTenant({
    accountId: null,
    accountName: `${label} group`,
    slug: testSlug(label),
    name: `${label} academy`,
    businessType: "academy",
    brandColor: "#123456",
    reportingCurrency: "AED",
    sports: [],
    flags: {},
    scopeConfig: { enabled: ["academy", "team"] },
  });
  return { ...t, owner: authAs({ tenantID: t.tenantId, grants: [grant("owner", t.rootPath)] }) };
}

const sent: EmailInput[] = [];
beforeEach(() => {
  sent.length = 0;
  overrideEmailSender(async (i) => {
    sent.push(i);
    return { status: "sent", providerRef: "re_test" };
  });
  accountMergeGate.flag = async () => true;
  mergeStorePorts.roster = async () => false;
  mergeOpsPorts.capabilities = async () => ["support"];
});
afterEach(() => {
  overrideEmailSender(null);
  vi.restoreAllMocks();
});

describe("the person's own merge", () => {
  it("moves memberships, closes B, keeps B's address as A's alias, and publishes the fan-out", async () => {
    const academyA = await provision("mg-a");
    const academyB = await provision("mg-b");
    const a = await person("mg-keep");
    const b = await person("mg-close");
    await identity.addMembership({ userId: a.userId, tenantId: academyA.tenantId, personas: [] });
    await identity.addMembership({ userId: b.userId, tenantId: academyB.tenantId, personas: [] });
    await identity.addMembership({ userId: b.userId, tenantId: academyA.tenantId, personas: [] });
    const published = vi.spyOn(accountMerged, "publish");
    const audits = vi.spyOn(auditRecorded, "publish");

    const s = await start(a);
    expect(s.ticket.length).toBeGreaterThan(30);
    const p = await prove(b, s.ticket, a.email.toUpperCase());
    expect(p.into).toMatch(/^.•••@example\.test$/);
    const done = await confirm(a, p.mergeId, "merged");
    expect(done.status).toBe("done");
    expect(done.membershipsMoved).toBe(2);

    // Memberships: B's academy moved to A; the academy both were in is one membership of A's.
    const mine = await db.queryAll<{ tenant_id: string }>`
      SELECT tenant_id::text AS tenant_id FROM memberships WHERE user_id = ${a.uuid}::uuid`;
    expect(mine.map((m) => m.tenant_id).sort()).toEqual(
      [fromPublicId("tenant", academyA.tenantId), fromPublicId("tenant", academyB.tenantId)].sort(),
    );
    const left = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM memberships WHERE user_id = ${b.uuid}::uuid`;
    expect(left?.n).toBe(0);

    // B is closed: no session, its address renamed, every sign-in refused.
    const closed = await db.queryRow<{
      email: string;
      merged_into: string | null;
      sessions: number;
    }>`
      SELECT email, merged_into,
             (SELECT count(*)::int FROM "session" WHERE "userId" = ${b.uuid}) AS sessions
        FROM "user" WHERE id = ${b.uuid}`;
    expect(closed?.merged_into).toBe(a.uuid);
    expect(closed?.sessions).toBe(0);
    expect(closed?.email).toContain("@invalid.academorix.com");
    await expect(refuseDeletedAccount(b.uuid)).rejects.toThrow(/merged/);
    await expect(b.auth()).rejects.toBeTruthy();
    // B's address now signs in to A (it was chosen as A's primary): never to B again.
    const again = await getAuth().api.signInEmail({ body: { email: b.email, password } });
    expect(again.user.id).toBe(a.uuid);

    // A kept B's address as primary (keepEmail merged) and its own as the alias.
    const kept = await db.queryRow<{
      email: string;
    }>`SELECT email FROM "user" WHERE id = ${a.uuid}`;
    expect(kept?.email).toBe(b.email);
    const alias = await db.queryRow<{ user_id: string; days: number }>`
      SELECT user_id, round(extract(epoch FROM expires_at - now()) / 86400)::int AS days
        FROM email_aliases WHERE address = ${a.email}`;
    expect(alias?.user_id).toBe(a.uuid);
    expect(alias?.days).toBe(90);
    // An invite to the alias reaches A, never a new account.
    const invited = await identity.createUser({
      email: a.email,
      name: "Invitee",
      givenName: "Invitee",
      familyName: "Merge",
    });
    expect(invited.userId).toBe(a.userId);

    // The fan-out: ids only, every academy B was in.
    expect(published).toHaveBeenCalledTimes(1);
    const msg = published.mock.calls[0]?.[0];
    expect(msg?.keptUserId).toBe(a.userId);
    expect(msg?.mergedUserId).toBe(b.userId);
    expect([...(msg?.tenantIds ?? [])].sort()).toEqual(
      [academyA.tenantId, academyB.tenantId].sort(),
    );

    // Audited on both sides; security events on both accounts; told at both addresses.
    const actions = audits.mock.calls.map((c) => c[0].action);
    expect(actions).toContain("account.merged");
    expect(actions).toContain("account.merged_away");
    expect(await eventsOf(a.userId, "account_merge.done")).toHaveLength(2);
    expect(await eventsOf(b.userId, "account_merge.done")).toHaveLength(1);
    expect(sent.some((m) => m.to === b.email)).toBe(true);
    expect(sent.some((m) => m.to === a.email)).toBe(true);
    for (const m of sent) expect(m.html).not.toContain(s.ticket);
  });

  it("a replayed confirm answers the same and runs once", async () => {
    const a = await person("mg-replay-a");
    const b = await person("mg-replay-b");
    const id = await proved(a, b);
    const key = idem();
    const auth = fresh(await a.auth());
    const first = await identity.confirmMerge(
      { idempotencyKey: key, mergeId: id, keepEmail: "kept" },
      { authData: auth },
    );
    const again = await identity.confirmMerge(
      { idempotencyKey: key, mergeId: id, keepEmail: "kept" },
      { authData: auth },
    );
    expect(again).toEqual(first);
    expect(await outcomeOf(confirm(a, id))).toBe("identity_merge_not_pending");
  });

  it("the flag off answers not_found everywhere but cancel", async () => {
    const a = await person("mg-flag-a");
    accountMergeGate.flag = async () => false;
    expect(await outcomeOf(start(a))).toBe("identity_merge_unavailable");
    expect(await outcomeOf(identity.myMerge({ authData: await a.auth() }))).toBe(
      "identity_merge_unavailable",
    );
  });
});

describe("refused without proof of B", () => {
  it("needs A's fresh step-up to start", async () => {
    const a = await person("mg-stepup");
    expect(
      await outcomeOf(
        identity.startMerge({ idempotencyKey: idem() }, { authData: await a.auth() }),
      ),
    ).toBe("step_up_required");
  });

  it("a wrong ticket, A's address mistyped, a spent ticket: all not_found", async () => {
    const a = await person("mg-ticket-a");
    const b = await person("mg-ticket-b");
    const s = await start(a);
    expect(await outcomeOf(prove(b, `${s.ticket}x`, a.email))).toBe("identity_merge_not_found");
    expect(await outcomeOf(prove(b, s.ticket, address("mg-ticket-other")))).toBe(
      "identity_merge_not_found",
    );
    await prove(b, s.ticket, a.email);
    const c = await person("mg-ticket-c");
    expect(await outcomeOf(prove(c, s.ticket, a.email))).toBe("identity_merge_not_found");
    expect((await eventsOf(b.userId, "account_merge.refused")).length).toBeGreaterThanOrEqual(2);
  });

  it("A can't confirm before B proved", async () => {
    const a = await person("mg-noproof-a");
    const s = await start(a);
    expect(await outcomeOf(confirm(a, s.mergeId))).toBe("identity_merge_not_found");
  });

  it("a sign-in to B older than the flow, or without B's second step, is refused", async () => {
    const a = await person("mg-old-a");
    const b = await person("mg-old-b");
    const s = await start(a);
    await db.exec`UPDATE "session" SET "createdAt" = now() - interval '20 minutes' WHERE "userId" = ${b.uuid}`;
    expect(await outcomeOf(prove(b, s.ticket, a.email))).toBe("identity_merge_sign_in_again");
    const b2 = await person("mg-2fa-b");
    await db.exec`UPDATE "user" SET "twoFactorEnabled" = true WHERE id = ${b2.uuid}`;
    expect(await outcomeOf(prove(b2, s.ticket, a.email))).toBe("identity_merge_second_step");
    expect(await eventsOf(b2.userId, "account_merge.refused")).toHaveLength(1);
  });

  it("never through a narrowed token or a support session", async () => {
    const a = await person("mg-narrow-a");
    const b = await person("mg-narrow-b");
    const s = await start(a);
    const auth = await b.auth();
    expect(await outcomeOf(prove(b, s.ticket, a.email, { ...auth, readOnly: true }))).toBe(
      "identity_merge_person_only",
    );
    expect(await outcomeOf(prove(b, s.ticket, a.email, { ...auth, method: "api_key" }))).toBe(
      "identity_merge_person_only",
    );
    const support: AuthData = {
      ...auth,
      actingFor: {
        operatorUserID: "usr_operator",
        operatorName: "Op",
        grantID: "grt_x",
        grantScope: "root",
        sessionID: "ses_x",
        special: false,
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
    };
    expect(await outcomeOf(prove(b, s.ticket, a.email, support))).toBe(
      "identity_merge_person_only",
    );
  });
});

describe("refused in each case of the issue", () => {
  const refusedAt = async (setup: (a: Person, b: Person) => Promise<void>) => {
    const a = await person(`mg-case-a-${randomUUID().slice(0, 6)}`);
    const b = await person(`mg-case-b-${randomUUID().slice(0, 6)}`);
    const s = await start(a);
    await setup(a, b);
    return outcomeOf(prove(b, s.ticket, a.email));
  };

  it("either is an operator, or the roster can't be read", async () => {
    expect(
      await refusedAt(async (_a, b) => {
        mergeStorePorts.roster = async (id) => id === b.userId;
      }),
    ).toBe("identity_merge_operator");
    expect(
      await refusedAt(async () => {
        mergeStorePorts.roster = async () => "unknown";
      }),
    ).toBe("identity_merge_operator");
  });

  it("either is an Oversight official", async () => {
    expect(
      await refusedAt(async (_a, b) => {
        await db.exec`INSERT INTO authority_members (authority_id, user_id, role)
          VALUES (${randomUUID()}::uuid, ${b.userId}, 'analyst')`;
      }),
    ).toBe("identity_merge_operator");
  });

  it("an SSO domain owns one of them", async () => {
    const domain = `${testSlug("mg-sso")}.example.test`;
    const conn = randomUUID();
    await db.exec`
      INSERT INTO sso_connections (id, realm_kind, realm_id, protocol, label, status, created_by, updated_by)
      VALUES (${conn}, 'organization', ${`acc_${randomUUID()}`}, 'oidc', 'Test IdP', 'configured', 'usr_test', 'usr_test')`;
    await db.exec`
      INSERT INTO sso_domains (id, connection_id, domain, verification_token, status, verified_at)
      VALUES (${randomUUID()}, ${conn}, ${domain}, 'token', 'verified', now())`;
    expect(
      await refusedAt(async (_a, b) => {
        await db.exec`UPDATE "user" SET email = ${`b@${domain}`} WHERE id = ${b.uuid}`;
      }),
    ).toBe("identity_merge_sso");
  });

  it("either is mid-deletion", async () => {
    expect(
      await refusedAt(async (a) => {
        await db.exec`UPDATE "user" SET deletion_requested_at = now() WHERE id = ${a.uuid}`;
      }),
    ).toBe("identity_merge_deletion");
  });

  it("either is mid-recovery (an address change in its undo window)", async () => {
    expect(
      await refusedAt(async (_a, b) => {
        await db.exec`
          INSERT INTO email_changes
            (id, user_id, status, previous_email, new_email, code_expires_at, undo_until, created_at)
          VALUES (${randomUUID()}::uuid, ${b.uuid}, 'confirmed', ${b.email}, ${address("mg-moved")},
                  now(), now() + interval '7 days', now())`;
      }),
    ).toBe("identity_merge_recovery");
  });

  it("both hold different verified national identities", async () => {
    const link = async (p: Person, uuid: string) => {
      await db.exec`INSERT INTO uae_pass_links (uuid, level) VALUES (${uuid}, 'sop2')
        ON CONFLICT (uuid) DO NOTHING`;
      await db.exec`INSERT INTO "account" (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
        VALUES (${randomUUID()}, ${uuid}, ${UAE_PASS_PROVIDER_ID}, ${p.uuid}, now(), now())`;
    };
    expect(
      await refusedAt(async (a, b) => {
        await link(a, `uaepass-${randomUUID()}`);
        await link(b, `uaepass-${randomUUID()}`);
      }),
    ).toBe("identity_merge_national_identity");
  });

  it("an unconfirmed address, another open merge, the same account", async () => {
    const a = await person("mg-unv-a");
    const b = await person("mg-unv-b", false);
    const s = await start(a);
    expect(await outcomeOf(prove(b, s.ticket, a.email))).toBe("identity_merge_unverified");
    const c = await person("mg-busy-c");
    const d = await person("mg-busy-d");
    await proved(c, d);
    // d is already in c's unfinished merge: its own new ask is busy.
    expect(await outcomeOf(start(d))).toBe("identity_merge_busy");
    const e = await person("mg-same");
    const t = await start(e);
    expect(await outcomeOf(prove(e, t.ticket, e.email))).toBe("identity_merge_same_account");
  });
});

describe("the Ops-assisted merge", () => {
  const op1 = "usr_op_merge_one";
  const op2 = "usr_op_merge_two";
  const facts = {
    secondFactor: "passkey",
    secondFactorAt: new Date().toISOString(),
    actingFor: false,
  };

  const ask = (a: Person, b: Person, askerId = op1) =>
    identity.askAccountMerge({
      askerId,
      keptUserId: a.userId,
      mergedUserId: b.userId,
      keepEmail: "kept",
      reason: "two sign-ups, confirmed on a call",
      ...facts,
    });
  const decide = (
    requestId: string,
    deciderId: string,
    decision: "approve" | "decline" | "cancel",
  ) => identity.decideAccountMerge({ requestId, decision, deciderId, ...facts });

  it("a second operator approves; both told; it runs only when its 72 hours are over", async () => {
    const a = await person("mg-ops-a");
    const b = await person("mg-ops-b");
    const { request } = await ask(a, b);
    expect(request.status).toBe("pending_approval");
    expect(request.keptEmail).not.toBe(a.email);
    expect(await outcomeOf(decide(request.id, op1, "approve"))).toBe(
      "identity_merge_single_approver",
    );
    const approved = await decide(request.id, op2, "approve");
    expect(approved.request.status).toBe("waiting");
    const dueIn = new Date(approved.request.dueAt ?? 0).getTime() - Date.now();
    expect(dueIn).toBeGreaterThan(71.9 * 3_600_000);
    expect(sent.some((m) => m.to === a.email)).toBe(true);
    expect(sent.some((m) => m.to === b.email)).toBe(true);
    // Not due yet: the sweep leaves it.
    await identity.sweepAccountMerges();
    expect((await mergeRow(request.id))?.status).toBe("waiting");
    await db.exec`UPDATE account_merges SET due_at = now() - interval '1 minute' WHERE id = ${request.id}::uuid`;
    const swept = await identity.sweepAccountMerges();
    expect(swept.merged).toBe(1);
    expect((await mergeRow(request.id))?.status).toBe("done");
    await expect(refuseDeletedAccount(b.uuid)).rejects.toThrow(/merged/);
  });

  it("either account can stop it before it runs, and both are told", async () => {
    const a = await person("mg-stop-a");
    const b = await person("mg-stop-b");
    const { request } = await ask(a, b);
    await decide(request.id, op2, "approve");
    sent.length = 0;
    const stopped = await identity.cancelMyMerge(
      { idempotencyKey: idem(), mergeId: request.id },
      { authData: await b.auth() },
    );
    expect(stopped.status).toBe("cancelled");
    expect(sent.some((m) => m.to === a.email)).toBe(true);
    expect(sent.some((m) => m.to === b.email)).toBe(true);
    const other = await person("mg-stop-x");
    const { request: r2 } = await ask(other, await person("mg-stop-y"));
    expect(
      await outcomeOf(
        identity.cancelMyMerge(
          { idempotencyKey: idem(), mergeId: r2.id },
          { authData: await a.auth() },
        ),
      ),
    ).toBe("identity_merge_not_found");
  });

  it("never one of the accounts, never without support, never on a stale factor", async () => {
    const a = await person("mg-self-a");
    const b = await person("mg-self-b");
    expect(await outcomeOf(ask(a, b, a.userId))).toBe("identity_merge_self");
    mergeOpsPorts.capabilities = async () => [];
    expect(await outcomeOf(ask(a, b))).toBe("support_operator_not_found");
    mergeOpsPorts.capabilities = async () => ["support"];
    expect(
      await outcomeOf(
        identity.askAccountMerge({
          askerId: op1,
          keptUserId: a.userId,
          mergedUserId: b.userId,
          keepEmail: "kept",
          reason: "x",
          secondFactor: null,
          secondFactorAt: null,
          actingFor: false,
        }),
      ),
    ).toBe("identity_merge_stale_factor");
    mergeStorePorts.roster = async (id) => id === a.userId;
    expect(await outcomeOf(ask(a, b))).toBe("identity_merge_operator");
  });

  it("a decline ends it; an unapproved request lapses", async () => {
    const a = await person("mg-decl-a");
    const b = await person("mg-decl-b");
    const { request } = await ask(a, b);
    expect((await decide(request.id, op2, "decline")).request.status).toBe("declined");
    const c = await person("mg-lapse-a");
    const d = await person("mg-lapse-b");
    const { request: r2 } = await ask(c, d);
    await db.exec`UPDATE account_merges SET expires_at = now() - interval '1 minute' WHERE id = ${r2.id}::uuid`;
    await identity.sweepAccountMerges();
    expect((await mergeRow(r2.id))?.status).toBe("lapsed");
  });
});

describe("after a merge", () => {
  it("erasing the kept account erases the merged one too", async () => {
    const a = await person("mg-erase-a");
    const b = await person("mg-erase-b");
    await confirm(a, await proved(a, b));
    const erased = vi.spyOn(accountErased, "publish");
    await db.exec`UPDATE "user" SET deletion_requested_at = now() - interval '400 days' WHERE id = ${a.uuid}`;
    await eraseDeletedAccounts();
    await eraseDeletedAccounts();
    const ids = erased.mock.calls.map((c) => c[0].userId);
    expect(ids).toContain(a.userId);
    expect(ids).toContain(b.userId);
    const row = await db.queryRow<{ erased: boolean }>`
      SELECT erased_at IS NOT NULL AS erased FROM "user" WHERE id = ${b.uuid}`;
    expect(row?.erased).toBe(true);
  });
});
