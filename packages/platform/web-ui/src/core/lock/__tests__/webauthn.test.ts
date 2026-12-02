import { describe, expect, it, vi } from "vitest";

import {
  assertionToJSON,
  b64urlToBytes,
  bytesToB64url,
  getPasskeyAssertion,
  passkeysUsableHere,
  requestOptionsFromJSON,
} from "../webauthn";

/*
 * The browser half of the passkey step-up: base64url both ways, the server's options into what
 * `navigator.credentials.get` takes, the assertion back into JSON, and the page's own AbortSignal
 * handed to the browser (so leaving or switching to a code closes the sheet).
 */

const bytes = (...b: number[]) => new Uint8Array(b).buffer;

describe("webauthn helpers", () => {
  it("base64url round-trips, without padding", () => {
    const raw = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255]);
    const s = bytesToB64url(raw);
    expect(s).not.toMatch(/[+/=]/);
    expect([...b64urlToBytes(s)]).toEqual([...raw]);
    expect(bytesToB64url(b64urlToBytes("AQID"))).toBe("AQID");
  });

  it("turns the server's options into the browser's", () => {
    const o = requestOptionsFromJSON({
      challenge: "AQID",
      rpId: "academorix.com",
      timeout: 120_000,
      userVerification: "preferred",
      allowCredentials: [{ id: "BAUG", type: "public-key", transports: ["internal", "bogus"] }],
    });
    expect(bytesToB64url(o.challenge)).toBe("AQID");
    expect(o.rpId).toBe("academorix.com");
    expect(o.timeout).toBe(120_000);
    expect(o.allowCredentials?.[0]?.transports).toEqual(["internal"]);
  });

  it("turns an assertion into JSON, and refuses anything else", () => {
    const json = assertionToJSON({
      id: "cred",
      type: "public-key",
      rawId: bytes(9, 9),
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: bytes(1),
        authenticatorData: bytes(2),
        signature: bytes(3),
        userHandle: bytes(4),
      },
    });
    expect(json).toEqual({
      id: "cred",
      rawId: "CQk",
      type: "public-key",
      authenticatorAttachment: "platform",
      response: {
        clientDataJSON: "AQ",
        authenticatorData: "Ag",
        signature: "Aw",
        userHandle: "BA",
      },
    });
    expect(assertionToJSON(null)).toBeNull();
    expect(assertionToJSON({ id: "x", type: "password" })).toBeNull();
  });

  it("hands the page's AbortSignal to the browser and rejects as the browser does", async () => {
    const controller = new AbortController();
    const get = vi.fn(
      (o: CredentialRequestOptions) =>
        new Promise<unknown>((_res, rej) =>
          o.signal?.addEventListener("abort", () =>
            rej(Object.assign(new Error("aborted"), { name: "AbortError" })),
          ),
        ),
    );
    const p = getPasskeyAssertion({ challenge: "AQID" }, controller.signal, { get });
    expect(get.mock.calls[0]?.[0].signal).toBe(controller.signal);
    controller.abort();
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
  });

  it("does not open a prompt once already aborted, nor without WebAuthn", async () => {
    const get = vi.fn();
    const controller = new AbortController();
    controller.abort();
    await expect(
      getPasskeyAssertion({ challenge: "AQID" }, controller.signal, { get }),
    ).rejects.toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    await expect(
      getPasskeyAssertion({ challenge: "AQID" }, new AbortController().signal, null),
    ).rejects.toMatchObject({ name: "NotSupportedError" });
  });

  it("names no passkey to match as NotFoundError, before any browser sheet (ACA-2707)", async () => {
    const get = vi.fn();
    await expect(
      getPasskeyAssertion(
        { challenge: "AQID", allowCredentials: [] },
        new AbortController().signal,
        { get },
      ),
    ).rejects.toMatchObject({ name: "NotFoundError" });
    expect(get).not.toHaveBeenCalled();
  });

  it("a passkey needs WebAuthn and a secure context", () => {
    expect(passkeysUsableHere({ PublicKeyCredential: function () {}, isSecureContext: true })).toBe(
      true,
    );
    expect(
      passkeysUsableHere({ PublicKeyCredential: function () {}, isSecureContext: false }),
    ).toBe(false);
    expect(passkeysUsableHere({ isSecureContext: true })).toBe(false);
    expect(passkeysUsableHere(undefined)).toBe(false);
  });
});
