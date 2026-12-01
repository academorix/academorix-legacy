import { errorCodeOf } from "@academorix/domain";
import { withGlobal } from "@academorix/db";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { config, identity, support } from "~encore/clients";

import type { AuthData } from "#lib/auth-data";
import { idem, testSlug } from "#lib/testing";
import { getOrm } from "../database/orm";
import { keyMatches } from "../modules/ops/actions/ops-platform.action";
import { requireOperatorFlag } from "../modules/support/functions/policy.function";
import {
  operatorWithCapabilities,
  supportWorld,
  type SupportWorld,
} from "../contracts/testing/test-world";
import { operatorSignInGate } from "../modules/support_access/actions/internal.action";

/*
 * Ops auth hardening (ADR-0015 follow-up), support's half:
 *
 *   1. every sensitive operator write needs a fresh second factor — refused with the stable
 *      code `operator_step_up_required` without one, allowed with one, and the SAME request
 *      (same Idempotency-Key) goes through once the factor is proved;
 *   2. the operator session policy's states are refused with their own codes;
 *   4. `support` alone no longer writes flags, the banner or billing; `platform_config` and
 *      `billing` each carry only their own writes;
 *   5 / 6. release policy and platform status keep history with a reason, and the Change history
 *      reads flags, platform changes and the operator trail by key, academy and actor;
 *   8. user-layer flag overrides: `platform_config`, step-up, reason, trail;
 *   and every operator write is in the operator trail.
 */

/** The refusal as `<encore code>/<stable code>`, or "ok". */
const outcome = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p;
    return "ok";
  } catch (e) {
    const err = e as { code?: string; details?: unknown };
    return `${err.code}/${errorCodeOf(err.details) ?? "-"}`;
  }
};

const STEP_UP = "permission_denied/operator_step_up_required";
const REASON = "Ops auth hardening test";

describe("ops auth hardening (support)", () => {
  let W: SupportWorld;
  /** The world's operator with a second factor proved 11 minutes ago (outside the window). */
  let stale: AuthData;
  /** The same operator on a session that never proved one after sign-in. */
  let never: AuthData;

  beforeAll(async () => {
    // The invite is part of passwordless Ops sign-in (platform flag identity.operatorSignIn, ON by
    // default with a kill switch, ACA-1976; the tests below and identity's operator-sign-in-flag.test.ts
    // prove the default and the off state): on in this process whatever the store says (ACA-777).
    operatorSignInGate.read = async () => true;
    W = await supportWorld("opsa");
    stale = { ...W.operator, secondFactorAt: new Date(Date.now() - 11 * 60_000).toISOString() };
    never = { ...W.operator, secondFactorAt: null };
    // The world's operator also holds `releases` here.
    await support.setOperatorRoster(
      {
        userId: W.operator.userID,
        idempotencyKey: idem(),
        capabilities: ["support", "roster", "platform_config", "billing", "releases"],
        reason: "Every capability for the hardening test",
      },
      { authData: W.operator },
    );
  });

  // --- 1. step-up ---------------------------------------------------------------------------

  /** Every sensitive write, by endpoint class. Each takes the AuthData and an idempotency key. */
  const sensitive: Record<string, (a: AuthData, key: string) => Promise<unknown>> = {
    "global flag": (a, k) =>
      support.setGlobalFlag(
        { idempotencyKey: k, key: "earlyAccess", value: null, reason: REASON },
        { authData: a },
      ),
    "academy flag": (a, k) =>
      support.setTenantFlag(
        { id: W.tenantId, idempotencyKey: k, key: "earlyAccess", value: null, reason: REASON },
        { authData: a },
      ),
    "user flag": (a, k) =>
      support.setUserFlag(
        {
          userId: W.coach.userID,
          idempotencyKey: k,
          key: "earlyAccess",
          value: null,
          reason: REASON,
        },
        { authData: a },
      ),
    "platform status": (a, k) =>
      support.setAnnouncement(
        { idempotencyKey: k, state: "operational", message: null, until: null, reason: REASON },
        { authData: a },
      ),
    "release policy": (a, k) =>
      support.setOperatorRelease(
        {
          platform: "web",
          idempotencyKey: k,
          minimumVersion: "0.0.0",
          forceUpdateBelow: "0.0.0",
          updateUrl: null,
          reason: REASON,
        },
        { authData: a },
      ),
    plan: (a, k) =>
      support.changeTenantPlan(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, plan: "starter" },
        { authData: a },
      ),
    trial: (a, k) =>
      support.extendTrial(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, days: 3 },
        { authData: a },
      ),
    roster: (a, k) =>
      support.setOperatorRoster(
        {
          userId: W.operator.userID,
          idempotencyKey: k,
          capabilities: ["support", "roster", "platform_config", "billing", "releases"],
          reason: REASON,
        },
        { authData: a },
      ),
  };

  /** Sensitive writes whose success needs state this world lacks: the refusal is what is tested. */
  const refusedOnly: Record<string, (a: AuthData, key: string) => Promise<unknown>> = {
    "unpaid hold": (a, k) =>
      support.holdDunning(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, until: null },
        { authData: a },
      ),
    credit: (a, k) =>
      support.applyTenantCredit(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, amountMinor: 500 },
        { authData: a },
      ),
    "founding offer": (a, k) =>
      support.setTenantFoundingOffer(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, offer: null },
        { authData: a },
      ),
    suspend: (a, k) =>
      support.suspendTenant({ id: W.tenantId, idempotencyKey: k, reason: REASON }, { authData: a }),
    reinstate: (a, k) =>
      support.reinstateTenant(
        { id: W.tenantId, idempotencyKey: k, reason: REASON },
        { authData: a },
      ),
    "go live": (a, k) =>
      support.markAcademyLive(
        { id: W.tenantId, idempotencyKey: k, reason: REASON },
        { authData: a },
      ),
    "billing review": (a, k) =>
      support.resolveCountryReview(
        { id: W.tenantId, idempotencyKey: k, reason: REASON, action: "clear" },
        { authData: a },
      ),
    "remove operator": (a, k) =>
      support.removeOperatorRoster(
        { userId: W.owner.userID, idempotencyKey: k, reason: REASON },
        { authData: a },
      ),
    "reset another operator's factor": (a, k) =>
      support.resetOperatorFactor(
        { userId: W.owner.userID, idempotencyKey: k, reason: REASON },
        { authData: a },
      ),
    "academy invite": (a) =>
      support.issueAcademyInvite({ email: `${testSlug("inv")}@example.test` }, { authData: a }),
    "release an offer place": (a) =>
      support.releaseFoundingOfferPlace({ id: "inv_none", reason: REASON }, { authData: a }),
    "enter a support grant": (a, k) =>
      support.enterGrant({ id: "sag_none", idempotencyKey: k }, { authData: a }),
  };

  it("every sensitive write is refused without a fresh second factor (stable code)", async () => {
    for (const [name, call] of Object.entries({ ...sensitive, ...refusedOnly })) {
      expect(await outcome(call(stale, idem())), `${name} (factor too old)`).toBe(STEP_UP);
      expect(await outcome(call(never, idem())), `${name} (no factor time)`).toBe(STEP_UP);
    }
  });

  it("with a fresh second factor each is allowed, and the refused request retried with the same key goes through", async () => {
    for (const [name, call] of Object.entries(sensitive)) {
      const key = idem();
      expect(await outcome(call(stale, key)), `${name} refused first`).toBe(STEP_UP);
      // The operator confirms (the session's secondFactorAt is now fresh) and the app re-sends.
      expect(await outcome(call(W.operator, key)), `${name} retried`).toBe("ok");
    }
  });

  it("the refusal comes after the capability check: someone who may not make the change learns nothing", async () => {
    const supportOnly = await operatorWithCapabilities(["support"], { fresh: false });
    expect(await outcome(sensitive["global flag"]!(supportOnly, idem()))).toBe(
      "not_found/support_not_found",
    );
    expect(await outcome(sensitive["plan"]!(supportOnly, idem()))).toBe(
      "not_found/support_not_found",
    );
    expect(await outcome(sensitive["global flag"]!(W.owner, idem()))).toBe(
      "not_found/support_not_found",
    );
  });

  it("ordinary support writes and every read do not ask for a fresh factor", async () => {
    const as = { authData: stale };
    await support.addOperatorNote(
      { id: W.tenantId, idempotencyKey: idem(), body: "A note needs no step-up" },
      as,
    );
    await support.requestSupportAccess(
      { id: W.tenantId, idempotencyKey: idem(), reason: "Asking the owner needs no step-up" },
      as,
    );
    expect((await support.operatorFlags(as)).flags.length).toBeGreaterThan(0);
    expect((await support.operatorTenant({ id: W.tenantId }, as)).tenant.id).toBe(W.tenantId);
    expect((await support.operatorRoster(as)).operators.length).toBeGreaterThan(0);
    expect((await support.operatorChangeHistory({ source: "trail" }, as)).sources).toContain(
      "trail",
    );
  });

  it("starting an Impersonation Session needs a fresh factor; leaving one does not", async () => {
    const g = await support.createGrant(
      { idempotencyKey: idem(), scope: "academy", hours: 1, reason: "Plans page shows an error" },
      { authData: W.owner },
    );
    const key = idem();
    expect(
      await outcome(support.enterGrant({ id: g.id, idempotencyKey: key }, { authData: stale })),
    ).toBe(STEP_UP);
    const s = await support.enterGrant({ id: g.id, idempotencyKey: key }, { authData: W.operator });
    expect(s.sessionId).toMatch(/^ims_/);
    expect(await support.exitSession({ id: s.sessionId }, { authData: stale })).toEqual({
      ended: true,
    });
    const { entries } = await support.operatorChangeHistory(
      { source: "trail", tenantId: W.tenantId },
      { authData: W.operator },
    );
    expect(entries.map((e) => e.action)).toEqual(
      expect.arrayContaining(["support_session.entered", "support_session.ended"]),
    );
  });

  it("a replayed enter never reads the token from the store: it mints a fresh one for the same open session, and none once it ended", async () => {
    const g = await support.createGrant(
      {
        idempotencyKey: idem(),
        scope: "academy",
        hours: 1,
        reason: "Replay must not cache a token",
      },
      { authData: W.owner },
    );
    const key = idem();
    const first = await support.enterGrant(
      { id: g.id, idempotencyKey: key },
      { authData: W.operator },
    );
    const again = await support.enterGrant(
      { id: g.id, idempotencyKey: key },
      { authData: W.operator },
    );
    expect(again.sessionId).toBe(first.sessionId);
    expect(again.token).toBeTruthy();
    expect(again.token).not.toBe(first.token);
    await support.exitSession({ id: first.sessionId }, { authData: W.operator });
    expect(
      await outcome(
        support.enterGrant({ id: g.id, idempotencyKey: key }, { authData: W.operator }),
      ),
    ).toBe("failed_precondition/support_session_has_ended");
  });

  // --- 2. operator session policy -----------------------------------------------------------

  it("an idle-locked or expired operator session is refused with its own code, and the session says which", async () => {
    const at = (state: string): AuthData => ({
      ...W.operator,
      operatorSession: {
        state,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        idleMinutes: 30,
      },
    });
    expect(await outcome(support.operatorFlags({ authData: at("idle") }))).toBe(
      "permission_denied/operator_session_locked",
    );
    expect(await outcome(support.operatorFlags({ authData: at("expired") }))).toBe(
      "permission_denied/operator_session_expired",
    );
    expect(await outcome(sensitive["global flag"]!(at("idle"), idem()))).toBe(
      "permission_denied/operator_session_locked",
    );
    // A state this build doesn't know withholds authority too.
    expect(() => requireOperatorFlag(at("paused"))).toThrow();
    expect(() => requireOperatorFlag(at("active"))).not.toThrow();

    const idle = await support.supportSession({ authData: at("idle") });
    expect(idle).toMatchObject({ operator: true, operatorFactor: true });
    expect(idle.operatorSession).toMatchObject({ state: "idle", idleMinutes: 30 });
    expect((await support.supportSession({ authData: at("expired") })).operatorSession?.state).toBe(
      "expired",
    );
    const live = await support.supportSession({ authData: at("active") });
    expect(live.operatorSession).toMatchObject({ state: "active", freshFactor: true });
    expect(
      (
        await support.supportSession({
          authData: { ...stale, operatorSession: at("active").operatorSession },
        })
      ).operatorSession?.freshFactor,
    ).toBe(false);
    expect((await support.supportSession({ authData: W.owner })).operatorSession).toBeNull();
  });

  // --- 4. finer capabilities ----------------------------------------------------------------

  it("support alone no longer writes flags, the banner or billing", async () => {
    const supportOnly = await operatorWithCapabilities(["support"]);
    const NOT_FOUND = "not_found/support_not_found";
    for (const name of ["global flag", "academy flag", "user flag", "platform status"])
      expect(await outcome(sensitive[name]!(supportOnly, idem())), name).toBe(NOT_FOUND);
    for (const name of ["plan", "trial"])
      expect(await outcome(sensitive[name]!(supportOnly, idem())), name).toBe(NOT_FOUND);
    for (const name of ["credit", "founding offer", "billing review", "unpaid hold"])
      expect(await outcome(refusedOnly[name]!(supportOnly, idem())), name).toBe(NOT_FOUND);
    // What `support` still carries.
    await support.addOperatorNote(
      { id: W.tenantId, idempotencyKey: idem(), body: "Support still writes notes" },
      { authData: supportOnly },
    );
    expect((await support.supportSession({ authData: supportOnly })).capabilities).toEqual([
      "support",
    ]);
  });

  it("the session lists website_content for an operator who holds it, with the rest of the roster row", async () => {
    const web = await operatorWithCapabilities(["website_content"]);
    expect((await support.supportSession({ authData: web })).capabilities).toEqual([
      "website_content",
    ]);
    const both = await operatorWithCapabilities(["support", "website_content"]);
    const s = await support.supportSession({ authData: both });
    expect(s.operator).toBe(true);
    expect([...s.capabilities].sort()).toEqual(["support", "website_content"]);
    // Support alone never gains it, and a member sees none.
    const member = await support.supportSession({ authData: W.owner });
    expect(member.capabilities).toEqual([]);
  });

  it("platform_config carries flags and the banner only; billing carries plan and trial only", async () => {
    const cfg = await operatorWithCapabilities(["platform_config"]);
    const bil = await operatorWithCapabilities(["billing"]);
    const NOT_FOUND = "not_found/support_not_found";
    for (const name of ["global flag", "academy flag", "user flag", "platform status"]) {
      expect(await outcome(sensitive[name]!(cfg, idem())), `${name} as platform_config`).toBe("ok");
      expect(await outcome(sensitive[name]!(bil, idem())), `${name} as billing`).toBe(NOT_FOUND);
    }
    for (const name of ["plan", "trial"]) {
      expect(await outcome(sensitive[name]!(bil, idem())), `${name} as billing`).toBe("ok");
      expect(await outcome(sensitive[name]!(cfg, idem())), `${name} as platform_config`).toBe(
        NOT_FOUND,
      );
    }
    // The unpaid hold passes the billing gate (this academy has no subscription to hold) and is
    // not_found for anyone else.
    expect(await outcome(refusedOnly["unpaid hold"]!(bil, idem()))).toBe(
      "failed_precondition/tenancy_this_academy_has_no_subscription",
    );
    expect(await outcome(refusedOnly["unpaid hold"]!(cfg, idem()))).toBe(NOT_FOUND);
    // Neither changes the roster, the releases, or writes a support note.
    for (const who of [cfg, bil]) {
      expect(await outcome(sensitive["roster"]!(who, idem()))).toBe(NOT_FOUND);
      expect(await outcome(sensitive["release policy"]!(who, idem()))).toBe(NOT_FOUND);
      expect(
        await outcome(
          support.addOperatorNote(
            { id: W.tenantId, idempotencyKey: idem(), body: "Not a support operator" },
            { authData: who },
          ),
        ),
      ).toBe(NOT_FOUND);
    }
  });

  it("a capability taken away applies to the very next request", async () => {
    const cfg = await operatorWithCapabilities(["platform_config"]);
    expect(await outcome(sensitive["global flag"]!(cfg, idem()))).toBe("ok");
    await support.setOperatorRoster(
      {
        userId: cfg.userID,
        idempotencyKey: idem(),
        capabilities: ["support"],
        reason: "Platform configuration no longer needed",
      },
      { authData: W.operator },
    );
    expect(await outcome(sensitive["global flag"]!(cfg, idem()))).toBe(
      "not_found/support_not_found",
    );
    // Off the roster: the capability check refuses every write at once, whatever the cached flag says.
    await support.removeOperatorRoster(
      { userId: cfg.userID, idempotencyKey: idem(), reason: "Left the operations team" },
      { authData: W.operator },
    );
    expect(
      await outcome(
        support.addOperatorNote(
          { id: W.tenantId, idempotencyKey: idem(), body: "No longer an operator" },
          { authData: cfg },
        ),
      ),
    ).toBe("not_found/support_not_found");
    expect((await support.isOperator({ userId: cfg.userID })).operator).toBe(false);
  });

  it("the roster grants and revokes the new capabilities and refuses an unknown one", async () => {
    const who = await operatorWithCapabilities(["support"]);
    const set = (capabilities: string[]) =>
      support.setOperatorRoster(
        {
          userId: who.userID,
          idempotencyKey: idem(),
          capabilities,
          reason: "Changing capabilities",
        },
        { authData: W.operator },
      );
    expect((await set(["support", "billing", "platform_config"])).capabilities).toEqual([
      "support",
      "billing",
      "platform_config",
    ]);
    expect((await set(["billing"])).capabilities).toEqual(["billing"]);
    expect(await outcome(set(["billing", "prices"]))).toMatch(/^invalid_argument\//);
  });

  it("migration 7 gives support holders the new capabilities and logs it; others are untouched", async () => {
    const sql = readFileSync(
      fileURLToPath(
        new URL("../database/migrations/7_operator_capabilities_trail.up.sql", import.meta.url),
      ),
      "utf8",
    )
      .replace(/--.*$/gm, "")
      .split(";")
      .map((s) => s.trim())
      .filter((s) => /^(INSERT INTO operator_roster_changes|UPDATE operator_roster)/.test(s));
    expect(sql).toHaveLength(2);
    const ids = { sup: crypto.randomUUID(), ros: crypto.randomUUID(), both: crypto.randomUUID() };
    // Inside one transaction that is rolled back: the real statements, no lasting change.
    const seen = await withGlobal(await getOrm(), async (em) => {
      await em.execute("SAVEPOINT migration_7_test");
      for (const [id, caps] of [
        [ids.sup, "{support,roster}"],
        [ids.ros, "{roster,releases}"],
        [ids.both, "{support,billing,platform_config}"],
      ] as const)
        await em.execute(
          `INSERT INTO operator_roster (user_id, name, capabilities, added_by, added_at)
           VALUES (?::uuid, 'Migration Test', ?::text[], NULL, now())`,
          [id, caps],
        );
      for (const statement of sql) await em.execute(statement);
      const rows = await em.execute<{ user_id: string; capabilities: string[] }[]>(
        `SELECT user_id::text AS user_id, capabilities FROM operator_roster WHERE user_id = ANY(?::uuid[])`,
        [`{${Object.values(ids).join(",")}}`],
      );
      const logged = await em.execute<{ user_id: string; capabilities: string[] }[]>(
        `SELECT user_id::text AS user_id, capabilities FROM operator_roster_changes
         WHERE user_id = ANY(?::uuid[]) AND changed_by IS NULL`,
        [`{${Object.values(ids).join(",")}}`],
      );
      await em.execute("ROLLBACK TO SAVEPOINT migration_7_test");
      return { rows: new Map(rows.map((r) => [r.user_id, r.capabilities])), logged };
    });
    expect(seen.rows.get(ids.sup)).toEqual(["support", "roster", "platform_config", "billing"]);
    expect(seen.rows.get(ids.ros)).toEqual(["roster", "releases"]);
    expect(seen.rows.get(ids.both)).toEqual(["support", "billing", "platform_config"]);
    expect(seen.logged.map((l) => l.user_id)).toEqual([ids.sup]);
    expect(seen.logged[0]!.capabilities).toEqual([
      "support",
      "roster",
      "platform_config",
      "billing",
    ]);
  });

  // --- passwordless Ops: invite, reset, the invited state ------------------------------------

  it("the flag is on by default (ACA-1976): the real store reading lets the invite through", async () => {
    const a = await config.platformCapabilityFlag({ key: "identity.operatorSignIn" });
    expect(a).toEqual({ on: true, source: "store" });
  });

  it("with the kill switch off inviting by email is refused; adding and resetting still open the window", async () => {
    // The kill switch turned off in this process only, never in the store.
    const before = operatorSignInGate.read;
    operatorSignInGate.read = async () => false;
    try {
      expect(
        await outcome(
          support.inviteOperator(
            {
              email: `${testSlug("flagoff")}@example.test`,
              name: "Nadia New",
              capabilities: ["support"],
              reason: REASON,
              idempotencyKey: idem(),
            },
            { authData: W.operator },
          ),
        ),
      ).toBe("failed_precondition/support_operator_invite_is_off");
      // Identity's enrolment guard stays on whatever the flag says, so an operator added while it is
      // off still gets the seven days to set up a first factor.
      const target = await identity.createUser({
        email: `${testSlug("flagoffadd")}@example.test`,
        name: "Omar Added",
        password: null,
        givenName: "Omar",
        familyName: "Added",
      });
      await support.devAddOperator({ userId: target.userId, capabilities: ["support"] });
      expect((await support.isOperator({ userId: target.userId })).enrolUntil).not.toBeNull();
    } finally {
      operatorSignInGate.read = before;
    }
  });

  it("inviting an operator by email: roster only, step-up, a reason; the entry is invited for 7 days", async () => {
    const email = `${testSlug("newop")}@example.test`;
    const invite = (a: AuthData, key = idem(), reason = "New support operator for launch") =>
      support.inviteOperator(
        { email, name: "Nadia New", capabilities: ["support"], reason, idempotencyKey: key },
        { authData: a },
      );
    expect(await outcome(invite(await operatorWithCapabilities(["support"])))).toBe(
      "not_found/support_not_found",
    );
    const key = idem();
    expect(await outcome(invite(stale, key))).toBe(STEP_UP);
    expect(await outcome(invite(W.operator, idem(), "short"))).toMatch(/^invalid_argument\//);
    expect(
      await outcome(
        support.inviteOperator(
          {
            email: "not-an-email",
            name: "X",
            capabilities: ["support"],
            reason: REASON,
            idempotencyKey: idem(),
          },
          { authData: W.operator },
        ),
      ),
    ).toBe("invalid_argument/support_operator_invite_needs_email_and_name");
    const r = await invite(W.operator, key);
    expect(r.capabilities).toEqual(["support"]);
    expect(Date.parse(r.enrolUntil!) - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    expect(Date.parse(r.enrolUntil!) - Date.now()).toBeLessThanOrEqual(7 * 86_400_000);
    const roster = await support.isOperator({ userId: r.userId });
    expect(roster).toMatchObject({ operator: true, capabilities: ["support"] });
    expect(roster.enrolUntil).toBe(r.enrolUntil);
    const listed = (await support.operatorRoster({ authData: W.operator })).operators.find(
      (o) => o.userId === r.userId,
    );
    expect(listed).toMatchObject({ name: "Nadia New", invitedUntil: r.enrolUntil });
    // Inviting an address already on the roster is refused: an invite never rewrites capabilities
    // (Change does that), and no second account is made.
    expect(await outcome(invite(W.operator))).toBe(
      "already_exists/support_operator_already_on_roster",
    );
    expect(
      await outcome(
        support.inviteOperator(
          {
            email: email.toUpperCase(),
            name: "Nadia New",
            capabilities: ["support", "roster", "billing"],
            reason: REASON,
            idempotencyKey: idem(),
          },
          { authData: W.operator },
        ),
      ),
    ).toBe("already_exists/support_operator_already_on_roster");
    expect((await support.isOperator({ userId: r.userId })).capabilities).toEqual(["support"]);
    const { entries } = await support.operatorChangeHistory(
      { source: "trail", key: "roster" },
      { authData: W.operator },
    );
    expect(entries.some((e) => e.action === "roster.added" && e.subjectUserId === r.userId)).toBe(
      true,
    );
    // The world's own operator was put on the roster directly: established, not invited.
    expect((await support.isOperator({ userId: W.operator.userID })).enrolUntil).toBeNull();
  });

  it("factor reset: roster asks, a SECOND operator approves, a reason, trail lines, and the operator is invited again", async () => {
    const target = await operatorWithCapabilities(["support"], { name: "Lina Lost" });
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();
    const ask = (a: AuthData, key = idem(), reason = "Lost phone, verified on a video call") =>
      support.resetOperatorFactor(
        { userId: target.userID, idempotencyKey: key, reason },
        { authData: a },
      );
    // Not the roster capability (even with every other one): not_found.
    expect(
      await outcome(
        ask(await operatorWithCapabilities(["support", "platform_config", "billing", "releases"])),
      ),
    ).toBe("not_found/support_not_found");
    // Never from the target's own account, and never by a member.
    expect(await outcome(ask(target))).toBe("not_found/support_not_found");
    expect(await outcome(ask(W.owner))).toBe("not_found/support_not_found");
    // A roster holder without a fresh second factor is asked for one; nothing changed yet.
    const key = idem();
    expect(await outcome(ask(stale, key))).toBe(STEP_UP);
    expect(await outcome(ask(W.operator, idem(), "short"))).toMatch(/^invalid_argument\//);
    // Never for oneself.
    expect(
      await outcome(
        support.resetOperatorFactor(
          { userId: W.operator.userID, idempotencyKey: idem(), reason: REASON },
          { authData: W.operator },
        ),
      ),
    ).toMatch(/^failed_precondition\//);
    // Confirmed, the same request goes through, and it is only an ask: nothing cleared yet.
    const asked = await ask(W.operator, key);
    expect(asked).toMatchObject({
      status: "pending",
      targetId: target.userID,
      targetName: "Lina Lost",
      requestedById: W.operator.userID,
      canApprove: false,
      canCancel: true,
    });
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();

    const decide = (a: AuthData, decision: "approve" | "decline" | "cancel" = "approve") =>
      support.decideOperatorFactorReset(
        { id: asked.id, decision, idempotencyKey: idem(), reason: "Checked with Lina on a call" },
        { authData: a },
      );
    // A single approver is refused: the asker can't approve their own request.
    expect(await outcome(decide(W.operator))).toBe(
      "permission_denied/identity_factor_reset_single_approver",
    );
    // The second operator needs roster or platform_config, and a fresh factor of their own.
    expect(await outcome(decide(await operatorWithCapabilities(["support", "billing"])))).toBe(
      "not_found/support_not_found",
    );
    const second = await operatorWithCapabilities(["platform_config"], { name: "Ada Second" });
    expect(await outcome(decide({ ...second, secondFactorAt: stale.secondFactorAt }))).toBe(
      STEP_UP,
    );
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();
    // The second operator approves: the target's factors are cleared and enrolment reopens.
    expect(await decide(second)).toMatchObject({
      status: "approved",
      reset: { totpRemoved: false, passkeysRemoved: 0 },
    });
    const after = await support.isOperator({ userId: target.userID });
    expect(after.operator).toBe(true);
    expect(Date.parse(after.enrolUntil ?? "") - Date.now()).toBeGreaterThan(6.9 * 86_400_000);
    // Decided once.
    expect(await outcome(decide(await operatorWithCapabilities(["roster"])))).toBe(
      "failed_precondition/identity_factor_reset_not_pending",
    );
    const { entries } = await support.operatorChangeHistory(
      { source: "trail" },
      { authData: W.operator },
    );
    const askedLine = entries.find(
      (e) => e.action === "operator.factor_reset_requested" && e.actorId === W.operator.userID,
    );
    expect(askedLine?.reason).toContain("Lina Lost");
    expect(askedLine?.reason).toContain("Lost phone, verified on a video call");
    const line = entries.find((e) => e.action === "operator.factor_reset");
    expect(line).toMatchObject({ actorId: second.userID, tenantId: null });
    expect(line?.reason).toContain("Lina Lost");
    expect(line?.reason).toContain("Checked with Lina on a call");
    expect(line?.reason).not.toContain("@");
    // Using Ops with a factor again ends the invited state.
    await support.supportSession({ authData: target });
    expect((await support.isOperator({ userId: target.userID })).enrolUntil).toBeNull();
  });

  // --- 5 / 6. history -----------------------------------------------------------------------

  it("release policy and platform status keep before, after, actor, reason and time", async () => {
    const as = { authData: W.operator };
    const release = (minimumVersion: string, reason: string) =>
      support.setOperatorRelease(
        {
          platform: "web",
          idempotencyKey: idem(),
          minimumVersion,
          forceUpdateBelow: "0.0.0",
          updateUrl: null,
          reason,
        },
        as,
      );
    await release("3.1.0", "Raise the web minimum for the history test");
    await release("3.2.0", "Raise the web minimum again");
    const status = (message: string | null, reason: string) =>
      support.setAnnouncement(
        { idempotencyKey: idem(), state: "operational", message, until: null, reason },
        as,
      );
    expect(
      await outcome(
        support.setAnnouncement(
          {
            idempotencyKey: idem(),
            state: "operational",
            message: "No reason",
            until: null,
            reason: "short",
          },
          as,
        ),
      ),
    ).toMatch(/^invalid_argument\//);
    await status("Scheduled maintenance on Friday", "Announce Friday's maintenance window");
    await status(null, "Maintenance finished, banner removed");

    const history = async (key: string) =>
      (await support.operatorChangeHistory({ source: "platform", key }, as)).entries;
    const web = await history("release.web");
    expect(web[0]).toMatchObject({
      source: "platform",
      key: "release.web",
      actorId: W.operator.userID,
      actorName: "Sam Support",
      reason: "Raise the web minimum again",
      tenantId: null,
    });
    expect(JSON.parse(web[0]!.before!)).toMatchObject({ minimumVersion: "3.1.0" });
    expect(JSON.parse(web[0]!.after!)).toMatchObject({ minimumVersion: "3.2.0" });
    expect(Date.now() - Date.parse(web[0]!.at)).toBeLessThan(60_000);
    expect(web.every((e) => e.key === "release.web")).toBe(true);

    const st = await history("platform.status");
    expect(st[0]).toMatchObject({ reason: "Maintenance finished, banner removed" });
    expect(JSON.parse(st[0]!.before!)).toMatchObject({
      message: "Scheduled maintenance on Friday",
    });
    expect(JSON.parse(st[0]!.after!)).toMatchObject({ message: null });
    // A prefix filter, and an academy filter (platform changes belong to none).
    expect((await history("release.*")).every((e) => e.key?.startsWith("release."))).toBe(true);
    expect(
      (await support.operatorChangeHistory({ source: "platform", tenantId: W.tenantId }, as))
        .entries,
    ).toEqual([]);

    // Leave the web policy permissive for the rest of the suite.
    await release("0.0.0", "Back to the permissive default");
  });

  it("flag history reads by key, academy and actor, with before and after", async () => {
    const as = { authData: W.operator };
    const other = await operatorWithCapabilities(["platform_config"], { name: "Petra Platform" });
    await support.setTenantFlag(
      {
        id: W.tenantId,
        idempotencyKey: idem(),
        key: "earlyAccess",
        value: true,
        reason: "Pilot preview for this academy",
      },
      as,
    );
    await support.setTenantFlag(
      {
        id: W.tenantId,
        idempotencyKey: idem(),
        key: "earlyAccess",
        value: null,
        reason: "Preview finished here",
      },
      { authData: other },
    );
    const read = (q: { key?: string; tenantId?: string; actorId?: string }) =>
      support.operatorChangeHistory({ source: "flags", ...q }, as).then((r) => r.entries);

    const mine = await read({ tenantId: W.tenantId, key: "earlyAccess" });
    expect(mine[0]).toMatchObject({
      source: "flags",
      key: "earlyAccess",
      layer: "tenant",
      tenantId: W.tenantId,
      actorId: other.userID,
      actorName: "Petra Platform",
      before: "true",
      after: null,
      reason: "Preview finished here",
    });
    expect(mine[0]!.tenantName).toEqual(expect.any(String));
    expect(mine[1]).toMatchObject({ actorId: W.operator.userID, after: "true" });
    expect(mine.every((e) => e.tenantId === W.tenantId && e.key === "earlyAccess")).toBe(true);

    const byActor = await read({ actorId: other.userID });
    expect(byActor.length).toBeGreaterThan(0);
    expect(byActor.every((e) => e.actorId === other.userID)).toBe(true);
    expect(await read({ key: "noSuchFlag" })).toEqual([]);
    expect(await read({ actorId: "not-an-id" })).toEqual([]);
    expect(await read({ tenantId: "ten_nope" })).toEqual([]);
  });

  it("the trail source needs roster; the others are read by every operator; members get not_found", async () => {
    const cfg = await operatorWithCapabilities(["platform_config"]);
    const r = await support.operatorChangeHistory({ source: "flags" }, { authData: cfg });
    expect(r.sources).toEqual(["flags", "settings", "platform"]);
    expect(
      await outcome(support.operatorChangeHistory({ source: "trail" }, { authData: cfg })),
    ).toBe("not_found/support_not_found");
    expect(
      await outcome(support.operatorChangeHistory({ source: "nonsense" }, { authData: cfg })),
    ).toBe("not_found/support_not_found");
    expect(
      await outcome(support.operatorChangeHistory({ source: "flags" }, { authData: W.owner })),
    ).toBe("not_found/support_not_found");
    expect(
      (await support.operatorChangeHistory({ source: "trail" }, { authData: W.operator })).sources,
    ).toContain("trail");
  });

  it("the flags history shows who has which preview (user layer) only to platform_config", async () => {
    await support.setUserFlag(
      {
        userId: W.coach.userID,
        idempotencyKey: idem(),
        key: "earlyAccess",
        value: true,
        reason: "Preview for one coach",
      },
      { authData: W.operator },
    );
    const withCfg = await support.operatorChangeHistory(
      { source: "flags", key: "earlyAccess" },
      { authData: W.operator },
    );
    expect(
      withCfg.entries.some((e) => e.layer === "user" && e.subjectUserId === W.coach.userID),
    ).toBe(true);
    const plain = await operatorWithCapabilities(["support"]);
    const without = await support.operatorChangeHistory(
      { source: "flags", key: "earlyAccess" },
      { authData: plain },
    );
    expect(without.entries.some((e) => e.layer === "user")).toBe(false);
    expect(JSON.stringify(without)).not.toContain(W.coach.userID);
  });

  it("every operator write is in the trail, filterable by key, academy and actor", async () => {
    const as = { authData: W.operator };
    await support.changeTenantPlan(
      { id: W.tenantId, idempotencyKey: idem(), reason: "Sales agreed the Pro plan", plan: "pro" },
      as,
    );
    const invite = await support.issueAcademyInvite(
      { email: `${testSlug("trl")}@example.test` },
      as,
    );
    await support.revokeAcademyInvite({ id: invite.invite.id }, as);

    const trail = (q: { key?: string; tenantId?: string; actorId?: string } = {}) =>
      support.operatorChangeHistory({ source: "trail", ...q }, as).then((r) => r.entries);
    const all = (await trail()).map((e) => e.action);
    for (const action of [
      "plan.changed",
      "academy_invite.issued",
      "academy_invite.revoked",
      "feature_flag.overridden",
      "feature_flag.user_overridden",
      "platform.status_changed",
      "release.policy_changed",
      "roster.changed",
    ])
      expect(all, action).toContain(action);

    // A user-layer flag line never names the account (roster holders read the trail).
    const userLines = (await trail()).filter((e) => e.action === "feature_flag.user_overridden");
    expect(userLines.length).toBeGreaterThan(0);
    expect(userLines.every((e) => !/usr_/.test(`${e.reason}${e.before}${e.after}`))).toBe(true);

    const plan = (await trail({ key: "plan", tenantId: W.tenantId }))[0]!;
    expect(plan).toMatchObject({
      action: "plan.changed",
      key: "plan",
      tenantId: W.tenantId,
      actorId: W.operator.userID,
      after: JSON.stringify("pro"),
      reason: "Sales agreed the Pro plan",
    });
    expect((await trail({ tenantId: W.tenantId })).every((e) => e.tenantId === W.tenantId)).toBe(
      true,
    );
    expect((await trail({ key: "roster" })).every((e) => e.action?.startsWith("roster."))).toBe(
      true,
    );
    expect(await trail({ actorId: W.owner.userID })).toEqual([]);
    expect((await trail({ key: "release.*" })).every((e) => e.key?.startsWith("release."))).toBe(
      true,
    );
  });

  it("keyMatches: exact, prefix, and no filter", () => {
    expect(keyMatches(undefined, null)).toBe(true);
    expect(keyMatches("roster", "roster")).toBe(true);
    expect(keyMatches("ros*", "roster")).toBe(true);
    expect(keyMatches("plan", "roster")).toBe(false);
    expect(keyMatches("plan", null)).toBe(false);
  });

  // --- 8. user-layer overrides ----------------------------------------------------------------

  it("a user-layer override: platform_config, a real account, an overridable key, trail and history", async () => {
    const as = { authData: W.operator };
    const user = W.coach.userID;
    const set = (key: string, value: boolean | null, userId = user) =>
      support.setUserFlag(
        { userId, idempotencyKey: idem(), key, value, reason: "Early access for one coach" },
        as,
      );
    expect(await set("earlyAccess", true)).toEqual({ key: "earlyAccess", value: true });
    expect((await support.operatorUserFlags({ userId: user }, as)).overrides).toMatchObject([
      { key: "earlyAccess", value: true },
    ]);
    // It is what the member's own flags now say, and only theirs.
    const flag = async (a: AuthData) =>
      (await config.capabilityFlag({ key: "earlyAccess" }, { authData: a })).on;
    expect(await flag(W.coach)).toBe(true);
    expect(await flag(W.admin)).toBe(false);

    expect(await outcome(set("studio", true))).toMatch(/^failed_precondition\//);
    expect(await outcome(set("earlyAccess", true, "usr_nope"))).toBe(
      "not_found/support_account_not_found",
    );
    const ghost = (
      await identity.createUser({
        email: `${testSlug("gone")}@example.test`,
        name: "Real Account",
        password: null,
        givenName: "Real",
        familyName: "Account",
      })
    ).userId.replace(/.$/, (c) => (c === "a" ? "b" : "a"));
    expect(await outcome(set("earlyAccess", true, ghost))).toBe(
      "not_found/support_account_not_found",
    );
    const supportOnly = await operatorWithCapabilities(["support"]);
    expect(
      await outcome(support.operatorUserFlags({ userId: user }, { authData: supportOnly })),
    ).toBe("not_found/support_not_found");

    const history = (
      await support.operatorChangeHistory({ source: "flags", key: "earlyAccess" }, as)
    ).entries.find((e) => e.layer === "user");
    expect(history).toMatchObject({ subjectUserId: user, tenantId: null, after: "true" });
    await set("earlyAccess", null);
    expect(await flag(W.coach)).toBe(false);
    expect((await support.operatorUserFlags({ userId: user }, as)).overrides).toEqual([]);
  });

  // --- 7. typed text flags (through the operator's endpoint) -----------------------------------

  it("a text flag that is really a value refuses a bad one with a field error", async () => {
    const as = { authData: W.operator };
    const set = (key: string, value: string | null) =>
      support.setGlobalFlag(
        { idempotencyKey: idem(), key, value, reason: "Typed flag values test" },
        as,
      );
    const field = async (p: Promise<unknown>) => {
      try {
        await p;
        return "ok";
      } catch (e) {
        const d = (e as { details?: { fields?: { field: string; message: string }[] } }).details;
        return `${errorCodeOf(d)}:${d?.fields?.find((f) => f.field === "value")?.message ?? ""}`;
      }
    };
    expect(await field(set("ai.anthropic.model", "gpt-4o"))).toMatch(
      /^config_flag_value_invalid:not a recognised id/,
    );
    expect(await field(set("ai.agent.turnTokenCap", "lots"))).toMatch(
      /^config_flag_value_invalid:enter a whole number from 1000 to 1000000/,
    );
    expect(await field(set("ai.agent.turnTokenCap", "999"))).toMatch(/^config_flag_value_invalid/);
    expect(
      await field(set("ai.webSearch.allowedDomains", "fifa.com, https://bad.example/x")),
    ).toMatch(/^config_flag_value_invalid:.*is not a plain domain/);
    // Nothing was stored for a refused value.
    const { flags } = await support.operatorFlags(as);
    for (const key of [
      "ai.anthropic.model",
      "ai.agent.turnTokenCap",
      "ai.webSearch.allowedDomains",
    ])
      expect(flags.find((f) => f.key === key)?.override ?? null, key).toBeNull();
    // A good value is stored, then removed again.
    expect(await field(set("ai.agent.turnTokenCap", "80000"))).toBe("ok");
    expect(await field(set("ai.agent.turnTokenCap", null))).toBe("ok");
  });
});
