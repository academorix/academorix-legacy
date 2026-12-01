import { randomBytes } from "node:crypto";

import { fromPublicId, newPublicId } from "@academorix/db";
import { PASSKEY_APPS, PASSKEY_CEREMONIES, PASSKEY_ERROR_NAMES } from "@academorix/domain";
import { describe, expect, it } from "vitest";
import { identity } from "~encore/clients";

import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { testSlug } from "../../../../../../platform/service-kit/testing";
import { resolveAuth } from "../services/auth.service";
import { getAuth } from "../services/better-auth.service";
import { db } from "../../../database/database";
import { oneOf, PASSKEY_CLIENT_REPORT_LIMIT, reportHost } from "../actions/passkey-client-report";
import {
  rememberReportChallenge,
  reportChallengeHash,
  spendReportChallenge,
} from "../actions/passkey-report-challenges";

/*
 * ACA-2765: `POST /identity/passkey/client-failed`, the one value-free report of a passkey ceremony
 * that failed in any app. Threat model (HIGH, auth):
 *
 *   - a person's data leaking into the trail: only the ceremony, the error name, the app and our
 *     own host are ever written, each read strictly against a list; a credential id, an email or a
 *     message the page sends is never stored;
 *   - an anonymous caller flooding the trail: a signed-out report needs the challenge of a sign-in
 *     ceremony this server issued in the last 10 minutes, spent on first use, plus a per-network
 *     limit; a signed-in report has a per-member limit; over a limit or without admission the
 *     answer is the same `{ recorded: false }` (no oracle);
 *   - an operator in a support session writing into the member's trail: refused quietly;
 *   - replay: a challenge admits one report, then nothing.
 *
 * Written for `encore test`; not run on the build box.
 */

const password = randomBytes(18).toString("base64url");

async function signedIn(label: string): Promise<{ userId: string; authData: AuthData }> {
  const email = `${testSlug(label)}@example.test`;
  const user = await identity.createUser({
    email,
    name: "Pia Passkey",
    password,
    givenName: "Pia",
    familyName: "Passkey",
  });
  const token = (await getAuth().api.signInEmail({ body: { email, password } })).token;
  return { userId: user.userId, authData: await resolveAuth({ authorization: `Bearer ${token}` }) };
}

const fieldOf = (v: unknown, k: string): unknown =>
  v !== null && typeof v === "object" ? Reflect.get(v, k) : undefined;

async function eventsBy(actor: string | null) {
  return actor
    ? db.queryAll<{ details: unknown; actor_id: string | null }>`
        SELECT details, actor_id FROM security_events
        WHERE action = 'passkey.client_failed' AND actor_id = ${actor} ORDER BY at`
    : db.queryAll<{ details: unknown; actor_id: string | null }>`
        SELECT details, actor_id FROM security_events
        WHERE action = 'passkey.client_failed' AND actor_id IS NULL ORDER BY at`;
}

const challenge = () => randomBytes(32).toString("base64url");

describe("the passkey client report: the pure rules", () => {
  it("reads every value strictly against the shared lists", () => {
    for (const n of PASSKEY_ERROR_NAMES)
      expect(oneOf(PASSKEY_ERROR_NAMES, n, "UnknownError")).toBe(n);
    expect(oneOf(PASSKEY_ERROR_NAMES, "sam@example.test", "UnknownError")).toBe("UnknownError");
    expect(oneOf(PASSKEY_ERROR_NAMES, "toString", "UnknownError")).toBe("UnknownError");
    for (const c of PASSKEY_CEREMONIES) expect(oneOf(PASSKEY_CEREMONIES, c, "sign_in")).toBe(c);
    for (const a of PASSKEY_APPS) expect(oneOf(PASSKEY_APPS, a, "console")).toBe(a);
  });

  it("names only our own hosts; anything else is other, the app is app", () => {
    const ours = (h: string) => h === "ops.academorix.com" || h.endsWith(".academorix.com");
    expect(reportHost("https://ops.academorix.com", ours)).toBe("ops.academorix.com");
    expect(reportHost("https://evil.example", ours)).toBe("other");
    expect(reportHost("null", ours)).toBe("other");
    expect(reportHost("https://Sam@ops.academorix.com:8443/path?email=sam@x", ours)).toBe(
      "ops.academorix.com",
    );
    expect(reportHost(undefined, ours)).toBe("app");
    expect(reportHost(`https://${"a".repeat(70)}.academorix.com`, ours)).toBe("other");
  });

  it("keeps a member's reports small", () => {
    expect(PASSKEY_CLIENT_REPORT_LIMIT.max).toBeLessThanOrEqual(20);
  });
});

describe("the passkey client report (encore test)", () => {
  it("a signed-in failure is recorded with the four value-free facts only", async () => {
    const who = await signedIn("pkreport");
    expect(
      await identity.reportPasskeyClientFailure(
        { ceremony: "step_up", name: "SecurityError", app: "console" },
        { authData: who.authData },
      ),
    ).toEqual({ recorded: true });
    // A name off the list, sent with a credential id and an email in the challenge field: the
    // name reads as UnknownError and nothing else is kept.
    await identity.reportPasskeyClientFailure(
      {
        ceremony: "register",
        name: "cred-123 sam@example.test",
        app: "mobile",
        challenge: "Y3JlZC0xMjM",
      },
      { authData: who.authData },
    );
    const rows = await eventsBy(who.userId);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => fieldOf(r.details, "name"))).toEqual(["SecurityError", "UnknownError"]);
    expect(rows.map((r) => fieldOf(r.details, "ceremony"))).toEqual(["step_up", "register"]);
    for (const r of rows) {
      const keys =
        r.details !== null && typeof r.details === "object" ? Object.keys(r.details) : [];
      expect(keys.sort()).toEqual(["app", "ceremony", "host", "name"]);
      expect(JSON.stringify(r.details)).not.toMatch(/cred-|@|Y3JlZC0x/);
    }
  });

  it("a signed-out report needs a challenge this server issued, once", async () => {
    // No challenge, or one the server never issued: not recorded, the same answer.
    expect(
      await identity.reportPasskeyClientFailure({
        ceremony: "sign_in",
        name: "NotAllowedError",
        app: "console",
      }),
    ).toEqual({ recorded: false });
    expect(
      await identity.reportPasskeyClientFailure({
        ceremony: "sign_in",
        name: "NotAllowedError",
        app: "console",
        challenge: challenge(),
      }),
    ).toEqual({ recorded: false });

    // Better Auth's browser options: the hook remembers the challenge it issued.
    const options: unknown = await getAuth().api.generatePasskeyAuthenticationOptions({
      headers: new Headers(),
    });
    const issued = fieldOf(options, "challenge");
    expect(typeof issued).toBe("string");
    const before = (await eventsBy(null)).length;
    expect(
      await identity.reportPasskeyClientFailure({
        ceremony: "sign_in",
        name: "NotAllowedError",
        app: "console",
        challenge: typeof issued === "string" ? issued : "",
      }),
    ).toEqual({ recorded: true });
    // Replayed: spent.
    expect(
      await identity.reportPasskeyClientFailure({
        ceremony: "sign_in",
        name: "SecurityError",
        app: "console",
        challenge: typeof issued === "string" ? issued : "",
      }),
    ).toEqual({ recorded: false });
    const after = await eventsBy(null);
    expect(after.length).toBe(before + 1);
    expect(fieldOf(after.at(-1)?.details, "name")).toBe("NotAllowedError");
  });

  it("the app's native sign-in options admit one report too", async () => {
    const r = await identity.nativePasskeySignInOptions();
    const issued = fieldOf(r.options, "challenge");
    expect(
      await identity.reportPasskeyClientFailure({
        ceremony: "sign_in",
        name: "NotFoundError",
        app: "mobile",
        challenge: typeof issued === "string" ? issued : "",
      }),
    ).toEqual({ recorded: true });
    const last = (await eventsBy(null)).at(-1);
    expect(fieldOf(last?.details, "host")).toBe("app");
    expect(fieldOf(last?.details, "app")).toBe("mobile");
  });

  it("a remembered challenge is kept as its hash only and spent atomically", async () => {
    const c = challenge();
    await rememberReportChallenge(c);
    const [first, second] = await Promise.all([spendReportChallenge(c), spendReportChallenge(c)]);
    expect([first, second].filter(Boolean)).toHaveLength(1);
    expect(reportChallengeHash(c)).not.toContain(c);
    // A value that is not a challenge is never remembered nor spent.
    await rememberReportChallenge("sam@example.test");
    expect(await spendReportChallenge("sam@example.test")).toBe(false);
  });

  it("an operator in a support session writes nothing into the member's trail", async () => {
    const who = await signedIn("pksupport");
    const supported: AuthData = {
      ...who.authData,
      actingFor: {
        operatorUserID: newPublicId("user"),
        operatorName: "Sami Support",
        grantID: "sag_passkey_report_test",
        grantScope: "account",
        sessionID: "ims_passkey_report_test",
        special: false,
        expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    };
    expect(
      await identity.reportPasskeyClientFailure(
        { ceremony: "step_up", name: "NotAllowedError", app: "console" },
        { authData: supported },
      ),
    ).toEqual({ recorded: false });
    expect(await eventsBy(who.userId)).toHaveLength(0);
    expect(fromPublicId("user", who.userId)).toBeTruthy();
  });

  it("a member over the limit is dropped quietly, never an error", async () => {
    const who = await signedIn("pklimit");
    const answers: boolean[] = [];
    for (let i = 0; i < PASSKEY_CLIENT_REPORT_LIMIT.max + 2; i++)
      answers.push(
        (
          await identity.reportPasskeyClientFailure(
            { ceremony: "step_up", name: "AbortError", app: "ops" },
            { authData: who.authData },
          )
        ).recorded,
      );
    expect(answers.filter(Boolean)).toHaveLength(PASSKEY_CLIENT_REPORT_LIMIT.max);
    expect(answers.at(-1)).toBe(false);
    expect(await eventsBy(who.userId)).toHaveLength(PASSKEY_CLIENT_REPORT_LIMIT.max);
  });
});
