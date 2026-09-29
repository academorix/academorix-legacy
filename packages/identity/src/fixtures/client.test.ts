import { createFixtureClient } from "@academorix/api/fixtures";
import { describe, expect, it } from "vitest";

import { memoryTokenStore } from "../core/client";
import { isIdentityError } from "../core/errors";
import { routeLookup } from "../core/policy";
import { FIXTURE_TOTP_CODE, createFixtureIdentityClient, createMagicLinkOutbox } from "./client";

const NOW = new Date("2026-09-23T13:00:00");

function setup(surface: "console" | "mobile" = "console") {
  const api = createFixtureClient({ latencyMs: 0, now: NOW });
  const tokenStore = memoryTokenStore();
  const outbox = createMagicLinkOutbox();
  const identity = createFixtureIdentityClient({ api }, { surface, tokenStore, outbox });
  return { api, identity, tokenStore, outbox };
}

/** A `toSatisfy` predicate: the rejection is an identity error with this code. */
const identityError = (code: Parameters<typeof isIdentityError>[1]) => (e: unknown) =>
  isIdentityError(e, code);

describe("fixture lookup (console)", () => {
  it("owner with two workspaces → picker; the hint skips it", async () => {
    const { identity } = setup();
    const r = await identity.lookup("  Reem@Elite.Academy ");
    expect(r.email).toBe("reem@elite.academy");
    expect(r.audience).toBe("console");
    expect(r.workspaces.map((w) => [w.slug, w.role, w.available])).toEqual([
      ["elite", "owner", true],
      ["coastal", "admin", false],
    ]);
    expect(routeLookup(r, { surface: "console" }).next).toBe("workspace");
    expect(routeLookup(r, { surface: "console", hint: "elite" }).next).toBe("method");
  });

  it("front desk with one workspace → straight to the method", async () => {
    const { identity } = setup();
    const r = await identity.lookup("hessa@elite.academy");
    expect(routeLookup(r, { surface: "console" })).toMatchObject({
      next: "method",
      workspace: { slug: "elite", role: "front_desk" },
    });
  });

  it("a parent is told to use the app; an unknown email is not found", async () => {
    const { identity } = setup();
    expect(
      routeLookup(await identity.lookup("sara@elite.academy"), { surface: "console" }),
    ).toEqual({
      next: "app_only",
      firstName: "Sara",
    });
    const unknown = await identity.lookup("nobody@example.com");
    expect(unknown.methods.length).toBeGreaterThan(0); // same shape either way
    expect(routeLookup(unknown, { surface: "console" }).next).toBe("not_found");
  });
});

describe("fixture sign-in", () => {
  it("password signs in, stores the token and hands it to the data client", async () => {
    const { api, identity, tokenStore } = setup();
    const o = await identity.signInPassword({ email: "reem@elite.academy", password: "x" });
    expect(o.status).toBe("signed_in");
    if (o.status !== "signed_in") return;
    expect(o.session.activeTenantId).toBe("ten_elite");
    expect(o.session.method).toBe("bearer");
    expect(await tokenStore.get()).toBe(o.session.token);
    expect((await api.me()).user.email).toBe("reem@elite.academy");
  });

  it("empty password and unknown accounts are invalid_credentials", async () => {
    const { identity } = setup();
    await expect(
      identity.signInPassword({ email: "reem@elite.academy", password: "" }),
    ).rejects.toSatisfy(identityError("invalid_credentials"));
    await expect(identity.signInPassword({ email: "nobody@x.y", password: "x" })).rejects.toSatisfy(
      identityError("invalid_credentials"),
    );
  });

  it("passkey needs the email in the demo; social is unavailable", async () => {
    const { identity } = setup();
    await expect(identity.signInPasskey()).rejects.toSatisfy(identityError("method_unavailable"));
    expect((await identity.signInPasskey({ email: "hessa@elite.academy" })).status).toBe(
      "signed_in",
    );
    await expect(identity.signInSocial({ provider: "google", callbackURL: "/" })).rejects.toSatisfy(
      identityError("method_unavailable"),
    );
  });

  it("magic link: delivered to the outbox, single use", async () => {
    const { identity, outbox } = setup();
    await identity.requestMagicLink({ email: "nobody@x.y", callbackURL: "/" });
    expect(outbox.take("nobody@x.y")).toBeNull(); // no link, same answer
    await identity.requestMagicLink({ email: "reem@elite.academy", callbackURL: "/" });
    const token = outbox.take("reem@elite.academy")!;
    expect(token).toBeTruthy();
    expect((await identity.verifyMagicLink({ token })).status).toBe("signed_in");
    await expect(identity.verifyMagicLink({ token })).rejects.toSatisfy(
      identityError("link_expired"),
    );
  });

  it("2FA: enrolled accounts get a challenge; totp and a backup code (once) pass", async () => {
    const { identity } = setup();
    await identity.signInDemo("reem@elite.academy");
    const { backupCodes, totpURI } = await identity.enrollTwoFactor({ password: "x" });
    expect(totpURI).toMatch(/^otpauth:\/\/totp\//);
    await identity.signOut();

    const o = await identity.signInPassword({ email: "reem@elite.academy", password: "x" });
    expect(o).toEqual({ status: "two_factor_required", factors: ["totp", "backup_code"] });
    await expect(identity.verify2FA({ factor: "totp", code: "000000" })).rejects.toSatisfy(
      identityError("invalid_code"),
    );
    expect((await identity.verify2FA({ factor: "totp", code: FIXTURE_TOTP_CODE })).status).toBe(
      "signed_in",
    );
    await identity.signOut();

    await identity.signInPassword({ email: "reem@elite.academy", password: "x" });
    const code = backupCodes[0]!;
    expect((await identity.verify2FA({ factor: "backup_code", code })).status).toBe("signed_in");
    await identity.signOut();
    await identity.signInPassword({ email: "reem@elite.academy", password: "x" });
    await expect(identity.verify2FA({ factor: "backup_code", code })).rejects.toSatisfy(
      identityError("invalid_code"),
    );
  });

  it("verify2FA without a pending sign-in is unauthenticated", async () => {
    const { identity } = setup();
    await expect(identity.verify2FA({ factor: "totp", code: FIXTURE_TOTP_CODE })).rejects.toSatisfy(
      identityError("unauthenticated"),
    );
  });
});

describe("fixture session", () => {
  it("restores from the token store and clears a stale token", async () => {
    const { identity, tokenStore } = setup("mobile");
    expect(await identity.session()).toBeNull();
    const o = await identity.signInDemo("sara@elite.academy");
    if (o.status !== "signed_in") throw new Error("expected sign-in");

    // A fresh client over the same store (an app relaunch) restores the session.
    const api2 = createFixtureClient({ latencyMs: 0, now: NOW });
    const again = createFixtureIdentityClient({ api: api2 }, { surface: "mobile", tokenStore });
    expect((await again.session())?.userId).toBe(o.session.userId);

    await tokenStore.set("demo.usr_nope");
    const stale = createFixtureIdentityClient({ api: api2 }, { surface: "mobile", tokenStore });
    expect(await stale.session()).toBeNull();
    expect(await tokenStore.get()).toBeNull();
  });

  it("sign-out clears the store and the data client", async () => {
    const { api, identity, tokenStore } = setup();
    await identity.signInDemo("hessa@elite.academy");
    await identity.signOut();
    expect(await tokenStore.get()).toBeNull();
    expect(await identity.session()).toBeNull();
    await expect(api.me()).rejects.toBeTruthy();
  });

  it("switchTenant is membership-checked", async () => {
    const { identity } = setup();
    await expect(identity.switchTenant("ten_ace")).rejects.toSatisfy(
      identityError("unauthenticated"),
    );
    await identity.signInDemo("reem@elite.academy");
    expect((await identity.switchTenant("ten_ace")).activeTenantId).toBe("ten_ace");
    expect((await identity.switchTenant("ten_elite")).activeTenantId).toBe("ten_elite");
    await expect(identity.switchTenant("ten_unknown")).rejects.toSatisfy(
      identityError("not_a_member"),
    );
  });

  it("sessions and passkeys", async () => {
    const { identity } = setup();
    await identity.signInDemo("reem@elite.academy");
    const [s] = await identity.listSessions();
    expect(s?.current).toBe(true);
    const pk = await identity.registerPasskey({ name: "MacBook" });
    expect((await identity.listPasskeys()).map((p) => p.name)).toEqual(["MacBook"]);
    await identity.removePasskey(pk.id);
    expect(await identity.listPasskeys()).toEqual([]);
    await identity.revokeSession(s!.sessionId);
    expect(await identity.session()).toBeNull();
  });
});

describe("fixture lookup (mobile)", () => {
  it("app accounts see their academy; console-only staff are flagged", async () => {
    const { identity } = setup("mobile");
    const sara = await identity.lookup("sara@elite.academy");
    expect(sara.audience).toBe("app");
    expect(sara.workspaces.map((w) => w.slug)).toEqual(["elite"]);
    const reem = await identity.lookup("reem@elite.academy");
    expect(reem.audience).toBe("console");
    expect(routeLookup(reem, { surface: "mobile" }).next).toBe("not_found");
  });
});
