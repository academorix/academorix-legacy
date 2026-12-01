import { randomBytes } from "node:crypto";

import { fromPublicId } from "@academorix/db";
import { errorCodeOf } from "@academorix/domain";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";
import { identity, notifications } from "~encore/clients";

import { idem, testSlug } from "../../../../../../platform/service-kit/testing";
import { auditRecorded } from "../../../../../../platform/audit/src/infra/topics";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { emailUnlockKey } from "../actions/email-unlock";
import { linkIdHash, signWasntMeToken } from "../actions/email-unlock-rule";
import { devOutboxEntry } from "../services/mailer.service";
import { devStepUpCode, emailStepUpGate } from "../../step_up/actions/step-up.action";

/*
 * ACA-2901 f4: the email-unlock notice and its "This wasn't me" link, behind the flag
 * identity.emailStepUpForEnrolled. Encore suite: written, run on the test track (no Encore suites
 * on box 1). The flag is switched in this process by replacing `emailStepUpGate.read`; the audit
 * topic and the inbox call are spied, so no academy is needed.
 */

// A throwaway credential minted per run — never a fixed value in a file.
const password = randomBytes(18).toString("base64url");
const TENANT = "ten_wasntmetest";

const stable = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return errorCodeOf((e as { details?: unknown }).details) ?? String(e);
  }
};

/** A verified member with a password, signed in `sessions` times, with a passkey (or none). */
async function member(tag: string, opts: { passkey: boolean; sessions?: number }) {
  const email = `${testSlug(tag)}@example.test`;
  const u = await identity.createUser({
    email,
    name: "Reem Owner",
    password,
    givenName: "Reem",
    familyName: "Owner",
  });
  const uid = fromPublicId("user", u.userId);
  await db.exec`UPDATE "user" SET "emailVerified" = true WHERE id = ${uid}`;
  if (opts.passkey)
    await db.exec`INSERT INTO "passkey" (id, "publicKey", "userId", "credentialID", counter, "deviceType", "backedUp")
      VALUES (${`pk-${uid}`}, ${"test-public-key"}, ${uid}, ${`cred-${uid}`}, 0, 'singleDevice', false)`;
  const tokens: string[] = [];
  for (let i = 0; i < (opts.sessions ?? 1); i++)
    tokens.push((await getAuth().api.signInEmail({ body: { email, password } })).token);
  return { email, userId: u.userId, uid, tokens };
}

const authOf = (token: string) => resolveAuth({ authorization: `Bearer ${token}` });
const sessionsOf = async (uid: string) =>
  (
    await db.queryRow<{
      n: number;
    }>`SELECT count(*)::int AS n FROM "session" WHERE "userId" = ${uid}`
  )?.n ?? 0;

/**
 * Confirm a session with the emailed code, as the lock screen (locked) or a step-up would. Returns the
 * session's token from then on: a step-up gives the proved session a new one (ACA-2769, flag
 * `identity.sessionRotation`) and the old one is refused at once, so callers keep using the answer.
 */
async function emailConfirm(
  userId: string,
  token: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const a = { ...(await authOf(token)), tenantID: TENANT, ...extra } as Awaited<
    ReturnType<typeof authOf>
  >;
  await identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a });
  const code = devStepUpCode(userId) ?? "";
  expect(code).toMatch(/^\d{6}$/);
  const proved = await identity.stepUp({ idempotencyKey: idem(), code }, { authData: a });
  return proved.sessionToken ?? token;
}

/** The "This wasn't me" token of the last notice mailed to `email`. */
function linkTokenOf(email: string): string {
  const entry = devOutboxEntry(email);
  expect(entry?.kind).toBe("email_unlock");
  const url = new URL(entry!.url);
  expect(url.pathname).toBe("/security/wasnt-me");
  return new URLSearchParams(url.hash.slice(1)).get("token") ?? "";
}

const readFlag = emailStepUpGate.read;
let audits: MockInstance<typeof auditRecorded.publish>;
let inbox: MockInstance<typeof notifications.emitIntents>;

beforeAll(() => {
  emailStepUpGate.read = async () => true;
});
afterAll(() => {
  emailStepUpGate.read = readFlag;
});
afterEach(() => {
  vi.restoreAllMocks();
  emailStepUpGate.read = async () => true;
});

const spyAll = () => {
  audits = vi.spyOn(auditRecorded, "publish").mockResolvedValue("msg" as never);
  inbox = vi
    .spyOn(notifications, "emitIntents")
    .mockResolvedValue({ delivered: 1, duplicates: 0 } as never);
};
const auditLines = (): Record<string, unknown>[] =>
  audits.mock.calls.map((c) => c[0] as unknown as Record<string, unknown>);
const auditActions = (): string[] => auditLines().map((l) => String(l.action));

describe("an email unlock by a member with a passkey (flag on)", () => {
  it("writes an audit line per unlock: the actor, email_code, the surface, hashed IP / UA", async () => {
    spyAll();
    const m = await member("wm-audit", { passkey: true });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, { sessionLocked: true });
    const line = auditLines().find((l) => l.action === "step_up.email_code_used");
    expect(line).toBeDefined();
    expect(line!.tenantId).toBe(TENANT);
    expect((line!.actor as { userId: string }).userId).toBe(m.userId);
    expect(line!.changes).toEqual([
      { field: "factor", after: "email_code", class: "internal" },
      { field: "surface", after: "idle_lock", class: "internal" },
    ]);
    // Hashed or absent, never a raw value.
    expect("ipHash" in line! && "uaHash" in line!).toBe(true);
    for (const h of [line!.ipHash, line!.uaHash])
      expect(h === null || /^[0-9a-f]{32}$/.test(String(h)), String(h)).toBe(true);
    const events = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
       WHERE action = 'step_up.email_code_used' AND actor_id = ${m.userId}`;
    expect(events?.n).toBe(1);

    // A second unlock is a second line.
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    expect(auditActions().filter((x) => x === "step_up.email_code_used")).toHaveLength(2);
  });

  it("sends the member the notice by email and in the inbox, with the This wasn't me link", async () => {
    spyAll();
    const m = await member("wm-notice", { passkey: true });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    expect(linkTokenOf(m.email)).toMatch(/^wm1\./);
    expect(inbox).toHaveBeenCalledTimes(1);
    const intent = (inbox.mock.calls[0]![0] as unknown as { intents: Record<string, unknown>[] })
      .intents[0]!;
    expect(intent).toMatchObject({
      category: "account",
      kind: "email_unlock",
      recipientUserId: m.userId,
      athleteId: null,
      channels: ["in_app"],
      title: "Your console was unlocked with an email code",
    });
    expect((intent.data as { surface: string; link: string }).surface).toBe("step_up");
    expect((intent.data as { link: string }).link).toMatch(/^\/security\/wasnt-me#token=wm1\./);
    // Nothing personal beyond the member's own account: no name, child or address in the words.
    expect(`${intent.title} ${intent.body}`).not.toMatch(/Reem|@|athlete/i);
  });

  it("a member with no passkey and no app gets no notice (the code is their factor)", async () => {
    spyAll();
    const m = await member("wm-none", { passkey: false });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    expect(auditActions()).not.toContain("step_up.email_code_used");
    expect(inbox).not.toHaveBeenCalled();
    expect(devOutboxEntry(m.email)?.kind ?? null).not.toBe("email_unlock");
  });
});

describe("POST /identity/me/wasnt-me", () => {
  it("after a sign-in or step-up check, ends every session of the member", async () => {
    spyAll();
    const m = await member("wm-end", { passkey: true, sessions: 3 });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, { sessionLocked: true });
    const token = linkTokenOf(m.email);
    expect(await sessionsOf(m.uid)).toBe(3);

    // Session 2 has proved no factor: the check comes first ("Confirm it's you").
    const fresh = await authOf(m.tokens[1]!);
    expect(
      await stable(identity.wasntMe({ idempotencyKey: idem(), token }, { authData: fresh })),
    ).toBe("step_up_required");
    expect(await sessionsOf(m.uid)).toBe(3);

    m.tokens[1] = await emailConfirm(m.userId, m.tokens[1]!, {});
    const confirmed = await authOf(m.tokens[1]!);
    const out = await identity.wasntMe({ idempotencyKey: idem(), token }, { authData: confirmed });
    expect(out.sessionsEnded).toBe(3);
    expect(await sessionsOf(m.uid)).toBe(0);
    for (const t of m.tokens) await expect(authOf(t)).rejects.toBeDefined();
    expect(auditActions()).toContain("session.ended_everywhere");
    const revoked = await db.queryRow<{ n: number }>`
      SELECT count(*)::int AS n FROM security_events
       WHERE action = 'session.revoked' AND actor_id = ${m.userId} AND details->>'via' = 'wasnt_me'`;
    expect(revoked?.n).toBe(1);
  });

  it("is single use", async () => {
    spyAll();
    const m = await member("wm-once", { passkey: true, sessions: 1 });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    const token = linkTokenOf(m.email);
    await identity.wasntMe(
      { idempotencyKey: idem(), token },
      { authData: await authOf(m.tokens[0]!) },
    );
    // Signed in again, confirmed again (that confirmation mails a new link; the old one is spent).
    let again = (await getAuth().api.signInEmail({ body: { email: m.email, password } })).token;
    again = await emailConfirm(m.userId, again, {});
    expect(
      await stable(
        identity.wasntMe({ idempotencyKey: idem(), token }, { authData: await authOf(again) }),
      ),
    ).toBe("identity_wasnt_me_link_used");
    expect(await sessionsOf(m.uid)).toBe(1);
  });

  it("expires: an out-of-date token, or a row past its expiry, ends nothing", async () => {
    spyAll();
    const m = await member("wm-exp", { passkey: true, sessions: 2 });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    const a = await authOf(m.tokens[0]!);
    const linkId = randomBytes(32).toString("base64url");
    const past = Math.floor(Date.now() / 1000) - 60;
    const stale = signWasntMeToken({ linkId, userId: m.userId, expiresAt: past }, emailUnlockKey());
    expect(
      await stable(identity.wasntMe({ idempotencyKey: idem(), token: stale }, { authData: a })),
    ).toBe("identity_wasnt_me_link_expired");
    // A token still in date whose row has expired (the row decides).
    const future = Math.floor(Date.now() / 1000) + 3600;
    await db.exec`INSERT INTO wasnt_me_links (id, user_id, surface, expires_at)
      VALUES (${linkIdHash(linkId)}, ${m.uid}, 'step_up', now() - interval '1 minute')`;
    const rowStale = signWasntMeToken(
      { linkId, userId: m.userId, expiresAt: future },
      emailUnlockKey(),
    );
    expect(
      await stable(identity.wasntMe({ idempotencyKey: idem(), token: rowStale }, { authData: a })),
    ).toBe("identity_wasnt_me_link_expired");
    expect(await sessionsOf(m.uid)).toBe(2);
  });

  it("another member (in another academy or this one) is never affected", async () => {
    spyAll();
    const a = await member("wm-a", { passkey: true, sessions: 1 });
    const b = await member("wm-b", { passkey: true, sessions: 2 });
    a.tokens[0] = await emailConfirm(a.userId, a.tokens[0]!, {});
    const token = linkTokenOf(a.email);
    // B, confirmed and in another academy, presents A's link: it reads as a broken link.
    b.tokens[0] = await emailConfirm(b.userId, b.tokens[0]!, { tenantID: "ten_wasntmeother" });
    const bAuth = { ...(await authOf(b.tokens[0]!)), tenantID: "ten_wasntmeother" };
    expect(
      await stable(identity.wasntMe({ idempotencyKey: idem(), token }, { authData: bAuth })),
    ).toBe("identity_wasnt_me_link_invalid");
    expect(await sessionsOf(a.uid)).toBe(1);
    // A uses it: only A's sessions end.
    await identity.wasntMe(
      { idempotencyKey: idem(), token },
      { authData: await authOf(a.tokens[0]!) },
    );
    expect(await sessionsOf(a.uid)).toBe(0);
    expect(await sessionsOf(b.uid)).toBe(2);
  });

  it("is refused inside a support session", async () => {
    spyAll();
    const m = await member("wm-support", { passkey: true });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    const token = linkTokenOf(m.email);
    const actingFor = {
      operatorUserID: "usr_op",
      operatorName: "Operator",
      grantID: "sag_x",
      grantScope: "account",
      sessionID: "ims_x",
      special: false,
      expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
    };
    expect(
      await stable(
        identity.wasntMe(
          { idempotencyKey: idem(), token },
          { authData: { ...(await authOf(m.tokens[0]!)), actingFor } },
        ),
      ),
    ).toBe("identity_not_available_in_support_session");
    expect(await sessionsOf(m.uid)).toBe(1);
  });
});

describe("flag identity.emailStepUpForEnrolled off (production)", () => {
  it("nothing runs: no notice, no audit line, and a link minted earlier ends nothing", async () => {
    spyAll();
    const m = await member("wm-off", { passkey: true, sessions: 1 });
    m.tokens[0] = await emailConfirm(m.userId, m.tokens[0]!, {});
    const token = linkTokenOf(m.email);
    audits.mockClear();
    inbox.mockClear();

    emailStepUpGate.read = async () => false;
    // A member with no factor still confirms by email, and is told nothing (no notice exists).
    const plain = await member("wm-off-plain", { passkey: false });
    plain.tokens[0] = await emailConfirm(plain.userId, plain.tokens[0]!, {});
    // The member with a passkey cannot use the emailed code at all with the flag off.
    const a = { ...(await authOf(m.tokens[0]!)), tenantID: TENANT };
    expect(await stable(identity.sendStepUpCode({ idempotencyKey: idem() }, { authData: a }))).toBe(
      "identity_step_up_code_not_for_enrolled",
    );
    expect(auditActions()).not.toContain("step_up.email_code_used");
    expect(inbox).not.toHaveBeenCalled();
    expect(await stable(identity.wasntMe({ idempotencyKey: idem(), token }, { authData: a }))).toBe(
      "identity_wasnt_me_link_invalid",
    );
    expect(await sessionsOf(m.uid)).toBe(1);
  });
});
