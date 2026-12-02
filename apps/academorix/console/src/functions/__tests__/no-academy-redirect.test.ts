import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { beforeEach, describe, it } from "node:test";

/*
 * ACA-3091 (Oversight go-live), follow-up to the sign-in landing:
 *
 *   1. The dashboard's "no academy" redirect skipped a staff invitee but not an official on their way
 *      to the Oversight invitation: a tab holding the invitation's flag that landed on any page other
 *      than the sign-in host's own was sent to sign-up's "create your academy". It now goes back to
 *      the invitation; a staff invite and everyone else are unchanged.
 *   2. A family member's code sign-in on the console gets the app-only words again. The page passed
 *      `pendingInvite() !== null` (always true, `pendingInvite()` is a boolean), so the app-only answer
 *      could never be given; it now passes `signInContinues()`, false in a tab where nothing waits.
 */

const store = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
// The staff invite's flag clears an old cross-tab copy first (invite-flow.function.ts).
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

const { AUTHORITY_INVITE_PATH, authorityInvitePending, rememberAuthorityInvite } =
  await import("../authority-invite");
const { pendingInvite, rememberInvite } = await import("../invite-flow.function");
const { FINISH_SIGN_UP_PATH, noAcademyRedirect, signInContinues } =
  await import("../sign-in-landing.function");
const { afterCodeSignIn } = await import("../../components/auth/sign-in/model");
const { holdsConsoleSession } = await import("../session-status.function");

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

/** The dashboard's redirect as the provider calls it, with this tab's real flags. */
const redirect = (o: { ownRouting?: boolean; supportSession?: boolean } = {}) =>
  noAcademyRedirect({
    signedIn: true,
    onSignup: false,
    ownRouting: o.ownRouting ?? false,
    noAcademy: true,
    supportSession: o.supportSession ?? false,
    staffInvite: pendingInvite(),
    authorityInvite: authorityInvitePending(""),
  });

beforeEach(() => store.clear());

describe("noAcademyRedirect: an official on their way to the Oversight invitation", () => {
  it("goes back to /authority-invite from a page that is not the sign-in host's own", () => {
    rememberAuthorityInvite();
    assert.equal(redirect(), AUTHORITY_INVITE_PATH);
    assert.equal(AUTHORITY_INVITE_PATH, "/authority-invite");
  });

  it("is never sent to sign-up's create-your-academy step", () => {
    rememberAuthorityInvite();
    assert.notEqual(redirect(), FINISH_SIGN_UP_PATH);
    assert.doesNotMatch(String(redirect()), /sign-up/);
  });

  it("stays on the invitation itself and the other sign-in host pages (no loop)", () => {
    rememberAuthorityInvite();
    assert.equal(redirect({ ownRouting: true }), null);
  });

  it("does nothing while signed out, on sign-up, or with an academy", () => {
    rememberAuthorityInvite();
    const base = {
      signedIn: true,
      onSignup: false,
      ownRouting: false,
      noAcademy: true,
      supportSession: false,
      staffInvite: false,
      authorityInvite: true,
    };
    assert.equal(noAcademyRedirect({ ...base, signedIn: false }), null);
    assert.equal(noAcademyRedirect({ ...base, onSignup: true }), null);
    assert.equal(noAcademyRedirect({ ...base, noAcademy: false }), null);
  });
});

describe("noAcademyRedirect: everyone else is unchanged", () => {
  it("leaves a staff invitee where they are (their academy arrives on accept)", () => {
    rememberInvite();
    assert.equal(redirect(), null);
    // Both waiting: the staff invite keeps its behaviour.
    rememberAuthorityInvite();
    assert.equal(redirect(), null);
  });

  it("finishes sign-up when nothing waits", () => {
    assert.equal(redirect(), "/sign-up?step=academy");
  });

  it("leaves an impersonation session alone", () => {
    assert.equal(redirect({ supportSession: true }), null);
    rememberAuthorityInvite();
    assert.equal(redirect({ supportSession: true }), null);
  });

  it("is what the console's provider runs", () => {
    const session = read("../../components/console-session/console-session.tsx");
    const effect = session.slice(session.indexOf("const to = noAcademyRedirect({"));
    assert.match(effect, /staffInvite: pendingInvite\(\),/);
    assert.match(effect, /authorityInvite: authorityInvitePending\(\),/);
    assert.match(effect, /if \(to\) void navigate\(to, \{ replace: true \}\);/);
    assert.doesNotMatch(session, /navigate\("\/sign-up\?step=academy"/);
  });
});

describe("a family code sign-in on the console gets the app-only words", () => {
  const family = { user: { firstName: "Fadi" }, consoleRole: null };
  const en = JSON.parse(
    read("../../../../../../packages/figentra/i18n/assets/lang/en.json"),
  ) as Record<string, string>;

  it("nothing waits in the tab, so the answer is app_only", () => {
    assert.equal(signInContinues(), false);
    assert.equal(
      afterCodeSignIn({
        meError: null,
        holdsConsole: holdsConsoleSession(family),
        pendingInvite: signInContinues(),
      }),
      "app_only",
    );
    assert.match(en["auth.signIn.useMobile"] ?? "", /\{name\} uses the mobile app/);
  });

  it("the sign-in page passes signInContinues(), not the always-true `pendingInvite() !== null`", () => {
    const page = read("../../routes/sign-in.tsx");
    assert.match(page, /pendingInvite: signInContinues\(\),/);
    assert.doesNotMatch(page, /pendingInvite\(\) !== null/);
    // The app-only answer signs out and names the person (code-step shows auth.signIn.useMobile).
    assert.match(page, /if \(outcome === "app_only" && me\) \{/);
    assert.match(read("../../components/auth/sign-in/code-step.tsx"), /auth\.signIn\.useMobile/);
  });

  it("an Oversight invitation or a staff invite waiting still enters (no app-only words)", () => {
    for (const mark of [rememberAuthorityInvite, rememberInvite]) {
      store.clear();
      mark();
      assert.equal(signInContinues(), true);
      assert.equal(
        afterCodeSignIn({
          meError: null,
          holdsConsole: holdsConsoleSession(family),
          pendingInvite: signInContinues(),
        }),
        "enter",
      );
    }
  });
});
