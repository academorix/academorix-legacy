import { describe, expect, it } from "vitest";

import { judgeStamp } from "./checklist";
import {
  attemptOutcomeOf,
  cappedAssuranceOf,
  checkReceipt,
  checkStampAssertion,
  deviceProofFlagsOf,
  dutyOfficerAlertedOf,
  ecdsaRawOf,
  inARowDecisionOf,
  incidentAlertOf,
  incidentFieldNotAccepted,
  incidentRouteOf,
  judgeAttestation,
  keptDeviceTimeMs,
  lockRefusalOf,
  parseAuthenticatorData,
  receiptAssuranceOf,
  receiptBindingOf,
  serverSignalsOf,
  sha256OfText,
  stampAssertionMessage,
  startRefusalOf,
  storedAttestationOf,
  verifyDeviceAssertion,
  visitsInARowOf,
  type AppAttestClaims,
  type AttestationExpectations,
  type PlayIntegrityClaims,
  type StampAssertionInput,
  type WebAuthnCreationClaims,
} from "./enforcement";

/* IN-8 / OV-5: the server's enforcement rules, pure (ADR 0010). */

const NOW = Date.UTC(2026, 10, 28, 9, 0, 0);
const EXPECT: AttestationExpectations = {
  androidPackageName: "com.academorix.oversight",
  androidCertificateDigests: ["cert-a"],
  allowDevelopment: false,
  requirePlayLicence: true,
};

const appAttest = (over: Partial<AppAttestClaims> = {}): AppAttestClaims => ({
  format: "app_attest",
  chainVerified: true,
  nonceMatches: true,
  appIdMatches: true,
  keyIdMatches: true,
  counter: 0,
  aaguid: "appattest",
  ...over,
});
const play = (over: Partial<PlayIntegrityClaims> = {}): PlayIntegrityClaims => ({
  format: "play_integrity",
  tokenVerified: true,
  requestPackageName: "com.academorix.oversight",
  requestHashMatches: true,
  timestampMillis: NOW - 30_000,
  appRecognitionVerdict: "PLAY_RECOGNIZED",
  certificateSha256Digests: ["cert-a"],
  deviceRecognitionVerdict: ["MEETS_DEVICE_INTEGRITY"],
  appLicensingVerdict: "LICENSED",
  ...over,
});
const webauthn = (over: Partial<WebAuthnCreationClaims> = {}): WebAuthnCreationClaims => ({
  format: "webauthn",
  fmt: "packed",
  statementVerified: true,
  clientDataType: "webauthn.create",
  challengeMatches: true,
  originMatches: true,
  rpIdHashMatches: true,
  credentialIdMatches: true,
  userPresent: true,
  userVerified: true,
  ...over,
});
const IPHONE = { kind: "native", platform: "ios" } as const;
const ANDROID = { kind: "native", platform: "android" } as const;
const BROWSER = { kind: "web", platform: "web" } as const;

describe("device attestation at binding", () => {
  it("is ok only when every claim holds", () => {
    expect(judgeAttestation(IPHONE, appAttest(), EXPECT, NOW).verdict).toBe("ok");
    expect(judgeAttestation(ANDROID, play(), EXPECT, NOW).verdict).toBe("ok");
    expect(judgeAttestation(BROWSER, webauthn(), EXPECT, NOW).verdict).toBe("ok");
  });

  it("is never ok for a missing one", () => {
    for (const device of [IPHONE, ANDROID, BROWSER]) {
      const j = judgeAttestation(device, undefined, EXPECT, NOW);
      expect(j.verdict).toBe("unavailable");
      expect(j.problems).toEqual(["missing"]);
    }
    expect(storedAttestationOf("native", judgeAttestation(IPHONE, null, EXPECT, NOW))).toBe(
      "unavailable",
    );
    expect(storedAttestationOf("web", judgeAttestation(BROWSER, webauthn(), EXPECT, NOW))).toBe(
      "not_applicable",
    );
  });

  it("fails App Attest on each broken claim", () => {
    const cases: [Partial<AppAttestClaims>, string][] = [
      [{ chainVerified: false }, "signature"],
      [{ nonceMatches: false }, "challenge_mismatch"],
      [{ appIdMatches: false }, "app_mismatch"],
      [{ keyIdMatches: false }, "key_mismatch"],
      [{ counter: 1 }, "counter"],
      [{ aaguid: "appattestdevelop" }, "environment"],
      [{ aaguid: "something" }, "environment"],
    ];
    for (const [over, problem] of cases) {
      const j = judgeAttestation(IPHONE, appAttest(over), EXPECT, NOW);
      expect(j.verdict).toBe("failed");
      expect(j.problems).toContain(problem);
    }
    expect(
      judgeAttestation(
        IPHONE,
        appAttest({ aaguid: "appattestdevelop" }),
        { ...EXPECT, allowDevelopment: true },
        NOW,
      ).verdict,
    ).toBe("ok");
  });

  it("fails Play Integrity on a stale, foreign, unrecognised or rooted verdict", () => {
    const cases: [Partial<PlayIntegrityClaims>, string][] = [
      [{ tokenVerified: false }, "signature"],
      [{ requestHashMatches: false }, "challenge_mismatch"],
      [{ requestPackageName: "com.other" }, "app_mismatch"],
      [{ timestampMillis: NOW - 11 * 60_000 }, "stale"],
      [{ timestampMillis: NOW + 5 * 60_000 }, "stale"],
      [{ timestampMillis: Number.NaN }, "stale"],
      [{ appRecognitionVerdict: "UNRECOGNIZED_VERSION" }, "app_unrecognised"],
      [{ certificateSha256Digests: ["cert-b"] }, "app_unrecognised"],
      [{ certificateSha256Digests: [] }, "app_unrecognised"],
      [{ deviceRecognitionVerdict: ["MEETS_BASIC_INTEGRITY"] }, "device_integrity"],
      [{ appLicensingVerdict: "UNLICENSED" }, "licence"],
    ];
    for (const [over, problem] of cases) {
      const j = judgeAttestation(ANDROID, play(over), EXPECT, NOW);
      expect(j.verdict, problem).toBe("failed");
      expect(j.problems).toContain(problem);
    }
  });

  it("refuses an attestation of another platform", () => {
    const j = judgeAttestation(IPHONE, play(), EXPECT, NOW);
    expect(j).toEqual({ verdict: "failed", problems: ["platform_mismatch"], ceremonyOk: false });
  });

  it("tells a broken WebAuthn ceremony from a passkey with no statement", () => {
    expect(
      judgeAttestation(BROWSER, webauthn({ fmt: "none", statementVerified: false }), EXPECT, NOW),
    ).toEqual({ verdict: "unavailable", problems: ["missing"], ceremonyOk: true });
    const wrongOrigin = judgeAttestation(BROWSER, webauthn({ originMatches: false }), EXPECT, NOW);
    expect(wrongOrigin.ceremonyOk).toBe(false);
    expect(wrongOrigin.verdict).toBe("failed");
    const notVerified = judgeAttestation(BROWSER, webauthn({ userVerified: false }), EXPECT, NOW);
    expect(notVerified).toEqual({
      verdict: "failed",
      problems: ["user_not_verified"],
      ceremonyOk: true,
    });
    expect(
      judgeAttestation(BROWSER, webauthn({ clientDataType: "webauthn.get" }), EXPECT, NOW)
        .ceremonyOk,
    ).toBe(false);
  });
});

/* ------------------------------------------------------------------ the stamp's assertion */

const toDer = (raw: Uint8Array): Uint8Array => {
  const int = (b: Uint8Array) => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i += 1;
    const v = b.subarray(i);
    return v[0]! & 0x80 ? Uint8Array.from([0, ...v]) : v;
  };
  const r = int(raw.subarray(0, 32));
  const s = int(raw.subarray(32));
  return Uint8Array.from([
    0x30,
    r.length + s.length + 4,
    0x02,
    r.length,
    ...r,
    0x02,
    s.length,
    ...s,
  ]);
};

async function keyPair() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const spki = new Uint8Array(await crypto.subtle.exportKey("spki", pair.publicKey));
  return { pair, spki };
}

const authData = (counter: number, flags = 0x05) => {
  const out = new Uint8Array(37);
  out[32] = flags;
  out[33] = (counter >>> 24) & 0xff;
  out[34] = (counter >>> 16) & 0xff;
  out[35] = (counter >>> 8) & 0xff;
  out[36] = counter & 0xff;
  return out;
};

const MESSAGE = {
  challenge: "Y2hhbGxlbmdl",
  inspectionId: "insp_1",
  kind: "start",
  seq: 3,
  deviceTime: "2026-11-28T09:00:00.000Z",
  method: "position",
} as const;

describe("the stamp's signature", () => {
  it("binds every field of the stamp", () => {
    const base = stampAssertionMessage(MESSAGE);
    expect(stampAssertionMessage({ ...MESSAGE })).toBe(base);
    for (const over of [
      { kind: "close" },
      { seq: 4 },
      { inspectionId: "insp_2" },
      { deviceTime: "2026-11-28T09:00:01.000Z" },
      { method: "licence_code" },
      { challenge: "b3RoZXI" },
    ] as const)
      expect(stampAssertionMessage({ ...MESSAGE, ...over })).not.toBe(base);
  });

  it("verifies a WebAuthn and an App Attest assertion against the bound key, DER or raw", async () => {
    const { pair, spki } = await keyPair();
    const data = authData(7);
    const cdh = await sha256OfText(stampAssertionMessage(MESSAGE));
    const signed = Uint8Array.from([...data, ...cdh]);
    const webSig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, signed),
    );
    const base = { publicKeySpki: spki, authenticatorData: data, clientDataHash: cdh };
    expect(await verifyDeviceAssertion({ ...base, format: "webauthn", signature: webSig })).toBe(
      true,
    );
    expect(
      await verifyDeviceAssertion({ ...base, format: "webauthn", signature: toDer(webSig) }),
    ).toBe(true);
    expect(await verifyDeviceAssertion({ ...base, format: "app_attest", signature: webSig })).toBe(
      false,
    );

    const nonce = new Uint8Array(await crypto.subtle.digest("SHA-256", signed));
    const appSig = new Uint8Array(
      await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, nonce),
    );
    expect(
      await verifyDeviceAssertion({ ...base, format: "app_attest", signature: toDer(appSig) }),
    ).toBe(true);

    // Another stamp's message, another key, a cut signature: all false, never a throw.
    const other = await sha256OfText(stampAssertionMessage({ ...MESSAGE, seq: 4 }));
    expect(
      await verifyDeviceAssertion({
        ...base,
        clientDataHash: other,
        format: "webauthn",
        signature: webSig,
      }),
    ).toBe(false);
    const { spki: otherKey } = await keyPair();
    expect(
      await verifyDeviceAssertion({
        ...base,
        publicKeySpki: otherKey,
        format: "webauthn",
        signature: webSig,
      }),
    ).toBe(false);
    expect(
      await verifyDeviceAssertion({
        ...base,
        format: "webauthn",
        signature: webSig.subarray(0, 40),
      }),
    ).toBe(false);
    expect(
      await verifyDeviceAssertion({
        ...base,
        publicKeySpki: new Uint8Array(4),
        format: "webauthn",
        signature: webSig,
      }),
    ).toBe(false);
  });

  it("reads the counter and the flags of authenticator data", () => {
    expect(parseAuthenticatorData(authData(0x01020304, 0x01))).toMatchObject({
      counter: 0x01020304,
      userPresent: true,
      userVerified: false,
    });
    expect(parseAuthenticatorData(authData(0xffffffff))?.counter).toBe(0xffffffff);
    expect(parseAuthenticatorData(new Uint8Array(10))).toBeNull();
    expect(ecdsaRawOf(Uint8Array.from([0x31, 0x02, 0x02, 0x00]))).toBeNull();
  });
});

describe("the stamp's assertion around the signature", () => {
  const ok: StampAssertionInput = {
    official: "off_1",
    stamp: { inspectionId: "insp_1", kind: "start" },
    challenge: {
      official: "off_1",
      inspectionId: "insp_1",
      purpose: "start",
      expiresAtMs: NOW + 60_000,
    },
    device: { official: "off_1", state: "active", publicKeyId: "key_1", lastCounter: 4 },
    assertion: { keyId: "key_1", counter: 5, signatureValid: true },
    nowMs: NOW,
  };

  it("passes a fresh challenge signed by the caller's bound key with a higher counter", () => {
    expect(checkStampAssertion(ok)).toEqual({ ok: true, counter: 5 });
    expect(
      checkStampAssertion({ ...ok, device: { ...ok.device!, lastCounter: undefined } }),
    ).toEqual({
      ok: true,
      counter: 5,
    });
  });

  it("refuses in the demo adapter's order", () => {
    const reason = (over: Partial<StampAssertionInput>) => {
      const r = checkStampAssertion({ ...ok, ...over });
      return r.ok ? "ok" : r.reason;
    };
    expect(reason({ challenge: undefined })).toBe("assertion_invalid");
    expect(reason({ challenge: { ...ok.challenge!, official: "off_2" } })).toBe(
      "assertion_invalid",
    );
    expect(reason({ challenge: { ...ok.challenge!, inspectionId: "insp_2" } })).toBe(
      "assertion_invalid",
    );
    expect(reason({ challenge: { ...ok.challenge!, purpose: "close" } })).toBe("assertion_invalid");
    expect(reason({ challenge: { ...ok.challenge!, usedAt: "2026-11-28T08:59:00Z" } })).toBe(
      "challenge_used",
    );
    expect(reason({ challenge: { ...ok.challenge!, expiresAtMs: NOW - 1 } })).toBe(
      "challenge_expired",
    );
    expect(reason({ device: undefined })).toBe("assertion_invalid");
    expect(reason({ device: { ...ok.device!, official: "off_2" } })).toBe("assertion_invalid");
    expect(reason({ assertion: { ...ok.assertion, keyId: "key_2" } })).toBe("assertion_invalid");
    expect(reason({ assertion: { ...ok.assertion, signatureValid: false } })).toBe(
      "assertion_invalid",
    );
    expect(reason({ device: { ...ok.device!, state: "rebind_pending" } })).toBe("device_not_bound");
    expect(reason({ assertion: { ...ok.assertion, counter: 4 } })).toBe("counter_replayed");
    expect(reason({ assertion: { ...ok.assertion, counter: 3 } })).toBe("counter_replayed");
    expect(reason({ assertion: { ...ok.assertion, counter: -1 } })).toBe("assertion_invalid");
  });

  it("accepts a key that never counts only while every assertion says zero", () => {
    const zero = {
      ...ok,
      device: { ...ok.device!, lastCounter: 0 },
      assertion: { ...ok.assertion, counter: 0 },
    };
    expect(checkStampAssertion(zero).ok).toBe(true);
    const r = checkStampAssertion({ ...zero, device: { ...zero.device, lastCounter: 2 } });
    expect(r.ok ? "ok" : r.reason).toBe("counter_replayed");
  });
});

/* ------------------------------------------------------------------ self-reported device proofs */

describe("self-reported device proofs", () => {
  const phoneOk = { kind: "native", attestation: "ok" } as const;
  const phoneUnverified = { kind: "native", attestation: "unavailable" } as const;

  it("never takes the attestation from the phone", () => {
    expect(
      serverSignalsOf({ attestation: "ok" }, { kind: "native", attestation: "failed" }),
    ).toEqual({
      attestation: "failed",
    });
    expect(serverSignalsOf({ attestation: "failed" }, phoneOk)).toEqual({ attestation: "ok" });
    expect(
      serverSignalsOf({ attestation: "ok" }, { kind: "web", attestation: "not_applicable" }),
    ).toEqual({});
  });

  it("keeps only what can weaken a stamp", () => {
    expect(
      serverSignalsOf(
        {
          mockLocation: true,
          fromGallery: false,
          passcodeFallback: "yes" as unknown as boolean,
          offline: true,
          clockOffsetSeconds: Number.NaN,
          biometricsChanged: true,
        },
        phoneOk,
      ),
    ).toEqual({ mockLocation: true, offline: true, biometricsChanged: true, attestation: "ok" });
    expect(serverSignalsOf(null, phoneOk)).toEqual({ attestation: "ok" });
  });

  it("caps the assurance at what the server verified", () => {
    expect(cappedAssuranceOf("native_attested", phoneOk)).toBe("native_attested");
    expect(cappedAssuranceOf("native_attested", phoneUnverified)).toBe("passcode");
    expect(cappedAssuranceOf("passcode", phoneOk)).toBe("passcode");
    expect(
      cappedAssuranceOf("native_attested", { kind: "web", attestation: "not_applicable" }),
    ).toBe("web_passkey");
    expect(cappedAssuranceOf("hand_phone", phoneOk)).toBe("hand_phone");
    expect(deviceProofFlagsOf(phoneUnverified)).toEqual(["attestation_failed"]);
    expect(deviceProofFlagsOf(phoneOk)).toEqual([]);
  });

  it("gives judgeStamp a flagged stamp for a phone that lies about its attestation", () => {
    const device = { kind: "native", attestation: "failed" } as const;
    const judged = judgeStamp({
      method: "position",
      position: { at: [55.27, 25.2], accuracyM: 10 },
      declined: false,
      outline: [
        [55.269, 25.199],
        [55.271, 25.199],
        [55.271, 25.201],
        [55.269, 25.201],
      ],
      marginM: 150,
      proven: false,
      signals: serverSignalsOf({ attestation: "ok" }, device),
      deviceKind: "native",
      deviceTimeMs: NOW,
      serverTimeMs: NOW,
      lock: "on",
    });
    expect(judged.flags).toContain("attestation_failed");
    expect(cappedAssuranceOf(judged.assurance, device)).toBe("passcode");
  });
});

/* ------------------------------------------------------------------ the receipt */

describe("the receipt is bound to its findings", () => {
  const findings = [
    { findingId: "f_2", severity: "major", replyBy: "2026-12-12" },
    { findingId: "f_1", severity: "minor", replyBy: "2026-12-26" },
  ] as const;
  const binding = receiptBindingOf("v_1", findings);

  it("names the same findings in any order with the same digest", () => {
    expect(binding.findingIds).toEqual(["f_1", "f_2"]);
    expect(binding.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(receiptBindingOf("v_1", [...findings].reverse()).digest).toBe(binding.digest);
    expect(receiptBindingOf("v_2", findings).digest).not.toBe(binding.digest);
    expect(
      receiptBindingOf("v_1", [{ ...findings[0], severity: "critical" }, findings[1]]).digest,
    ).not.toBe(binding.digest);
  });

  it("is accepted once, after the visit left, for the list the academy saw, with the session's assurance", () => {
    const base = {
      visitId: "v_1",
      stage: "left_site",
      answered: false,
      shownDigest: binding.digest,
      findings,
      signIn: "passkey",
    } as const;
    expect(checkReceipt(base)).toEqual({ ok: true, binding, assurance: "web_passkey" });
    expect(checkReceipt({ ...base, stage: "closing" }).ok).toBe(true);
    const reason = (over: object) => {
      const r = checkReceipt({ ...base, ...over });
      return r.ok ? "ok" : r.reason;
    };
    expect(reason({ answered: true })).toBe("already_answered");
    expect(reason({ stage: "on_site" })).toBe("visit_not_left");
    expect(reason({ stage: "closed" })).toBe("visit_not_left");
    expect(reason({ shownDigest: "" })).toBe("findings_changed");
    expect(reason({ findings: [findings[0]] })).toBe("findings_changed");
    expect(receiptAssuranceOf("inspector_phone")).toBe("hand_phone");
    expect(receiptAssuranceOf("native_attested")).toBe("native_attested");
    expect(receiptAssuranceOf("password")).toBe("passcode");
  });
});

/* ------------------------------------------------------------------ presence and visit rules */

describe("presence and visit rules", () => {
  it("refuses a start with the lock on unless the start stamp allowed it", () => {
    expect(startRefusalOf({ presenceLock: "on" }, undefined)).toBe("place_not_confirmed");
    expect(startRefusalOf({ presenceLock: "on" }, { startAllowed: false })).toBe(
      "place_not_confirmed",
    );
    expect(startRefusalOf({ presenceLock: "on" }, { startAllowed: true })).toBeNull();
    expect(startRefusalOf({ presenceLock: "off" }, undefined)).toBeNull();
    expect(startRefusalOf({ presenceLock: "maybe" as "on" }, undefined)).toBe(
      "place_not_confirmed",
    );
  });

  it("switches the lock on only with a device proof, and never refuses keeping or lifting it", () => {
    expect(lockRefusalOf({ presenceLock: "off" }, { presenceLock: "on" }, "simulated")).toBe(
      "simulated_proof_only",
    );
    expect(lockRefusalOf({ presenceLock: "off" }, { presenceLock: "on" }, "device")).toBeNull();
    expect(lockRefusalOf({ presenceLock: "on" }, { presenceLock: "on" }, "simulated")).toBeNull();
    expect(lockRefusalOf({ presenceLock: "on" }, { presenceLock: "off" }, "simulated")).toBeNull();
  });

  it("counts the same inspector's visits in a row and decides at the limit", () => {
    expect(visitsInARowOf(["a", "a", "b", "a"], "a")).toBe(2);
    expect(visitsInARowOf(["b", "a"], "a")).toBe(0);
    expect(visitsInARowOf([], "a")).toBe(0);
    const rules = { maxVisitsPerInspectorInARow: 2 };
    expect(inARowDecisionOf(1, rules, true)).toBe("ok");
    expect(inARowDecisionOf(2, rules, false)).toBe("warn");
    expect(inARowDecisionOf(2, rules, true)).toBe("refuse");
    expect(inARowDecisionOf(1, { maxVisitsPerInspectorInARow: Number.NaN }, true)).toBe("refuse");
  });

  it("sends the attempts notice exactly once", () => {
    const rules = { attemptsBeforeNotice: 3 };
    expect(attemptOutcomeOf(1, rules)).toEqual({ revisitSuggested: true, noticeSent: false });
    expect(attemptOutcomeOf(3, rules)).toEqual({ revisitSuggested: false, noticeSent: true });
    expect(attemptOutcomeOf(4, rules)).toEqual({ revisitSuggested: false, noticeSent: false });
  });

  it("never keeps a device time later than the server's", () => {
    expect(keptDeviceTimeMs(NOW + 5_000, NOW)).toBe(NOW);
    expect(keptDeviceTimeMs(NOW - 86_400_000, NOW)).toBe(NOW - 86_400_000);
    expect(keptDeviceTimeMs(Number.NaN, NOW)).toBe(NOW);
  });
});

/* ------------------------------------------------------------------ incidents */

describe("routing an incident", () => {
  it("routes a worry about a child to the safeguarding desk with no detail", () => {
    const route = incidentRouteOf("child_safety_worry")!;
    expect(route).toMatchObject({
      dutyOfficerException: null,
      alert: "safeguarding_alert",
      desk: "safeguarding",
      acceptsDetail: false,
      statutoryRecord: true,
    });
    expect(incidentAlertOf("child_safety_worry", "acad_1", false)).toEqual({
      signal: "safeguarding_alert",
      desk: "safeguarding",
      academy: "acad_1",
      count: 1,
      safeguarding: true,
    });
    expect(incidentFieldNotAccepted({ kind: "child_safety_worry", note: "" })).toEqual({
      field: "note",
      reason: "text_not_accepted",
    });
    expect(
      incidentFieldNotAccepted({ kind: "child_safety_worry", involved: ["athlete"], note: "x" }),
    ).toEqual({ field: "note", reason: "text_not_accepted" });
    for (const [field, value] of [
      ["actionTaken", ["first_aid_given"]],
      ["involved", ["athlete"]],
      ["ageBand", "u10"],
      ["groupKey", "u10"],
      ["where", "pitch"],
    ] as const)
      expect(
        incidentFieldNotAccepted({ kind: "child_safety_worry", [field]: value } as never),
      ).toEqual({ field, reason: "detail_not_accepted" });
    expect(
      incidentFieldNotAccepted({ kind: "child_safety_worry", involved: [], actionTaken: [] }),
    ).toBeNull();
    expect(
      incidentFieldNotAccepted({ kind: "child_safety_worry", statutoryReportMade: true }),
    ).toBeNull();
    expect(incidentFieldNotAccepted({ kind: "injury", statutoryReportMade: false })).toEqual({
      field: "statutoryReportMade",
      reason: "not_this_kind",
    });
    expect(incidentRouteOf("toString")).toBeUndefined();
  });

  it("says the duty officer was alerted only when a record waits for them", () => {
    expect(dutyOfficerAlertedOf("immediate_danger", { exceptionId: "exc_1" })).toBe(true);
    expect(dutyOfficerAlertedOf("immediate_danger", {})).toBe(false);
    expect(dutyOfficerAlertedOf("threat_to_inspector", { exceptionId: "exc_2" })).toBe(true);
    expect(dutyOfficerAlertedOf("child_safety_worry", { exceptionId: "exc_3" })).toBe(false);
    expect(dutyOfficerAlertedOf("injury", { alertDeliveredToDutyOfficer: true })).toBe(false);
    expect(dutyOfficerAlertedOf("immediate_danger", { alertDeliveredToDutyOfficer: true })).toBe(
      true,
    );
  });

  it("raises an immediate danger alert only while the authority's rule is on", () => {
    expect(incidentAlertOf("immediate_danger", "acad_1", true)).toMatchObject({
      signal: "immediate_danger",
      desk: "licensing",
      safeguarding: false,
    });
    expect(incidentAlertOf("immediate_danger", "acad_1", false)).toBeNull();
    expect(incidentAlertOf("injury", "acad_1", true)).toBeNull();
  });
});
