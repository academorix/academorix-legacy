import assert from "node:assert/strict";
import { test } from "node:test";

import {
  afterPasskeyRegistered,
  backupCodesText,
  enrolProblem,
  groupSecret,
  parseTotpUri,
  passkeysSupported,
} from "../enrol.function.ts";
import { encodeQr, MAX_QR_BYTES, qrPath, versionFor } from "../qr.function.ts";

test("the secret comes out of an otpauth link, and only out of one", () => {
  const uri =
    "otpauth://totp/Academorix:op%40figentra.com?secret=JBSWY3DPEHPK3PXP&issuer=Academorix";
  assert.deepEqual(parseTotpUri(uri), { uri, secret: "JBSWY3DPEHPK3PXP" });
  assert.equal(parseTotpUri("https://example.com/?secret=ABC"), null);
  assert.equal(parseTotpUri("otpauth://totp/x"), null);
  assert.equal(parseTotpUri("not a url"), null);
});

test("the key is shown in groups of four", () => {
  assert.equal(groupSecret("JBSWY3DPEHPK3PXP"), "JBSW Y3DP EHPK 3PXP");
  assert.equal(groupSecret("ABCDE"), "ABCD E");
});

test("the backup-codes file lists every code under a dated title", () => {
  const text = backupCodesText(["aaaa-bbbb", "cccc-dddd"], new Date("2026-11-10T12:00:00Z"));
  assert.equal(text, "Academorix Ops backup codes\n2026-11-10\n\naaaa-bbbb\ncccc-dddd\n");
});

test("passkeys need WebAuthn in a secure context", () => {
  assert.equal(passkeysSupported({ hasWebAuthn: true, isSecureContext: true }), true);
  assert.equal(passkeysSupported({ hasWebAuthn: true, isSecureContext: false }), false);
  assert.equal(passkeysSupported({ hasWebAuthn: false, isSecureContext: true }), false);
});

test("enrolment errors map to a line", () => {
  assert.equal(enrolProblem("invalid_credentials"), "password");
  assert.equal(enrolProblem("invalid_code"), "code");
  assert.equal(enrolProblem("rate_limited"), "rate_limited");
  assert.equal(enrolProblem("second_factor_required"), "second_factor");
  assert.equal(enrolProblem("unauthenticated"), "fresh_sign_in");
  assert.equal(enrolProblem(undefined, 0), "network");
  assert.equal(enrolProblem("unknown"), "generic");
});

test("a QR code is square, has the three finder patterns and fits an otpauth link", () => {
  const uri =
    "otpauth://totp/Academorix:ops@figentra.com?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Academorix";
  const m = encodeQr(uri);
  assert.ok(m);
  const size = m.length;
  assert.equal(size, (versionFor(uri.length) ?? 0) * 4 + 17);
  assert.ok(m.every((row) => row.length === size));
  // The finder's dark centre and its ring in each of the three corners.
  for (const [x, y] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    assert.equal(m[y]![x], true);
    assert.equal(m[y]![x + 2], false);
    assert.equal(m[y]![x + 3], true);
  }
  assert.equal(m[size - 8]![8], true); // the always-dark module
  assert.ok(qrPath(m).startsWith("M2 2"));
});

test("a QR code is refused past its capacity and sized by length", () => {
  assert.equal(encodeQr("x".repeat(MAX_QR_BYTES + 1)), null);
  assert.ok(encodeQr("x".repeat(MAX_QR_BYTES)));
  assert.equal(versionFor(1), 1);
  assert.equal(versionFor(14), 1);
  assert.equal(versionFor(15), 2);
});

test("a passkey enrolment shows the backup codes the server issued before the gate opens (ACA-2707)", () => {
  assert.equal(afterPasskeyRegistered(["aaaa-bbbb"]), "passkeyCodes");
  // The account still has unused codes: the server issued none, straight to the assertion.
  assert.equal(afterPasskeyRegistered([]), "passkey");
});
