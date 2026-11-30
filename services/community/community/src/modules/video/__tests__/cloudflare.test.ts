import { createVerify, generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  CloudflareStreamError,
  CloudflareStreamProvider,
  parseCloudflareStreamSecret,
} from "../../live/functions/cloudflare.function";

/*
 * The Cloudflare Stream adapter against a recorded-shape fake `fetch`: no network, no real
 * account. Shapes follow Cloudflare's documentation (direct creator uploads, live inputs,
 * signed tokens) as read on 2026-11-11.
 */

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const keyPem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
const ACCOUNT = "8c6048c0174bc3ae148c88792e7db5a9";
const cfg = {
  accountId: ACCOUNT,
  customerCode: "abc123",
  apiToken: "test-token",
  keyId: "kid1",
  keyPem,
};

interface Call {
  method: string;
  url: string;
  body: unknown;
  auth: string | null;
}

function harness(routes: Record<string, { status?: number; result?: unknown }>) {
  const calls: Call[] = [];
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const path = url.replace(`https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/stream`, "");
    calls.push({
      method,
      url,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      auth: new Headers(init?.headers).get("authorization"),
    });
    const r = routes[`${method} ${path}`] ?? { status: 404 };
    return new Response(JSON.stringify({ success: (r.status ?? 200) < 400, result: r.result }), {
      status: r.status ?? 200,
    });
  };
  const now = () => Date.parse("2026-11-11T10:00:00.000Z");
  return { calls, provider: new CloudflareStreamProvider(cfg, fetchImpl, now) };
}

describe("the CloudflareStream secret", () => {
  const pem64 = Buffer.from(keyPem).toString("base64");

  it("parses the one-line configuration", () => {
    expect(parseCloudflareStreamSecret(`${ACCOUNT}|abc123|tok|kid1|${pem64}`)).toMatchObject({
      accountId: ACCOUNT,
      customerCode: "abc123",
      apiToken: "tok",
      keyId: "kid1",
    });
  });

  it("anything else means video is off", () => {
    for (const bad of [
      undefined,
      "",
      "off",
      "a|b|c",
      `nope|abc123|tok|kid1|${pem64}`,
      `${ACCOUNT}|abc123|tok|kid1|bm90IGEga2V5`,
    ])
      expect(parseCloudflareStreamSecret(bad)).toBeNull();
  });
});

describe("Cloudflare Stream adapter", () => {
  it("creates a direct upload that requires signed URLs and caps the duration", async () => {
    const { calls, provider } = harness({
      "POST /direct_upload": { result: { uid: "vid1", uploadURL: "https://upload.example/vid1" } },
    });
    const up = await provider.createUpload({ tenantId: "ten_x", maxSeconds: 60 });
    expect(up).toMatchObject({ assetRef: "vid1", uploadUrl: "https://upload.example/vid1" });
    expect(calls[0]).toMatchObject({ method: "POST", auth: "Bearer test-token" });
    expect(calls[0]!.body).toMatchObject({ maxDurationSeconds: 60, requireSignedURLs: true });
  });

  it("maps the asset state and treats a missing video as failed", async () => {
    const { provider } = harness({
      "GET /ready": { result: { status: { state: "ready" }, duration: 41.7 } },
      "GET /busy": { result: { status: { state: "inprogress" }, duration: -1 } },
      "GET /bad": { result: { status: { state: "error" } } },
    });
    expect(await provider.asset("ready")).toEqual({ status: "ready", durationSeconds: 42 });
    expect(await provider.asset("busy")).toEqual({ status: "processing", durationSeconds: null });
    expect(await provider.asset("bad")).toEqual({ status: "failed", durationSeconds: null });
    expect(await provider.asset("gone")).toEqual({ status: "failed", durationSeconds: null });
  });

  it("signs playback itself: RS256, the video as subject, at most an hour, no API call", async () => {
    const { calls, provider } = harness({});
    const p = await provider.playback({ ref: "vid1", userId: "usr_a", ttlSeconds: 99_999 });
    expect(calls).toHaveLength(0);
    const m = p.url.match(
      /^https:\/\/customer-abc123\.cloudflarestream\.com\/([^/]+)\/manifest\/video\.m3u8$/,
    );
    expect(m).not.toBeNull();
    const [head, claims, sig] = m![1]!.split(".") as [string, string, string];
    const dec = (s: string) => JSON.parse(Buffer.from(s, "base64url").toString());
    expect(dec(head)).toEqual({ alg: "RS256", kid: "kid1" });
    const c = dec(claims);
    expect(c).toMatchObject({ sub: "vid1", kid: "kid1" });
    expect(c.exp - Math.floor(Date.parse("2026-11-11T10:00:00.000Z") / 1000)).toBe(3600);
    expect(new Date(p.expiresAt).getTime()).toBe(c.exp * 1000);
    expect(
      createVerify("RSA-SHA256")
        .update(`${head}.${claims}`)
        .verify(publicKey, Buffer.from(sig, "base64url")),
    ).toBe(true);
    // The viewer's id is never put in the URL or the token.
    expect(p.url).not.toContain("usr_a");
  });

  it("creates a private, recorded live input and hands back the key once", async () => {
    const { calls, provider } = harness({
      "POST /live_inputs": {
        result: {
          uid: "in1",
          rtmps: { url: "rtmps://live.example/live/", streamKey: "KEY" },
          // Cloudflare always answers a WebRTC (WHIP) publish URL too. A WHIP input is not
          // recorded and has no HLS playback (ADR 0034 §7), so it must never be handed on.
          webRTC: { url: "https://customer-abc123.cloudflarestream.com/SECRET/webRTC/publish" },
          webRTCPlayback: { url: "https://customer-abc123.cloudflarestream.com/in1/webRTC/play" },
        },
      },
    });
    const s = await provider.createStream({ tenantId: "ten_x", liveId: "clv_1" });
    // Exactly these three: the RTMPS path only, nothing about WebRTC.
    expect(s).toEqual({
      streamRef: "in1",
      ingestUrl: "rtmps://live.example/live/",
      streamKey: "KEY",
    });
    expect(JSON.stringify(s)).not.toContain("webRTC");
    expect(calls[0]!.body).toMatchObject({
      recording: { mode: "automatic", requireSignedURLs: true },
    });
  });

  it("ending disables the input and returns the latest recording", async () => {
    const { calls, provider } = harness({
      "PUT /live_inputs/in1": { result: { uid: "in1", enabled: false } },
      "GET /live_inputs/in1/videos": { result: [{ uid: "rec2" }, { uid: "rec1" }] },
    });
    expect(await provider.endStream("in1")).toEqual({ replayAssetRef: "rec2" });
    expect(calls[0]).toMatchObject({ method: "PUT", body: { enabled: false } });
  });

  it("deleting a stream deletes every recording, then the input; already-gone is fine", async () => {
    const { calls, provider } = harness({
      "GET /live_inputs/in1/videos": { result: [{ uid: "rec1" }, { uid: "rec2" }] },
      "DELETE /rec1": {},
      "DELETE /live_inputs/in1": {},
    });
    await provider.deleteStream("in1");
    expect(calls.map((c) => `${c.method} ${c.url.split("/stream")[1]}`)).toEqual([
      "GET /live_inputs/in1/videos",
      "DELETE /rec1",
      "DELETE /rec2",
      "DELETE /live_inputs/in1",
    ]);
  });

  it("a provider error carries the operation and status, never the response body", async () => {
    const { provider } = harness({
      "POST /direct_upload": { status: 403, result: { secret: "x" } },
    });
    const e = await provider.createUpload({ tenantId: "t", maxSeconds: 60 }).catch((x) => x);
    expect(e).toBeInstanceOf(CloudflareStreamError);
    expect(String(e.message)).toBe("cloudflare stream: createUpload failed (403)");
  });
});
