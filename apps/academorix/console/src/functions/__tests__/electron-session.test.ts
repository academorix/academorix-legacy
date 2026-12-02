// Academorix file contract:
// Purpose: the Electron sign-out's words name the real cause (never "couldn't be reached" for a server answer), main's
//          answer is read defensively, and a refused call never throws.
// Boundary: tests over a fake shell and the desktop catalogues.
// Runtime: node --test (scripts/run-node-tests.mjs).
// Governing contract: lib/electron-session.ts; CTO "DESKTOP SIGN-OUT RULE" (28 Nov late).

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  endElectronSession,
  readEnd,
  settleElectronSession,
  signOutNotice,
  type ElectronEndCause,
} from "../electron-session";
import type { ElectronShell } from "../electron-shell";

const catalog = (lang: string): Record<string, string> =>
  JSON.parse(
    readFileSync(new URL(`../../constants/desktop-strings/${lang}.json`, import.meta.url), "utf8"),
  );
const en = catalog("en");
/** The notices' key prefix (split so the desktop-strings scan doesn't read it as a key). */
const SIGN_OUT = ["console", "desktop", "signOut"].join(".");

test("each cause has its words; a plain sign-out needs none", () => {
  const notice = (cause: ElectronEndCause) => signOutNotice({ outcome: "ended", cause });
  assert.equal(notice("signed_out"), null);
  assert.equal(notice("no_session"), null);
  assert.equal(notice("unknown"), "console.desktop.signOut.alreadyEnded");
  assert.equal(notice("expired"), "console.desktop.signOut.expired");
  assert.equal(notice("revoked"), "console.desktop.signOut.revoked");
  assert.equal(
    signOutNotice({ outcome: "wiped", cause: "network" }),
    "console.desktop.signOut.forgotOffline",
  );
  assert.equal(
    signOutNotice({ outcome: "wiped", cause: "server_error" }),
    "console.desktop.signOut.forgotServer",
  );
  assert.equal(signOutNotice(null), null);
});

test("only a real network failure says Academorix couldn't be reached", () => {
  const serverAnswers: ElectronEndCause[] = ["unknown", "expired", "revoked", "server_error"];
  for (const cause of serverAnswers) {
    const key = signOutNotice({ outcome: cause === "server_error" ? "wiped" : "ended", cause });
    assert.ok(key, cause);
    const text = en[key] ?? "";
    assert.ok(text.length > 0, cause);
    assert.doesNotMatch(text, /reach|connection|offline|network/i, cause);
  }
  assert.match(en["console.desktop.signOut.forgotOffline"] ?? "", /couldn't be reached/);
  for (const lang of ["ar", "ru"])
    for (const key of Object.keys(en).filter((k) => k.startsWith(`${SIGN_OUT}.`)))
      assert.ok((catalog(lang)[key] ?? "").length > 0, `${lang}: ${key}`);
});

test("main's answer is read as data: anything odd is null", () => {
  assert.deepEqual(readEnd({ outcome: "ended", cause: "expired" }), {
    outcome: "ended",
    cause: "expired",
  });
  assert.deepEqual(readEnd({ outcome: "wiped", cause: "network" }), {
    outcome: "wiped",
    cause: "network",
  });
  for (const odd of [
    null,
    "x",
    { outcome: "none" },
    { outcome: "ended", cause: "pending" },
    { outcome: "pending" },
  ])
    assert.equal(readEnd(odd), null, JSON.stringify(odd));
});

test("sign-out and settle call main once each and never throw", async () => {
  const calls: string[] = [];
  const shell: ElectronShell = {
    invoke: async (key) => {
      calls.push(key);
      if (key === "auth.settle") return { outcome: "none" };
      return { outcome: "wiped", cause: "network" };
    },
    on: () => () => undefined,
  };
  assert.deepEqual(await endElectronSession(shell), { outcome: "wiped", cause: "network" });
  assert.equal(await settleElectronSession(shell), null);
  assert.deepEqual(calls, ["auth.sign_out", "auth.settle"]);
  const refused: ElectronShell = {
    invoke: async () => {
      throw new Error("refused");
    },
    on: () => () => undefined,
  };
  assert.equal(await endElectronSession(refused), null);
  assert.equal(await settleElectronSession(refused), null);
});
