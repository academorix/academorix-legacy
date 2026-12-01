import { describe, expect, it } from "vitest";

import { createHttpClient } from "../client";
import { DEFAULT_HTTP_SERVICES } from "../routes";

/*
 * The phone side of the workforce contract (W5, ACA-1975, ACA-2486) and the inspection handshake's
 * confirm, through the real HTTP client: each method reaches its endpoint with the right verb, path,
 * body and Idempotency-Key, and never sends a tenant, a scope or a coordinate.
 */

const BASE = "http://api.test";

interface Call {
  url: string;
  method: string;
  headers: Headers;
  body: unknown;
}

function client(answer: unknown) {
  const calls: Call[] = [];
  const fetchDouble = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    calls.push({
      url: String(input),
      method: init?.method ?? "GET",
      headers: new Headers(init?.headers),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    });
    return new Response(JSON.stringify(answer), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const api = createHttpClient({
    baseURL: `${BASE}/`,
    auth: { kind: "cookie" },
    fetch: fetchDouble,
    retry: { sleep: async () => undefined, random: () => 0.5 },
  });
  return { api, calls };
}

const DEVICE = {
  id: "wdv_1",
  staffId: "usr_1",
  label: "Lina's iPhone",
  platform: "ios",
  fingerprint: "0123456789abcdef",
  status: "requested",
  requestedAt: "2026-11-29T08:00:00.000Z",
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  canDecide: false,
  canRevoke: false,
};

const CLOCK = {
  id: "wce_1",
  staffId: "usr_1",
  shiftId: null,
  kind: "in",
  method: "own_phone",
  at: "2026-11-29T08:01:00.000Z",
  phoneSeenAt: "2026-11-29T08:01:00.000Z",
  recordedOffline: false,
  atVenue: null,
  distanceM: null,
  flags: ["weak_location"],
  reason: null,
  enteredBy: null,
  proof: { proofId: "wpp_1", deviceId: "wdv_1", verified: true, at: "2026-11-29T08:00:59.000Z" },
  createdAt: "2026-11-29T08:01:00.000Z",
};

const only = (calls: readonly Call[]): Call => {
  expect(calls).toHaveLength(1);
  const [call] = calls;
  if (!call) throw new Error("no call");
  return call;
};

describe("workforce phone routes (ACA-2486)", () => {
  it("lists the caller's own phones with no staff id", async () => {
    const { api, calls } = client({ items: [DEVICE] });
    const r = await api.workforceDevices();
    const call = only(calls);
    expect(call.method).toBe("GET");
    const url = new URL(call.url);
    expect(url.pathname).toBe("/workforce/devices");
    expect(url.searchParams.has("staffId")).toBe(false);
    expect(r.items[0]?.fingerprint).toBe("0123456789abcdef");
  });

  it("narrows a manager's read to their own phones with their staff id", async () => {
    // A branch manager holds workforce.view: with no staff id the server answers everyone's phones
    // in reach, so the work-phone screen sends the signed-in person's own id.
    const { api, calls } = client({ items: [{ ...DEVICE, staffId: "usr_manager" }] });
    await api.workforceDevices({ staffId: "usr_manager" });
    const url = new URL(only(calls).url);
    expect(url.pathname).toBe("/workforce/devices");
    expect(url.searchParams.get("staffId")).toBe("usr_manager");
    expect(url.searchParams.has("tenantId")).toBe(false);
  });

  it("asks to bind this phone with only the label, platform and public key", async () => {
    const { api, calls } = client(DEVICE);
    await api.askWorkforceDevice({
      idempotencyKey: "k-ask",
      label: "Lina's iPhone",
      platform: "ios",
      publicKey: "BPublicHalfOfTheKey_base64url",
    });
    const call = only(calls);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/workforce/devices`);
    expect(call.headers.get("idempotency-key")).toBe("k-ask");
    expect(call.body).toEqual({
      label: "Lina's iPhone",
      platform: "ios",
      publicKey: "BPublicHalfOfTheKey_base64url",
    });
  });

  it("ends a phone with its id in the path", async () => {
    const { api, calls } = client({ ...DEVICE, status: "revoked" });
    await api.revokeWorkforceDevice({ idempotencyKey: "k-stop", id: "wdv_1" });
    const call = only(calls);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/workforce/devices/wdv_1/revoke`);
    expect(call.headers.get("idempotency-key")).toBe("k-stop");
  });

  it("asks for a challenge for a purpose, with no subject for the clock", async () => {
    const { api, calls } = client({
      id: "wpc_1",
      deviceId: "wdv_1",
      purpose: "clock_in",
      subject: null,
      expiresAt: "2026-11-29T08:01:00.000Z",
      text: "academorix-presence:v1|…",
    });
    const r = await api.requestWorkforcePresenceChallenge({
      idempotencyKey: "k-ch",
      purpose: "clock_in",
    });
    const call = only(calls);
    expect(call.url).toBe(`${BASE}/workforce/presence/challenge`);
    expect(call.body).toEqual({ purpose: "clock_in" });
    expect(r.text).toBe("academorix-presence:v1|…");
  });

  it("sends the signature over the challenge and reads a yes / no", async () => {
    const { api, calls } = client({
      id: "wpp_1",
      staffId: "usr_1",
      method: "device",
      verified: true,
      deviceId: "wdv_1",
      purpose: "clock_in",
      subject: null,
      at: "2026-11-29T08:00:59.000Z",
      spent: false,
    });
    const r = await api.proveWorkforcePresence({
      idempotencyKey: "k-pr",
      challengeId: "wpc_1",
      signature: "MEUCIQDsignature_base64url",
    });
    const call = only(calls);
    expect(call.url).toBe(`${BASE}/workforce/presence/proof`);
    expect(call.headers.get("idempotency-key")).toBe("k-pr");
    expect(call.body).toEqual({ challengeId: "wpc_1", signature: "MEUCIQDsignature_base64url" });
    expect(r.verified).toBe(true);
  });

  it("clocks in with the proof id and no coordinate", async () => {
    const { api, calls } = client(CLOCK);
    const r = await api.clockWorkforce({
      idempotencyKey: "k-clock",
      kind: "in",
      phoneSeenAt: "2026-11-29T08:01:00.000Z",
      proofId: "wpp_1",
    });
    const call = only(calls);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/workforce/clock`);
    expect(call.body).toEqual({
      kind: "in",
      phoneSeenAt: "2026-11-29T08:01:00.000Z",
      proofId: "wpp_1",
    });
    expect(call.body).not.toHaveProperty("lat");
    expect(r.proof?.verified).toBe(true);
  });

  it("reads the caller's latest clock event", async () => {
    const { api, calls } = client({ items: [CLOCK], nextCursor: null });
    const r = await api.workforceClock({ limit: 1 });
    const call = only(calls);
    expect(call.method).toBe("GET");
    expect(call.url).toBe(`${BASE}/workforce/clock?limit=1`);
    expect(r.items[0]?.kind).toBe("in");
  });

  it("reads a manager's own latest clock event with their staff id", async () => {
    // Without it a workforce.view holder gets a colleague's latest event, and the clock screen
    // would offer Clock out with no open clock-in.
    const { api, calls } = client({
      items: [{ ...CLOCK, staffId: "usr_manager" }],
      nextCursor: null,
    });
    const r = await api.workforceClock({ staffId: "usr_manager", limit: 1 });
    const url = new URL(only(calls).url);
    expect(url.pathname).toBe("/workforce/clock");
    expect(url.searchParams.get("staffId")).toBe("usr_manager");
    expect(url.searchParams.get("limit")).toBe("1");
    expect(r.items[0]?.staffId).toBe("usr_manager");
  });
});

describe("inspection handshake confirm (ACA-1975, ACA-2486)", () => {
  it("is switched on by default", () => {
    expect(DEFAULT_HTTP_SERVICES).toContain("handshake");
  });

  it("sends the code, the representative and the presence proof id, and no key header", async () => {
    const { api, calls } = client({
      handshakeId: "ohs_1",
      phase: "start",
      confirmedAt: "2026-11-29T09:00:00.000Z",
      representative: { role: "manager", displayName: "Lina Haddad" },
      presence: { method: "device", verified: true, at: "2026-11-29T08:59:50.000Z" },
    });
    const r = await api.confirmInspectionHandshake({
      idempotencyKey: "k-visit",
      code: "12345678",
      representative: { role: "manager", displayName: "Lina Haddad" },
      presenceProofId: "wpp_2",
    });
    const call = only(calls);
    expect(call.method).toBe("POST");
    expect(call.url).toBe(`${BASE}/inspections/handshake/confirm`);
    expect(call.body).toEqual({
      code: "12345678",
      representative: { role: "manager", displayName: "Lina Haddad" },
      presenceProofId: "wpp_2",
    });
    expect(call.headers.get("idempotency-key")).toBeNull();
    expect(r.presence?.verified).toBe(true);
  });

  it("confirms without a proof when none was made", async () => {
    const { api, calls } = client({
      handshakeId: "ohs_1",
      phase: "start",
      confirmedAt: "2026-11-29T09:00:00.000Z",
      representative: { role: "reception", displayName: "Omar" },
    });
    await api.confirmInspectionHandshake({
      idempotencyKey: "k-visit-2",
      code: "87654321",
      representative: { role: "reception", displayName: "Omar" },
    });
    expect(only(calls).body).toEqual({
      code: "87654321",
      representative: { role: "reception", displayName: "Omar" },
    });
  });
});
