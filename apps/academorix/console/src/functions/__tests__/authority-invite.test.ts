import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fragmentLink } from "@academorix/domain";

/*
 * The Oversight invitation page of the sign-in host (ACA-2998 F22): the emailed link and the Oversight
 * Worker's hand-off land on a real console page, the token is taken out of the address at boot and read
 * by the page, and the page's screens and refusals follow the server's answers. (That the invitation
 * is accepted only for the invited address, once, is the identity service's own tests; this proves the
 * link reaches a page that sends it.)
 */

const store = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { captureLinkCredentials, credentialPageOf, credentialSearch, dropCredential } =
  await import("../link-credentials");
const {
  AUTHORITY_INVITATION_PATH,
  AUTHORITY_INVITE_NEXT,
  AUTHORITY_INVITE_PATH,
  authorityInviteContinueUrl,
  authorityInviteNext,
  authorityInviteRefusal,
  authorityInviteReturnFrom,
  authorityInviteSignInPath,
  authorityInviteTokenFrom,
  authorityInviteView,
  isAuthorityInvitePath,
} = await import("../authority-invite");
const { roleless } = await import("../session-status.function");

const TOKEN = "Zk3_-aB9".repeat(5) + "Zk3";

describe("the emailed invitation link", () => {
  it("is a credential page of the console, in the fragment form the mail builds", () => {
    const link = fragmentLink("https://auth.academorix.com", AUTHORITY_INVITE_PATH, {
      token: TOKEN,
    });
    const url = new URL(link);
    assert.equal(url.pathname, "/authority-invite");
    assert.equal(url.search, "");
    assert.equal(url.hash, `#token=${TOKEN}`);
    assert.ok(credentialPageOf(AUTHORITY_INVITE_PATH));
    assert.ok(credentialPageOf(AUTHORITY_INVITATION_PATH));
  });

  it("has its token taken out of the address and held for the page", () => {
    store.clear();
    const replaced: string[] = [];
    const w = {
      location: {
        pathname: AUTHORITY_INVITATION_PATH,
        search: "?return=oversight.uaefa.example",
        hash: `#token=${TOKEN}`,
      },
      history: {
        replaceState: (_d: unknown, _u: string, url?: string | URL | null) =>
          void replaced.push(String(url)),
      },
    };
    assert.equal(captureLinkCredentials(w, 1_000), true);
    assert.ok(replaced.every((u) => !u.includes(TOKEN)));
    assert.equal(
      authorityInviteTokenFrom(
        credentialSearch(AUTHORITY_INVITATION_PATH, "?return=oversight.uaefa.example", 1_000),
      ),
      TOKEN,
    );
    dropCredential(AUTHORITY_INVITATION_PATH);
    assert.equal(authorityInviteTokenFrom(credentialSearch(AUTHORITY_INVITATION_PATH, "")), null);
  });
});

describe("reading the link", () => {
  it("takes a token of the link's shape and nothing else", () => {
    assert.equal(authorityInviteTokenFrom(`?token=${TOKEN}`), TOKEN);
    assert.equal(authorityInviteTokenFrom(`token=${TOKEN}`), TOKEN);
    for (const q of [
      "",
      "?token=",
      "?token=short",
      `?token=${"a".repeat(300)}`,
      "?token=a b c d e f g h i j k l",
      "?x=1",
    ])
      assert.equal(authorityInviteTokenFrom(q), null, q);
  });

  it("takes only a clean host as the authority's address to return to", () => {
    assert.equal(
      authorityInviteReturnFrom("?return=Oversight.UAEFA.example"),
      "oversight.uaefa.example",
    );
    for (const q of [
      "",
      "?return=",
      "?return=evil.example/path",
      "?return=a@b.example",
      "?return=https://x.example",
      "?return=nodots",
    ])
      assert.equal(authorityInviteReturnFrom(q), null, q);
  });

  it("knows its two pages, in any case", () => {
    assert.equal(isAuthorityInvitePath("/authority-invite"), true);
    assert.equal(isAuthorityInvitePath("/Authority-Invitation/"), true);
    assert.equal(isAuthorityInvitePath("/authority-invites"), false);
    assert.equal(isAuthorityInvitePath("/sign-in"), false);
  });
});

describe("the way through sign-in", () => {
  it("comes back to the bare page, the hand-off's return host kept and never the token", () => {
    assert.equal(
      authorityInviteNext("/authority-invite", "oversight.uaefa.example"),
      "/authority-invite",
    );
    assert.equal(authorityInviteNext("/authority-invitation", null), "/authority-invitation");
    assert.equal(
      authorityInviteNext("/authority-invitation", "oversight.uaefa.example"),
      "/authority-invitation?return=oversight.uaefa.example",
    );
    const path = authorityInviteSignInPath("/authority-invitation", "oversight.uaefa.example");
    assert.equal(
      path,
      `/sign-in?next=${encodeURIComponent("/authority-invitation?return=oversight.uaefa.example")}`,
    );
    assert.ok(!path.includes("token"));
  });

  it("is a destination only for the invitation pages, with at most the return host", () => {
    for (const next of [
      "/authority-invite",
      "/authority-invitation",
      "/authority-invitation?return=oversight.uaefa.example",
    ]) {
      assert.equal(AUTHORITY_INVITE_NEXT.test(next), true, next);
    }
    for (const next of [
      `/authority-invite?token=${TOKEN}`,
      "/authority-invite?return=x.example",
      "/authority-invitation?return=x.example&token=abc",
      "//evil.example/authority-invite",
      "/authority-invitation?return=a/b",
    ])
      assert.equal(AUTHORITY_INVITE_NEXT.test(next), false, next);
  });

  it("keeps the invited person's session (no console role) for the page", () => {
    assert.equal(roleless("/authority-invite"), true);
    assert.equal(roleless("/authority-invitation"), true);
  });
});

describe("the page's screens", () => {
  const base = { token: TOKEN, signedIn: true, phase: "idle" } as const;

  it("shows invalid for a missing or malformed token, whatever else is known", () => {
    assert.equal(authorityInviteView({ ...base, token: null, lookup: "open" }), "invalid");
    assert.equal(authorityInviteView({ ...base, token: null, lookup: null }), "invalid");
  });

  it("waits for the lookup and the session, then asks or sends to sign-in", () => {
    assert.equal(authorityInviteView({ ...base, lookup: null }), "loading");
    assert.equal(authorityInviteView({ ...base, lookup: "open", signedIn: null }), "loading");
    assert.equal(authorityInviteView({ ...base, lookup: "open", signedIn: true }), "ask");
    assert.equal(authorityInviteView({ ...base, lookup: "open", signedIn: false }), "sign_in");
  });

  it("says what a closed invitation is without asking for a session", () => {
    for (const lookup of ["expired", "used", "unknown", "failed"] as const)
      for (const signedIn of [true, false, null])
        assert.equal(authorityInviteView({ ...base, lookup, signedIn }), lookup);
  });

  it("keeps a finished page as it is", () => {
    assert.equal(
      authorityInviteView({ ...base, lookup: "open", signedIn: false, phase: "done" }),
      "done",
    );
    assert.equal(
      authorityInviteView({ ...base, token: null, lookup: null, phase: "done" }),
      "done",
    );
    assert.equal(authorityInviteView({ ...base, lookup: "used", phase: "unusable" }), "unusable");
  });
});

describe("the accept's refusals and where the browser goes on", () => {
  it("sends no session to sign-in, the server's one answer to unusable, anything else to try again", () => {
    assert.equal(authorityInviteRefusal("unauthenticated"), "sign_in");
    assert.equal(authorityInviteRefusal("method_unavailable"), "unusable");
    for (const code of ["rate_limited", "network", "unknown", null, undefined])
      assert.equal(authorityInviteRefusal(code), "failed", String(code));
  });

  it("goes on only to a host the server answered found as an authority's", () => {
    const host = "oversight.uaefa.example";
    const found = { status: "found", host, kind: "authority", checked: true };
    assert.equal(authorityInviteContinueUrl(host, found), `https://${host}/auth/start`);
    assert.equal(authorityInviteContinueUrl(null, found), null);
    assert.equal(authorityInviteContinueUrl(host, { ...found, kind: "academy" }), null);
    assert.equal(authorityInviteContinueUrl(host, { ...found, checked: false }), null);
    assert.equal(authorityInviteContinueUrl(host, { ...found, host: "evil.example" }), null);
    for (const status of ["platform", "pending", "unavailable", "unknown"])
      assert.equal(authorityInviteContinueUrl(host, { status }), null, status);
  });
});
