import { request, type APIRequestContext } from "@playwright/test";
import { createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";

import { ApiClient, type ApiResponse } from "../support/api-client";
import { API_URL } from "../support/env";
import { expect, test } from "../support/fixtures";
import { confirmBody } from "#__tests__/support/one-time-link";
import { expectThat, list, rec, str, want, type Ctx } from "./foundation";

/*
 * ACA-2105: the path the owner takes to make a new academy (the acceptance-round test academy is
 * made this way on staging): an operator issues an academy invite
 * (`POST /support/operator/academy-invites`, services/platform/support/src/modules/support/actions/academy-invites.action.ts), then
 * the founder signs in with an emailed link and founds the academy with the code
 * (`POST /signup/academy`, services/platform/identity/tenancy/src/modules/tenancy/actions/signup.action.ts).
 *
 *   1  operator   a throwaway account made through the real sign-up, put on the roster
 *                 (`POST /dev/support/roster`, local only), TOTP enrolled, then signed in with
 *                 password + TOTP: a fresh second factor, as the invite's step-up needs.
 *   2  invite     refused to anonymous callers and to a demo owner (not an operator); a missing
 *                 address and a bad expiry are refused with their stable codes; the real invite
 *                 answers the code once, binds the address and makes the founder's account
 *                 (passwordless, unverified). The operator's list carries it, never its code.
 *   3  founder    the account the invite made exists (dev sign-in works) but cannot found an
 *                 academy before its address is verified; the emailed sign-in link (local outbox)
 *                 verifies it; with the code the academy is founded, the same Idempotency-Key
 *                 answers the same academy, and the founder is its owner.
 *   4  after      invite-only (staging, production): the invite is `redeemed` and the code is
 *                 refused a second time. Sign-up open (local, `envConfig().signupOpen`): the code
 *                 is not consumed, so the invite stays `open` and is revoked at the end.
 *
 * Local only (the roster, the outbox and `/dev/sign-in` are 404 elsewhere). The invite-only
 * redemption itself (one winner, bound address, given back when founding fails) has unit tests
 * that run the tenancy service invite-only (founding-offer-signup.test.ts, academy-invites tests).
 * Left behind on the disposable local database: the two throwaway accounts, the roster entry and
 * the founded academy (an academy's sole owner cannot delete their account).
 */
test.describe.configure({ mode: "serial" });

/** Better Auth checks the Origin against the trusted list and takes no idempotency key. */
const ORIGIN = "http://localhost:3000";
const AUTH = { idempotencyKey: false, headers: { Origin: ORIGIN } } as const;

const support = (endpoint: string, persona: string): Ctx => ({
  service: "support",
  endpoint,
  persona,
});
const tenancy = (endpoint: string, persona: string): Ctx => ({
  service: "tenancy",
  endpoint,
  persona,
});

/** An address of its own per run (`.test` never delivers). */
const address = (who: string): string =>
  `invite-e2e-${who}-${randomUUID().slice(0, 8)}@example.test`;
/** A test-net (RFC 2544) client address, so the local per-network sign-up allowance is not used up. */
const testNetIp = (): string => `198.18.${randomInt(256)}.${randomInt(1, 255)}`;

/** RFC 6238 code (SHA-1, 6 digits, 30 s — Better Auth's defaults) for a base32 secret. */
function totp(base32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of base32.replace(/=+$/, "").toUpperCase())
    bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30_000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

const tokenOf = (r: ApiResponse): string => r.headers["set-auth-token"] ?? str(rec(r.json).token);

/** The last verification / sign-in link the local outbox holds for `email` ("" when none). */
async function outboxUrl(c: ApiClient, email: string): Promise<string> {
  return str(rec(rec((await c.get("/dev/signup-outbox", { query: { email } })).json).entry).url);
}

/** ACA-2199: an emailed link is consumed only by the confirm POST (a GET shows its page). */
const confirmLink = (c: ApiClient, url: string): Promise<ApiResponse> =>
  c.post("/auth/links/confirm", confirmBody(url), AUTH);

const refusedLink = (r: ApiResponse): boolean =>
  r.status >= 400 || /error=/i.test(r.headers.location ?? "");

/** Everything the scenario opens, signed out and disposed when it ends (passed or not). */
class Opened {
  private readonly contexts: APIRequestContext[] = [];
  private readonly clients: ApiClient[] = [];

  async context(): Promise<APIRequestContext> {
    const ctx = await request.newContext({ baseURL: API_URL });
    this.contexts.push(ctx);
    return ctx;
  }

  client(ctx: APIRequestContext, label: string, token: string | null): ApiClient {
    const c = new ApiClient(ctx, label, token);
    if (token) this.clients.push(c);
    return c;
  }

  async close(): Promise<void> {
    for (const c of this.clients) await c.post("/auth/sign-out", {}, AUTH).catch(() => undefined);
    for (const ctx of this.contexts) await ctx.dispose().catch(() => undefined);
  }
}

/**
 * A rostered operator signed in with password + TOTP (a fresh second factor). The account is made
 * through the real sign-up and verified through the local outbox; it joins the roster before its
 * first authenticated call (identity caches the Operator Flag for a minute).
 */
async function operatorSession(opened: Opened): Promise<ApiClient> {
  const ctx = await opened.context();
  const raw = opened.client(ctx, "operator", null);
  const email = address("operator");
  const password = `Op-${randomBytes(18).toString("base64url")}`;
  const signedUp = await raw.post(
    "/signup/account",
    {
      email,
      password,
      firstName: "Olga",
      lastName: "Operator",
      locale: "en",
      callbackURL: `${ORIGIN}/verified`,
    },
    { headers: { "CF-Connecting-IP": testNetIp() } },
  );
  want(signedUp, "2xx", support("issueAcademyInvite", "operator"), "sign up the operator account");
  const link = await outboxUrl(raw, email);
  expect(link, "the operator's verification link is in the local outbox").not.toBe("");
  // Its own cookie jar: verifying signs the user in, and a request carrying that session would run
  // the auth handler and cache "not an operator" before the roster change below.
  const verifierCtx = await opened.context();
  const verified = await confirmLink(opened.client(verifierCtx, "verifier", null), link);
  expect(refusedLink(verified), "the operator's verification link is accepted").toBe(false);

  const devSession = rec((await raw.post("/dev/sign-in", { email })).json);
  // Signed out at the end with the rest (no call is made with it before the roster change).
  opened.client(ctx, "operator (dev)", str(devSession.token) || null);
  const userId = str(devSession.userId);
  expect(userId, "the operator account exists").toMatch(/^usr_/);
  want(
    await raw.post("/dev/support/roster", { userId }),
    "2xx",
    support("devAddOperator", "operator"),
    "put the operator on the roster",
  );

  const signIn = (): Promise<ApiResponse> =>
    raw.post("/auth/sign-in/email", { email, password }, AUTH);
  const first = await signIn();
  want(first, "2xx", support("issueAcademyInvite", "operator"), "password sign-in");
  const pw = opened.client(ctx, "operator (password)", tokenOf(first));
  const enable = rec(
    want(
      await pw.post("/auth/two-factor/enable", { password }, AUTH),
      "2xx",
      support("issueAcademyInvite", "operator"),
      "enable two-factor",
    ).json,
  );
  const secret = new URL(str(enable.totpURI)).searchParams.get("secret") ?? "";
  expect(secret, "a TOTP secret").not.toBe("");
  want(
    await pw.post("/auth/two-factor/verify-totp", { code: totp(secret) }, AUTH),
    "2xx",
    support("issueAcademyInvite", "operator"),
    "confirm the TOTP enrolment",
  );

  const challenge = await signIn();
  expect(rec(challenge.json).twoFactorRedirect, "password sign-in asks for the factor").toBe(true);
  const done = await raw.post("/auth/two-factor/verify-totp", { code: totp(secret) }, AUTH);
  want(done, "2xx", support("issueAcademyInvite", "operator"), "finish sign-in with TOTP");
  const op = opened.client(ctx, "operator (totp)", tokenOf(done));
  const session = rec((await op.get("/support/session")).json);
  expect(
    session.operator === true && session.operatorFactor === true,
    "the operator session has the Operator Flag and a second factor",
  ).toBe(true);
  return op;
}

test.describe("academy invite: operator issues, founder signs up (ACA-2105)", () => {
  test("an operator invites a founder, who signs in with the emailed link and founds the academy", async ({
    anon,
    as,
  }) => {
    test.setTimeout(180_000);
    const opened = new Opened();
    let op: ApiClient | null = null;
    let inviteId = "";
    try {
      // --- 1 the operator -----------------------------------------------------------------------
      op = await operatorSession(opened);
      const founderEmail = address("founder");
      const inviteBody = {
        email: founderEmail,
        note: "e2e: ACA-2105 founder invite",
        ttlDays: 1,
        language: "en",
      };

      // --- 2 the invite -------------------------------------------------------------------------
      want(
        await anon.post("/support/operator/academy-invites", inviteBody),
        401,
        support("issueAcademyInvite", "anon"),
        "anonymous invite",
      );
      want(
        await anon.get("/support/operator/academy-invites"),
        401,
        support("operatorAcademyInvites", "anon"),
        "anonymous invite list",
      );
      const owner = await as("owner");
      want(
        await owner.post("/support/operator/academy-invites", inviteBody),
        404,
        support("issueAcademyInvite", "owner"),
        "an academy owner is not an operator: the invite endpoint hides",
      );
      want(
        await owner.get("/support/operator/academy-invites"),
        404,
        support("operatorAcademyInvites", "owner"),
        "an academy owner is not an operator: the invite list hides",
      );

      const noEmail = want(
        await op.post("/support/operator/academy-invites", { ...inviteBody, email: "  " }),
        400,
        support("issueAcademyInvite", "operator"),
        "an invite without the founder's address",
      );
      expect(noEmail.errorCode).toBe("support_enter_founder_email_address_their_account");
      want(
        await op.post("/support/operator/academy-invites", { ...inviteBody, ttlDays: 0 }),
        400,
        support("issueAcademyInvite", "operator"),
        "an invite that expires in 0 days",
      );

      const issued = want(
        await op.post("/support/operator/academy-invites", inviteBody),
        "2xx",
        support("issueAcademyInvite", "operator"),
        "issue the academy invite",
      );
      const issuedBody = rec(issued.json);
      const invite = rec(issuedBody.invite);
      const code = str(issuedBody.code);
      inviteId = str(invite.id);
      expectThat(
        issued,
        inviteId !== "",
        support("issueAcademyInvite", "operator"),
        "an invite id",
      );
      expectThat(
        issued,
        code.length >= 24,
        support("issueAcademyInvite", "operator"),
        "the code is answered once, on issue",
      );
      expectThat(
        issued,
        invite.email === founderEmail &&
          invite.status === "open" &&
          invite.offer === null &&
          typeof issuedBody.emailSent === "boolean",
        support("issueAcademyInvite", "operator"),
        "the invite is open, bound to the founder's address, with no offer",
      );
      const days = (Date.parse(str(invite.expiresAt)) - Date.parse(str(invite.createdAt))) / 864e5;
      expectThat(
        issued,
        days > 0.99 && days < 1.01,
        support("issueAcademyInvite", "operator"),
        "ttlDays 1 expires a day after issue",
      );

      const listed = want(
        await op.get("/support/operator/academy-invites"),
        "2xx",
        support("operatorAcademyInvites", "operator"),
        "list the invites",
      );
      const row = rec(list(rec(listed.json).invites).find((i) => rec(i).id === inviteId));
      expectThat(
        listed,
        row.status === "open" && row.email === founderEmail,
        support("operatorAcademyInvites", "operator"),
        "the new invite is listed as open",
      );
      expectThat(
        listed,
        !listed.text.includes(code),
        support("operatorAcademyInvites", "operator"),
        "the list never carries a code",
        "isolation",
      );

      // --- 3 the founder ------------------------------------------------------------------------
      // The invite made the founder's account: it exists, but is not verified yet.
      const minted = await anon.post("/dev/sign-in", { email: founderEmail });
      const unverifiedToken = str(rec(minted.json).token);
      expect(unverifiedToken, "the invite made the founder's account").not.toBe("");
      const unverified = opened.client(
        await opened.context(),
        "founder (unverified)",
        unverifiedToken,
      );
      const slug = `e2e-inv-${randomUUID().slice(0, 8)}`;
      const academy = {
        name: `E2E Invited Academy ${slug.slice(-8)}`,
        sports: ["football"],
        country: "AE",
        language: "en",
        slug,
        inviteCode: code,
      };
      const early = want(
        await unverified.post("/signup/academy", academy, { headers: { Origin: ORIGIN } }),
        412,
        tenancy("createAcademy", "founder (unverified)"),
        "founding before the address is verified",
      );
      expect(early.errorCode).toBe("tenancy_verify_your_email_address_first");

      // The emailed sign-in link verifies the address and signs the founder in (a cookie session).
      const founder = opened.client(await opened.context(), "founder", null);
      want(
        await founder.post(
          "/auth/sign-in/magic-link",
          { email: founderEmail, callbackURL: `${ORIGIN}/sign-up?step=academy` },
          AUTH,
        ),
        200,
        { service: "identity", endpoint: "auth", persona: "founder" },
        "ask for a sign-in link",
      );
      const link = await outboxUrl(founder, founderEmail);
      expect(link, "the founder's sign-in link is in the local outbox").not.toBe("");
      const confirmed = await confirmLink(founder, link);
      expect(refusedLink(confirmed), "the founder's sign-in link is accepted").toBe(false);
      const signedIn = rec(rec((await founder.get("/auth/get-session", AUTH)).json).user);
      expect(signedIn.email, "the link signed the founder in").toBe(founderEmail);
      expect(signedIn.emailVerified, "the link verified the founder's address").toBe(true);

      const availability = want(
        await anon.get("/signup/slug-availability", { query: { slug } }),
        "2xx",
        tenancy("workspaceSlugAvailability", "anon"),
        "the academy address is free",
      );
      expect(rec(availability.json).available).toBe(true);

      const open = rec((await anon.get("/signup/availability")).json).open === true;
      const key = `e2e-found-${randomUUID()}`;
      const created = want(
        await founder.post("/signup/academy", academy, {
          idempotencyKey: key,
          headers: { Origin: ORIGIN, "CF-Connecting-IP": testNetIp() },
        }),
        "2xx",
        tenancy("createAcademy", "founder"),
        "found the academy with the invite code",
      );
      const made = rec(created.json);
      const tenantId = str(made.tenantId);
      expectThat(
        created,
        tenantId.startsWith("ten_") && made.slug === slug && made.name === academy.name,
        tenancy("createAcademy", "founder"),
        "the academy carries the founder's name and address",
      );
      expectThat(
        created,
        !!made.plan && typeof made.plan === "object",
        tenancy("createAcademy", "founder"),
        "the academy has a plan",
      );
      const again = want(
        await founder.post("/signup/academy", academy, {
          idempotencyKey: key,
          headers: { Origin: ORIGIN },
        }),
        "2xx",
        tenancy("createAcademy", "founder"),
        "the same Idempotency-Key again",
      );
      expectThat(
        again,
        rec(again.json).tenantId === tenantId,
        tenancy("createAcademy", "founder"),
        "a retry with the same key answers the same academy",
      );

      const me = rec((await founder.get("/identity/me")).json);
      const membership = list(me.memberships).find((m) => rec(rec(m).tenant).id === tenantId);
      expect(membership, "the founder is a member of the new academy").toBeTruthy();
      if (me.activeTenantId !== tenantId)
        want(
          await founder.post(
            "/identity/switch-tenant",
            { tenantId },
            { headers: { Origin: ORIGIN } },
          ),
          200,
          { service: "identity", endpoint: "switchTenant", persona: "founder" },
          "switch to the new academy",
        );
      const after = rec((await founder.get("/identity/me")).json);
      expect(after.activeTenantId, "the founder acts in the new academy").toBe(tenantId);
      expect(after.consoleRole, "the founder owns the new academy").toBe("owner");

      // --- 4 the invite afterwards --------------------------------------------------------------
      const later = want(
        await op.get("/support/operator/academy-invites"),
        "2xx",
        support("operatorAcademyInvites", "operator"),
        "list the invites after founding",
      );
      const status = rec(list(rec(later.json).invites).find((i) => rec(i).id === inviteId)).status;
      expectThat(
        later,
        status === (open ? "open" : "redeemed"),
        support("operatorAcademyInvites", "operator"),
        open
          ? "sign-up is open here: the code is not consumed and the invite stays open"
          : "invite-only: founding redeemed the invite",
      );
      if (!open) {
        const reuse = want(
          await founder.post(
            "/signup/academy",
            { ...academy, slug: `${slug}-2`, name: `${academy.name} 2` },
            { headers: { Origin: ORIGIN } },
          ),
          412,
          tenancy("createAcademy", "founder"),
          "the code a second time",
        );
        expect(reuse.errorCode).toBe("tenancy_invite_refused_message");
      }
    } finally {
      // An open invite is taken back (sign-up open: founding did not consume it).
      if (op && inviteId)
        await op.delete(`/support/operator/academy-invites/${inviteId}`).catch(() => undefined);
      await opened.close();
    }
  });
});
