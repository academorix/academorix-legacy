import { describe, expect, it } from "vitest";

import { apiFailure, AUTHORITIES, key, makeAuth, START } from "./auth-test-kit";

/*
 * AUTH, passkey registration: options for the browser, saving what it made, listing, removing.
 * Adding one is a security setting (a step-up is asked for), and the new passkey signs in.
 */

describe.each(AUTHORITIES)("passkey registration (%s)", (authorityId) => {
  async function register(t: ReturnType<typeof makeAuth>, name?: string) {
    const begun = await t.api.beginPasskeyRegistration();
    const credential = await t.api.demo!.simulateNewPasskey({
      state: begun.state,
      idempotencyKey: key(),
    });
    const saved = await t.api.finishPasskeyRegistration({
      state: begun.state,
      credential,
      name,
      idempotencyKey: key(),
    });
    return { begun, credential, saved };
  }

  it("lists the sample official's own passkey, then the one added", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("head_of_licensing");
    const before = await t.api.listMyPasskeys();
    expect(before).toHaveLength(1);
    expect(before[0]!.id).toBe(`pk_seed_${me.id}`);
    expect(before[0]!.lastUsedAt).toBeNull();
    const { begun, saved } = await register(t, "Work laptop");
    expect(begun.options.rp.id).toMatch(/\.example$/);
    expect(begun.options.user.id).toBe(me.id);
    expect(begun.options.attestation).toBe("none");
    expect(begun.options.authenticatorSelection.userVerification).toBe("required");
    // The one already held is not offered again.
    expect(begun.options.excludeCredentials.map((d) => d.id)).toEqual([`pk_seed_${me.id}`]);
    expect(saved.name).toBe("Work laptop");
    expect(Date.parse(saved.createdAt)).toBe(START);
    const after = await t.api.listMyPasskeys();
    expect(after.map((p) => p.id)).toContain(saved.id);
    // Another official sees none of it.
    await t.signInAs("chairman");
    expect((await t.api.listMyPasskeys()).map((p) => p.id)).not.toContain(saved.id);
  });

  it("signs in with the passkey that was added, and records when it was used", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const { saved } = await register(t);
    await t.api.signOut({ idempotencyKey: key() });
    const begun = await t.api.beginPasskeyAuthentication();
    if (begun.step !== "passkey") throw new Error("expected passkey");
    const assertion = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      credentialId: saved.id,
      idempotencyKey: key(),
    });
    expect(
      (await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion })).step,
    ).toBe("signed_in");
    // It signed in as the passkey's owner, whoever the authenticator was asked for.
    expect(
      (await t.api.listMyPasskeys()).find((p) => p.id === saved.id)!.lastUsedAt,
    ).not.toBeNull();
  });

  it("refuses a bad name, a credential for another challenge and a duplicate", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const begun = await t.api.beginPasskeyRegistration();
    const credential = await t.api.demo!.simulateNewPasskey({
      state: begun.state,
      idempotencyKey: key(),
    });
    for (const name of ["", "x".repeat(41)]) {
      const e = await apiFailure(() =>
        t.api.finishPasskeyRegistration({
          state: begun.state,
          credential,
          name,
          idempotencyKey: key(),
        }),
      );
      expect(e.code).toBe("invalid_argument");
      expect(e.details[0]!.field).toBe("name");
    }
    const forged = {
      ...credential,
      response: { ...credential.response, clientDataJSON: "fx:other" },
    };
    expect(
      (
        await apiFailure(() =>
          t.api.finishPasskeyRegistration({
            state: begun.state,
            credential: forged,
            idempotencyKey: key(),
          }),
        )
      ).details[0]!.field,
    ).toBe("credential");
    // A failed attempt leaves the state free: the corrected form goes through.
    await t.api.finishPasskeyRegistration({
      state: begun.state,
      credential,
      name: "Fixed",
      idempotencyKey: key(),
    });
    const again = await t.api.beginPasskeyRegistration();
    const second = await apiFailure(() =>
      t.api.finishPasskeyRegistration({
        state: again.state,
        credential,
        idempotencyKey: key(),
      }),
    );
    // The credential was made for the first challenge.
    expect(second.details[0]!.field).toBe("credential");
  });

  it("replays a finished registration on its key, and refuses another person's state", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    const begun = await t.api.beginPasskeyRegistration();
    const credential = await t.api.demo!.simulateNewPasskey({
      state: begun.state,
      idempotencyKey: key(),
    });
    const k = key();
    const first = await t.api.finishPasskeyRegistration({
      state: begun.state,
      credential,
      idempotencyKey: k,
    });
    expect(
      await t.api.finishPasskeyRegistration({ state: begun.state, credential, idempotencyKey: k }),
    ).toEqual(first);
    expect((await t.api.listMyPasskeys()).filter((p) => p.id === first.id)).toHaveLength(1);
    const b2 = await t.api.beginPasskeyRegistration();
    const c2 = await t.api.demo!.simulateNewPasskey({ state: b2.state, idempotencyKey: key() });
    await t.signInAs("chairman");
    const e = await apiFailure(() =>
      t.api.finishPasskeyRegistration({ state: b2.state, credential: c2, idempotencyKey: key() }),
    );
    expect(e.reason).toBe("state_expired");
  });

  it("asks for a step-up before adding or removing a passkey", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    await t.api.demo!.setDemoAuth({ stepUp: "stale", idempotencyKey: key() });
    const e = await apiFailure(() => t.api.beginPasskeyRegistration());
    expect(e.reason).toBe("reauth_required");
    expect(e.details[0]!.message).toBe("security_setting");
    const mine = await t.api.listMyPasskeys();
    expect(
      (
        await apiFailure(() =>
          t.api.removePasskey({ passkeyId: mine[0]!.id, idempotencyKey: key() }),
        )
      ).reason,
    ).toBe("reauth_required");
    const begun = await t.api.beginStepUp({ purpose: "security_setting" });
    const { secondFactorCode } = await t.api.demo!.getDemoAuthSamples();
    await t.api.completeStepUp({ state: begun.state, code: secondFactorCode });
    await register(t);
  });

  it("removes a passkey, answers not_found for anyone else's, and audits removing the last", async () => {
    const t = makeAuth(authorityId);
    const me = await t.signInAs("head_of_licensing");
    const { saved } = await register(t);
    const out = await t.api.removePasskey({ passkeyId: saved.id, idempotencyKey: key() });
    expect(out).toEqual({ passkeyId: saved.id });
    expect((await t.api.listMyPasskeys()).map((p) => p.id)).toEqual([`pk_seed_${me.id}`]);
    await t.signInAs("chairman");
    expect(
      (
        await apiFailure(() =>
          t.api.removePasskey({ passkeyId: `pk_seed_${me.id}`, idempotencyKey: key() }),
        )
      ).code,
    ).toBe("not_found");
    await t.signInAs("head_of_licensing");
    await t.api.removePasskey({ passkeyId: `pk_seed_${me.id}`, idempotencyKey: key() });
    expect(await t.api.listMyPasskeys()).toEqual([]);
    // Without a passkey the sign-in with the sample's own one fails.
    await t.api.signOut({ idempotencyKey: key() });
    const begun = await t.api.beginPasskeyAuthentication();
    if (begun.step !== "passkey") throw new Error("expected passkey");
    const assertion = await t.api.demo!.simulateAuthenticator({
      state: begun.state,
      officialId: me.id,
      idempotencyKey: key(),
    });
    expect(
      (await t.api.finishPasskeyAuthentication({ state: begun.state, credential: assertion })).step,
    ).toBe("passkey_failed");
    await t.signInAs("auditor");
    const log = await t.api.listAuditEntries({ kind: "sign_in", limit: 100 });
    const keys = log.items.map((e) => e.what.key);
    expect(keys).toContain("registered_passkey");
    expect(keys).toContain("removed_only_passkey");
  });

  it("limits an official to ten passkeys", async () => {
    const t = makeAuth(authorityId);
    await t.signInAs("head_of_licensing");
    for (let i = 0; i < 9; i += 1) await register(t, `Key ${i}`);
    expect(await t.api.listMyPasskeys()).toHaveLength(10);
    const begun = await t.api.beginPasskeyRegistration();
    const credential = await t.api.demo!.simulateNewPasskey({
      state: begun.state,
      idempotencyKey: key(),
    });
    expect(
      (
        await apiFailure(() =>
          t.api.finishPasskeyRegistration({
            state: begun.state,
            credential,
            idempotencyKey: key(),
          }),
        )
      ).reason,
    ).toBe("passkey_limit");
  });

  it("needs a session", async () => {
    const t = makeAuth(authorityId);
    expect((await apiFailure(() => t.api.beginPasskeyRegistration())).code).toBe("unauthenticated");
    expect((await apiFailure(() => t.api.listMyPasskeys())).code).toBe("unauthenticated");
  });
});
