import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fragmentLink } from "@academorix/domain";

/*
 * "Undo an address change" (ACA-2977): the emailed link lands on a real console page, its token
 * is taken out of the address at boot and read by the page, and the page's screens and refusals
 * follow the server's answers. (That the token reverts the address is the identity service's
 * email-change.test.ts; this proves the link reaches a page that sends it.)
 */

const store = new Map<string, string>();
(globalThis as { sessionStorage?: unknown }).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const { captureLinkCredentials, credentialPageOf, credentialSearch, dropCredential } =
  await import("../link-credentials");
const { EMAIL_UNDO_PATH, emailUndoNextKey, emailUndoRefusal, emailUndoTokenFrom, emailUndoView } =
  await import("../email-undo");

const TOKEN = "Zk3_-aB9".repeat(5) + "Zk3";

describe("the emailed undo link", () => {
  it("is a credential page of the console, in the fragment form the mail builds", () => {
    assert.equal(TOKEN.length, 43);
    const link = fragmentLink("https://auth.academorix.com", EMAIL_UNDO_PATH, { token: TOKEN });
    const url = new URL(link);
    assert.equal(url.pathname, "/email/undo");
    assert.equal(url.search, "");
    assert.equal(url.hash, `#token=${TOKEN}`);
    assert.ok(credentialPageOf(url.pathname));
  });

  it("is taken out of the address at boot and read once by the page", () => {
    const url = new URL(
      fragmentLink("https://auth.academorix.com", EMAIL_UNDO_PATH, { token: TOKEN }),
    );
    const w = {
      location: { pathname: url.pathname, search: url.search, hash: url.hash },
      history: {
        replaceState(_s: unknown, _u: string, to?: string | URL | null) {
          const next = new URL(String(to), url.origin);
          w.location = { pathname: next.pathname, search: next.search, hash: next.hash };
        },
      },
    };
    assert.equal(captureLinkCredentials(w, 1_000), true);
    assert.equal(w.location.hash, "");
    assert.equal(emailUndoTokenFrom(credentialSearch(EMAIL_UNDO_PATH, "", 1_000)), TOKEN);
    dropCredential(EMAIL_UNDO_PATH);
    assert.equal(emailUndoTokenFrom(credentialSearch(EMAIL_UNDO_PATH, "")), null);
  });
});

describe("the link's token", () => {
  it("is read when it has the link's shape", () => {
    assert.equal(emailUndoTokenFrom(`?token=${TOKEN}`), TOKEN);
  });

  it("is null when missing or malformed (nothing is sent)", () => {
    for (const q of ["", "?token=", "?token=abc", `?token=${TOKEN}x`, `?token=${TOKEN.slice(1)}`])
      assert.equal(emailUndoTokenFrom(q), null, q);
  });
});

describe("the page's screen", () => {
  it("stops at the choice: nothing is sent on load", () => {
    assert.equal(emailUndoView({ token: TOKEN, phase: "idle" }), "ask");
  });

  it("a page without a token is invalid", () => {
    assert.equal(emailUndoView({ token: null, phase: "idle" }), "invalid");
  });

  it("a finished page stays as it is", () => {
    assert.equal(emailUndoView({ token: TOKEN, phase: "done" }), "done");
    assert.equal(emailUndoView({ token: null, phase: "done" }), "done");
    assert.equal(emailUndoView({ token: TOKEN, phase: "gone" }), "gone");
  });
});

describe("the server's answers", () => {
  it("an expired, used or unknown link is one line; anything else is a toast", () => {
    assert.equal(emailUndoRefusal("identity_email_undo_gone"), "gone");
    for (const code of ["resource_exhausted", "unavailable", "", null, undefined])
      assert.equal(emailUndoRefusal(code), "failed", String(code));
  });

  it("says what happens next from the recovery answer", () => {
    assert.equal(emailUndoNextKey("reset_link_sent"), "auth.emailUndo.done.resetLink");
    assert.equal(emailUndoNextKey("ops_recovery"), "auth.emailUndo.done.ops");
  });
});
