import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, DAY, key, makeAuth, START } from "./auth-test-kit";
import type { AuthStep } from "./index";

/*
 * AUTH, invitations: what a link says (nothing personal beyond the address's domain), accepting
 * it (idempotent), the expired and used states, asking for a new one, and signing in with it.
 */

const step = <K extends AuthStep["step"]>(s: AuthStep, kind: K) => {
  expect(s.step).toBe(kind);
  return s as Extract<AuthStep, { step: K }>;
};

describe.each(AUTHORITIES)("invitations (%s)", (authorityId) => {
  async function samples(t: ReturnType<typeof makeAuth>) {
    return (await t.api.demo!.getDemoAuthSamples()).invitations;
  }

  it("says what an open invitation is for, naming no one", async () => {
    const t = makeAuth(authorityId);
    const { open } = await samples(t);
    const got = await t.api.getInvitation({ token: open });
    expect(got.state).toBe("open");
    if (got.state !== "open") throw new Error("unreachable");
    const v = got.invitation;
    expect(v.role).toBe("analyst");
    expect(v.allOfAuthority).toBe(true);
    expect(v.via).toBe("directory");
    expect(v.emailDomain).toMatch(/\.example$/);
    expect(v.accepted).toBe(false);
    expect(Date.parse(v.expiresAt)).toBeGreaterThan(START);
    expect(v.authority.shortName).toBeTruthy();
    // No address, no name of the invitee, no id of an official.
    expect(JSON.stringify(v)).not.toMatch(/@|"official"/);
  });

  it("lists the offices of an invitation that has a narrower reach", async () => {
    const t = makeAuth(authorityId);
    // The sample the demo's own invite flow makes: an inspector for one office.
    await t.signInAs("head_of_licensing");
    const profile = (await t.api.getSession()).profile;
    const office = profile.organisation.offices[0]!;
    const domain = (await t.api.getSignInContext()).authority.hosts.officials.replace(
      /^oversight\./,
      "",
    );
    const invited = await t.api.inviteOfficial({
      email: `new.person@${domain}`,
      role: "inspector",
      reach: office.id,
      extraRoles: [],
      idempotencyKey: key(),
    });
    expect(invited.official.id).toBeTruthy();
    const got = await t.api.getInvitation({ token: `invite-${invited.official.id}` });
    if (got.state !== "open") throw new Error("expected open");
    expect(got.invitation.allOfAuthority).toBe(false);
    expect(got.invitation.offices.map((o) => o.id)).toEqual([office.id]);
    expect(got.invitation.role).toBe("inspector");
  });

  it("answers not_found for a token nobody made, and states for expired and used ones", async () => {
    const t = makeAuth(authorityId);
    const { expired, used } = await samples(t);
    expect((await apiFailure(() => t.api.getInvitation({ token: "nope" }))).code).toBe("not_found");
    const e = await t.api.getInvitation({ token: expired });
    expect(e.state).toBe("expired");
    if (e.state !== "expired") throw new Error("unreachable");
    expect(Date.parse(e.expiredOn)).toBeLessThan(START);
    expect(e.authority.shortName).toBeTruthy();
    expect(await t.api.getInvitation({ token: used })).toEqual({ state: "used" });
  });

  it("accepting a colleague's invitation starts the authority's sign-in, then signs in", async () => {
    const t = makeAuth(authorityId);
    const { open } = await samples(t);
    const k = key();
    const first = step(
      await t.api.acceptInvitation({ token: open, idempotencyKey: k }),
      "redirect",
    );
    expect(first.url).toMatch(/^https:\/\/sso\./);
    // Idempotent: the same key answers the same step.
    expect(await t.api.acceptInvitation({ token: open, idempotencyKey: k })).toEqual(first);
    // A new key accepts again without harm and starts a fresh sign-in.
    const again = step(
      await t.api.acceptInvitation({ token: open, idempotencyKey: key() }),
      "redirect",
    );
    expect(again.state).not.toBe(first.state);
    const got = await t.api.getInvitation({ token: open });
    if (got.state !== "open") throw new Error("expected open");
    expect(got.invitation.accepted).toBe(true);

    const back = await t.api.demo!.answerAsIdentityProvider({
      state: first.state,
      idempotencyKey: key(),
    });
    step(await t.api.completeSignIn(back), "signed_in");
    const session = await t.api.getSession();
    expect(session.official.role).toBe("analyst");
    // Signing in with an invitation is the authority's single sign-on, never a method of its own.
    expect(session.auth.method).toBe("sso");
    // It was used: the link says so now, and accepting it again says so.
    expect(await t.api.getInvitation({ token: open })).toEqual({ state: "used" });
    expect((await t.api.acceptInvitation({ token: open, idempotencyKey: key() })).step).toBe(
      "invitation_used",
    );
  });

  it("accepting an outside reviewer's invitation sends a code to their address", async () => {
    const t = makeAuth(authorityId);
    const { outside } = await samples(t);
    const got = await t.api.getInvitation({ token: outside });
    if (got.state !== "open") throw new Error("expected open");
    expect(got.invitation.via).toBe("email_code");
    expect(got.invitation.emailDomain).toBe("partner.example");
    const asked = step(
      await t.api.acceptInvitation({ token: outside, idempotencyKey: key() }),
      "code",
    );
    expect(asked.sentTo).toBe("r•••@partner.example");
    const { emailedCode } = await t.api.demo!.getDemoAuthSamples();
    // The code only enrols a passkey: no session, and the invitation is used up.
    step(await t.api.completeSignIn({ state: asked.state, code: emailedCode }), "passkey_enrolled");
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
    expect(await t.api.getInvitation({ token: outside })).toEqual({ state: "used" });
    // The way in is the passkey.
    const begun = step(await t.api.beginPasskeyAuthentication({}), "passkey");
    const assertion = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      officialId: (await t.api.demo!.listDemoOfficials()).find((o) => o.role === "auditor")!.id,
      idempotencyKey: key(),
    });
    step(
      await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion }),
      "signed_in",
    );
    const session = await t.api.getSession();
    expect(session.official.role).toBe("auditor");
    expect(session.auth.method).toBe("passkey");
  });

  it("answers invitation_expired and invitation_used as steps, never as errors", async () => {
    const t = makeAuth(authorityId);
    const { expired, used } = await samples(t);
    const e = step(
      await t.api.acceptInvitation({ token: expired, idempotencyKey: key() }),
      "invitation_expired",
    );
    expect(e.authority.shortName).toBeTruthy();
    expect((await t.api.acceptInvitation({ token: used, idempotencyKey: key() })).step).toBe(
      "invitation_used",
    );
    expect((await apiFailure(() => t.api.getSession())).code).toBe("unauthenticated");
  });

  it("signs in with an accepted invitation through beginSignIn, and not before it is accepted", async () => {
    const t = makeAuth(authorityId);
    const { open } = await samples(t);
    const e = await apiFailure(() => t.api.beginSignIn({ method: "sso", invitation: open }));
    expect(e.code).toBe("failed_precondition");
    expect(e.reason).toBe("invitation_not_accepted");
    await t.api.acceptInvitation({ token: open, idempotencyKey: key() });
    expect((await t.api.beginSignIn({ method: "sso", invitation: open })).step).toBe("redirect");
  });

  it("asks the inviter for a new link: only for an expired one, once", async () => {
    const t = makeAuth(authorityId);
    const { open, expired, used } = await samples(t);
    const k = key();
    const asked = await t.api.requestNewInvitation({ token: expired, idempotencyKey: k });
    expect(Date.parse(asked.requestedAt)).toBe(START);
    expect(await t.api.requestNewInvitation({ token: expired, idempotencyKey: k })).toEqual(asked);
    t.advance(DAY);
    expect(
      (
        await apiFailure(() =>
          t.api.requestNewInvitation({ token: expired, idempotencyKey: key() }),
        )
      ).reason,
    ).toBe("already_requested");
    expect(
      (await apiFailure(() => t.api.requestNewInvitation({ token: open, idempotencyKey: key() })))
        .reason,
    ).toBe("invitation_open");
    expect(
      (await apiFailure(() => t.api.requestNewInvitation({ token: used, idempotencyKey: key() })))
        .reason,
    ).toBe("invitation_used");
    expect(
      (await apiFailure(() => t.api.requestNewInvitation({ token: "nope", idempotencyKey: key() })))
        .code,
    ).toBe("not_found");
  });

  it("forgets acceptances and requests with the demo's reset", async () => {
    const t = makeAuth(authorityId);
    const { open, expired } = await samples(t);
    await t.api.acceptInvitation({ token: open, idempotencyKey: key() });
    await t.api.requestNewInvitation({ token: expired, idempotencyKey: key() });
    await t.api.demo!.resetDemoData({ idempotencyKey: key() });
    const got = await t.api.getInvitation({ token: open });
    if (got.state !== "open") throw new Error("expected open");
    expect(got.invitation.accepted).toBe(false);
    await t.api.requestNewInvitation({ token: expired, idempotencyKey: key() });
  });
});
