import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/*
 * ACA-2919 (and ACA-2773): ONE mechanism. Read from the source, without the runtime: the
 * authHandler runs the revoked-before check on every credential, and every place in identity that
 * ends all of a member's sessions moves the member's stamp through `revokeTokensBefore` too, so no
 * path ends the rows and leaves a token alive. A new path that deletes a member's every session
 * without the stamp fails here.
 */

const here = dirname(fileURLToPath(import.meta.url));
const read = (f: string) => readFileSync(join(here, f), "utf8");

/**
 * A DELETE of every session row of one member (by the member's id and nothing else): a tagged
 * template (`${…}`) or a plain string with a bind parameter (`$1`, account-merge-store.ts). A DELETE
 * that keeps the caller's own session ("sign out other devices") is not one: the rows end and the
 * JWTs minted from them die with them (the authHandler checks a JWT's session).
 */
const ENDS_EVERY_SESSION = new RegExp(
  [
    String.raw`DELETE FROM "session"\s+WHERE "userId" = \$\{[^}]+\}\s*(?:RETURNING\s+[\w*]+\s*)?[\`)]`,
    String.raw`DELETE FROM "session" WHERE "userId" = \$\d+\s*[\`"']`,
  ].join("|"),
);

/** The one writer, on its own connection or inside the caller's transaction. */
const MOVES_STAMP = /\brevokeTokensBefore(?:In)?\(/;

/**
 * Paths that delete every session of a member and need no stamp of their own, with the reason.
 */
const NO_STAMP_NEEDED: Record<string, string> = {
  // The erasure of an account whose deletion request already moved the stamp
  // (account-deletion.ts); the user row and its stamps go with it.
  "account-erase-job.ts": "erasure after the deletion request's stamp",
};

const sources = readdirSync(here).filter(
  (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"),
);

describe("one revoked-before mechanism", () => {
  it("the authHandler checks every credential: before AuthData, and the academy after it", () => {
    const auth = read("auth.ts");
    expect(auth).toMatch(
      /import \{ assertLiveInAcademy, checkCredentialLive \} from "\.\/token-revocation"/,
    );
    const body = auth.slice(auth.indexOf("export async function resolveAuth"));
    const check = body.indexOf("await checkCredentialLive(id)");
    const build = body.indexOf("await authDataFor(");
    const academy = body.indexOf("assertLiveInAcademy(stamps, id.issuedAt");
    expect(check).toBeGreaterThan(0);
    expect(build).toBeGreaterThan(check);
    expect(academy).toBeGreaterThan(build);
  });

  it("every credential kind carries its issue time", () => {
    const auth = read("auth.ts");
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ createdAt: k\.createdAt \}\)/); // API key
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ iatSeconds: claims\.iat \}\)/); // JWT
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ createdAt: session\.createdAt \?\? null \}\)/); // session
  });

  it("every path that ends all of a member's sessions moves the stamp", () => {
    const ending = sources.filter((f) => ENDS_EVERY_SESSION.test(read(f)));
    // The detector itself still finds the known paths (the identity stack's included).
    expect(ending).toEqual(
      expect.arrayContaining([
        "email-unlock.ts",
        "member-recovery.ts",
        "athlete-login-help.ts",
        "email-change.ts",
        "account-merge-store.ts",
      ]),
    );
    const missing = ending.filter(
      (f) => !Object.hasOwn(NO_STAMP_NEEDED, f) && !MOVES_STAMP.test(read(f)),
    );
    expect(missing).toEqual([]);
  });

  it("a factor reset, a staff reset and an approved recovery stamp inside their transaction", () => {
    // resetOperatorFactorIn keeps one session for member recovery, so the detector above does not
    // see it: the stamp must come before its DELETE, in the same transaction.
    const src = read("operator-factor-reset.ts");
    const body = src.slice(src.indexOf("export async function resetOperatorFactorIn"));
    const stamp = body.indexOf("await revokeTokensBeforeIn(tx, {");
    const del = body.indexOf('DELETE FROM "session"');
    expect(stamp).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(stamp);
    expect(body.slice(stamp, del)).toMatch(/cause: "factor_reset"/);
  });

  it('"This wasn\'t me" moves the stamp before it deletes the rows', () => {
    const src = read("email-unlock.ts");
    const body = src.slice(src.indexOf("export async function endEverySession"));
    const stamp = body.indexOf('revokeTokensBefore({ userId, cause: "wasnt_me" })');
    const del = body.indexOf('DELETE FROM "session"');
    expect(stamp).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(stamp);
  });

  it('"Sign out everywhere", a password reset and the other ends use the same writer', () => {
    expect(read("security-hooks.ts")).toMatch(
      /ctx\.path === "\/revoke-sessions"[\s\S]*?revokeTokensBefore\(/,
    );
    expect(read("better-auth.ts")).toMatch(/onPasswordReset[\s\S]*?revokeTokensBefore\(/);
    expect(read("sso.ts")).toMatch(/revokeTokensBefore\(\{ userId, cause: "account_claimed" \}\)/);
    expect(read("unproven-access.ts")).toMatch(/cause: "unproven_access"/);
    expect(read("account-deletion.ts")).toMatch(/cause: "account_deleted"/);
  });

  it("removal (ACA-2773) uses the same writer with its academy, before any session ends", () => {
    // ONE mechanism (CTO): removing, leaving and a directory deprovisioning (endAccess) move the
    // academy's stamp through revokeTokensBefore, before the sessions end or move.
    expect(existsSync(join(here, "../actions/academy-removal.ts"))).toBe(true);
    const src = read("academy-removal.ts");
    const body = src.slice(src.indexOf("export async function endAccess"));
    // ACA-2769: an account deletion (cause account_deleted) moves the every-academy stamp through
    // the same call; every other cause names the academy.
    const stamp = body.indexOf("await revokeTokensBefore(");
    const del = body.indexOf('DELETE FROM "session"');
    expect(stamp).toBeGreaterThan(0);
    expect(body.slice(stamp, del)).toContain(
      "{ userId, tenantId, cause: input.cause, actorId: a.userID }",
    );
    expect(del).toBeGreaterThan(stamp);
    // No second revocation check beside token-revocation.ts.
    const checks = sources.filter((f) => /FROM token_revocations/.test(read(f)));
    expect(checks).toEqual(["token-revocation.ts"]);
  });
});
