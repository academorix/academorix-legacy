import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, dirname, join, sep } from "node:path";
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
/** The identity service's source folder (src/), three levels above this __tests__ folder. */
const SRC = join(here, "../../..");
/** A source file by its path under src/. */
const read = (f: string) => readFileSync(join(SRC, f), "utf8");
/** The files this test reads by name, at their place under src/. */
const FILE = {
  auth: "modules/identity/services/auth.service.ts",
  operatorFactorReset: "modules/operator/actions/operator-factor-reset.action.ts",
  emailUnlock: "modules/identity/actions/email-unlock.ts",
  securityHooks: "modules/security/functions/security-hooks.function.ts",
  betterAuth: "modules/identity/services/better-auth.service.ts",
  sso: "modules/sso/actions/sso.action.ts",
  unprovenAccess: "modules/identity/services/unproven-access.service.ts",
  accountDeletion: "modules/account/actions/account-deletion.action.ts",
  academyRemoval: "modules/identity/actions/academy-removal.ts",
} as const;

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
  // (account-deletion.action.ts); the user row and its stamps go with it.
  "account-erase-job.action.ts": "erasure after the deletion request's stamp",
};

/** Every source file of the service, by path under src/ (tests and their helpers aside). */
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter(
  (f) =>
    f.endsWith(".ts") &&
    !f.endsWith(".test.ts") &&
    !f.endsWith(".d.ts") &&
    !f.split(sep).includes("__tests__"),
);

describe("one revoked-before mechanism", () => {
  it("the authHandler checks every credential: before AuthData, and the academy after it", () => {
    const auth = read(FILE.auth);
    expect(auth).toMatch(
      /import \{ assertLiveInAcademy, checkCredentialLive \} from "\.\.\/actions\/token-revocation"/,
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
    const auth = read(FILE.auth);
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ createdAt: k\.createdAt \}\)/); // API key
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ iatSeconds: claims\.iat \}\)/); // JWT
    expect(auth).toMatch(/issuedAt: issuedAtOf\(\{ createdAt: session\.createdAt \?\? null \}\)/); // session
  });

  it("every path that ends all of a member's sessions moves the stamp", () => {
    const ending = sources.filter((f) => ENDS_EVERY_SESSION.test(read(f)));
    // The detector itself still finds the known paths (the identity stack's included).
    expect(ending.map((f) => basename(f))).toEqual(
      expect.arrayContaining([
        "email-unlock.ts",
        "member-recovery.ts",
        "athlete-login-help.ts",
        "email-change.ts",
        "account-merge-store.ts",
      ]),
    );
    const missing = ending.filter(
      (f) => !Object.hasOwn(NO_STAMP_NEEDED, basename(f)) && !MOVES_STAMP.test(read(f)),
    );
    expect(missing).toEqual([]);
  });

  it("a factor reset, a staff reset and an approved recovery stamp inside their transaction", () => {
    // resetOperatorFactorIn keeps one session for member recovery, so the detector above does not
    // see it: the stamp must come before its DELETE, in the same transaction.
    const src = read(FILE.operatorFactorReset);
    const body = src.slice(src.indexOf("export async function resetOperatorFactorIn"));
    const stamp = body.indexOf("await revokeTokensBeforeIn(tx, {");
    const del = body.indexOf('DELETE FROM "session"');
    expect(stamp).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(stamp);
    expect(body.slice(stamp, del)).toMatch(/cause: "factor_reset"/);
  });

  it('"This wasn\'t me" moves the stamp before it deletes the rows', () => {
    const src = read(FILE.emailUnlock);
    const body = src.slice(src.indexOf("export async function endEverySession"));
    const stamp = body.indexOf('revokeTokensBefore({ userId, cause: "wasnt_me" })');
    const del = body.indexOf('DELETE FROM "session"');
    expect(stamp).toBeGreaterThan(0);
    expect(del).toBeGreaterThan(stamp);
  });

  it('"Sign out everywhere", a password reset and the other ends use the same writer', () => {
    expect(read(FILE.securityHooks)).toMatch(
      /ctx\.path === "\/revoke-sessions"[\s\S]*?revokeTokensBefore\(/,
    );
    expect(read(FILE.betterAuth)).toMatch(/onPasswordReset[\s\S]*?revokeTokensBefore\(/);
    expect(read(FILE.sso)).toMatch(/revokeTokensBefore\(\{ userId, cause: "account_claimed" \}\)/);
    expect(read(FILE.unprovenAccess)).toMatch(/cause: "unproven_access"/);
    expect(read(FILE.accountDeletion)).toMatch(/cause: "account_deleted"/);
  });

  it("removal (ACA-2773) uses the same writer with its academy, before any session ends", () => {
    // ONE mechanism (CTO): removing, leaving and a directory deprovisioning (endAccess) move the
    // academy's stamp through revokeTokensBefore, before the sessions end or move.
    expect(existsSync(join(SRC, FILE.academyRemoval))).toBe(true);
    const src = read(FILE.academyRemoval);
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
    const checks = sources
      .filter((f) => /FROM token_revocations/.test(read(f)))
      .map((f) => basename(f));
    expect(checks).toEqual(["token-revocation.ts"]);
  });
});
