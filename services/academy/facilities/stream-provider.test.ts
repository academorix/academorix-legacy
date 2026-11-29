// Academorix file contract:
// Purpose: the provider boundary of cameras that stream themselves (ACA-2830, ADR 0034): a person or a phone is only
// ever shown an encrypted address (RTMPS on 443, SRT with a passphrase; never plain RTMP or WHIP); the Cloudflare
// adapter sends ids only, arms with signed recordings, stops by switching the input off, makes a new key without
// deleting recordings, purges by age and never carries a response body in an error; the fake behaves the same.
// Boundary: pure; no Encore runtime, no network (Cloudflare is a fake fetch).
// Runtime: vitest (plain)
// Governing contract: docs/adr/0034-video-provider-interface.md, docs/policies/dpia-venue-recorder-addendum-2026-11-29.md

import { describe, expect, it } from "vitest";

import { safeIngest, srtStreamId, StreamProviderError } from "./stream-provider";
import { CloudflareCameraStreams, parseStreamAccount } from "./stream-provider-cloudflare";
import { FakeCameraStreams } from "./stream-provider-fake";

const ACCOUNT = "0123456789abcdef0123456789abcdef";
const KEY = "k".repeat(28) + "7Q2F";

describe("safeIngest", () => {
  it("passes RTMPS on 443 and SRT with a passphrase, with the key's last four characters", () => {
    const out = safeIngest({
      rtmps: { url: "rtmps://live.example.com:443/live/", key: KEY },
      srt: { url: `srt://live.example.com:778?streamid=${KEY}&passphrase=abc` },
    });
    expect(out?.keyTail).toBe("7Q2F");
    expect(out?.rtmps?.url).toBe("rtmps://live.example.com:443/live/");
    expect(out?.srt?.url).toContain("passphrase=abc");
  });

  it("drops plain RTMP, WHIP and an SRT address without a passphrase", () => {
    expect(
      safeIngest({ rtmps: { url: "rtmp://live.example.com/live/", key: KEY }, srt: null }),
    ).toBeNull();
    expect(
      safeIngest({
        rtmps: { url: "https://live.example.com/webRTC/publish", key: KEY },
        srt: null,
      }),
    ).toBeNull();
    expect(
      safeIngest({ rtmps: null, srt: { url: `srt://live.example.com:778?streamid=${KEY}` } }),
    ).toBeNull();
    expect(safeIngest({ rtmps: null, srt: null })).toBeNull();
  });

  it("keeps the SRT address when RTMPS is refused, and reads its stream id", () => {
    const srt = `srt://live.example.com:778?streamid=${KEY}&passphrase=abc`;
    const out = safeIngest({ rtmps: { url: "rtmp://x/live/", key: KEY }, srt: { url: srt } });
    expect(out?.rtmps).toBeNull();
    expect(out?.keyTail).toBe("7Q2F");
    expect(srtStreamId(srt)).toBe(KEY);
    expect(srtStreamId("nonsense")).toBe("");
  });
});

describe("parseStreamAccount", () => {
  it("reads the account and token of the five-part secret, and nothing else", () => {
    expect(parseStreamAccount(`${ACCOUNT}|cust|tok|kid|cGVt`)).toEqual({
      accountId: ACCOUNT,
      apiToken: "tok",
    });
    expect(parseStreamAccount(undefined)).toBeNull();
    expect(parseStreamAccount("off")).toBeNull();
    expect(parseStreamAccount(`nothex|cust|tok|kid|cGVt`)).toBeNull();
    expect(parseStreamAccount(`${ACCOUNT}|cust||kid|cGVt`)).toBeNull();
  });
});

interface Sent {
  url: string;
  method: string;
  body: unknown;
}

function cloudflare(answer: (s: Sent) => { status: number; json?: unknown }) {
  const sent: Sent[] = [];
  const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
    const s: Sent = {
      url,
      method: init?.method ?? "GET",
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
    };
    sent.push(s);
    const a = answer(s);
    return new Response(a.json === undefined ? null : JSON.stringify(a.json), {
      status: a.status,
      headers: { "content-type": "application/json" },
    });
  };
  return {
    sent,
    p: new CloudflareCameraStreams({ accountId: ACCOUNT, apiToken: "tok" }, fetchImpl),
  };
}

const input = (uid: string, state = "disconnected") => ({
  success: true,
  result: {
    uid,
    rtmps: { url: "rtmps://live.cloudflare.com:443/live/", streamKey: KEY },
    srt: { url: "srt://live.cloudflare.com:778", streamId: KEY, passphrase: "pp" },
    status: { current: { state } },
  },
});

describe("Cloudflare live inputs", () => {
  it("creates an input switched on, not recording, with ids only in its metadata", async () => {
    const { sent, p } = cloudflare(() => ({ status: 200, json: input("uid1") }));
    expect(await p.createInput({ tenantId: "ten_1", cameraId: "vcm_1" })).toEqual({
      inputRef: "uid1",
    });
    expect(sent[0]?.method).toBe("POST");
    expect(sent[0]?.url).toBe(
      `https://api.cloudflare.com/client/v4/accounts/${ACCOUNT}/stream/live_inputs`,
    );
    expect(sent[0]?.body).toEqual({
      meta: { name: "vcm_1", tenant: "ten_1", kind: "venue_camera" },
      enabled: true,
      recording: { mode: "off" },
    });
  });

  it("reads the addresses with the SRT stream id and passphrase in the address", async () => {
    const { p } = cloudflare(() => ({ status: 200, json: input("uid1") }));
    const shown = safeIngest(await p.ingest("uid1"));
    expect(shown?.rtmps?.key).toBe(KEY);
    expect(shown?.srt?.url).toBe(`srt://live.cloudflare.com:778?streamid=${KEY}&passphrase=pp`);
  });

  it("arms with signed recordings and stops by switching the input off (a recording in progress ends)", async () => {
    const { sent, p } = cloudflare(() => ({ status: 200, json: input("uid1") }));
    await p.arm("uid1");
    await p.stop("uid1");
    await p.resume("uid1");
    expect(sent.map((s) => [s.method, s.body])).toEqual([
      [
        "PUT",
        {
          enabled: true,
          recording: { mode: "automatic", requireSignedURLs: true, timeoutSeconds: 10 },
        },
      ],
      ["PUT", { enabled: false, recording: { mode: "off" } }],
      ["PUT", { enabled: true, recording: { mode: "off" } }],
    ]);
  });

  it("reads the connection, and says null rather than guess when it can't", async () => {
    const on = cloudflare(() => ({ status: 200, json: input("uid1", "connected") }));
    expect(await on.p.connected("uid1")).toBe(true);
    const off = cloudflare(() => ({ status: 200, json: input("uid1") }));
    expect(await off.p.connected("uid1")).toBe(false);
    const down = cloudflare(() => ({ status: 500 }));
    expect(await down.p.connected("uid1")).toBeNull();
  });

  it("a new key is a new input; the old one is switched off, not deleted (its recordings stay for the 30-day rule)", async () => {
    const { sent, p } = cloudflare((s) =>
      s.method === "POST"
        ? { status: 200, json: input("uid2") }
        : { status: 200, json: input("uid1") },
    );
    expect(await p.newKey({ tenantId: "ten_1", cameraId: "vcm_1", inputRef: "uid1" })).toEqual({
      inputRef: "uid2",
    });
    expect(sent.some((s) => s.method === "DELETE")).toBe(false);
    expect(sent.at(-1)).toMatchObject({
      method: "PUT",
      body: { enabled: false, recording: { mode: "off" } },
    });
  });

  it("purges recordings older than the cutoff (and any without a date), keeps the newer ones", async () => {
    const { sent, p } = cloudflare((s) =>
      s.method === "GET"
        ? {
            status: 200,
            json: {
              success: true,
              result: [
                { uid: "old", created: "2026-10-01T00:00:00Z" },
                { uid: "new", created: "2026-11-28T00:00:00Z" },
                { uid: "nodate" },
              ],
            },
          }
        : { status: 200 },
    );
    expect(await p.purgeRecordings("uid1", new Date("2026-10-30T00:00:00Z"))).toBe(2);
    const deleted = sent.filter((s) => s.method === "DELETE").map((s) => s.url.split("/").at(-1));
    expect(deleted).toEqual(["old", "nodate"]);
  });

  it("deleting an input deletes its recordings first; a gone input is not an error", async () => {
    const { sent, p } = cloudflare((s) =>
      s.method === "GET"
        ? {
            status: 200,
            json: { success: true, result: [{ uid: "r1", created: "2026-11-01T00:00:00Z" }] },
          }
        : s.url.endsWith("/live_inputs/uid1")
          ? { status: 404 }
          : { status: 200 },
    );
    await p.deleteInput("uid1");
    expect(sent.map((s) => `${s.method} ${s.url.split("/stream")[1]}`)).toEqual([
      "GET /live_inputs/uid1/videos",
      "DELETE /r1",
      "DELETE /live_inputs/uid1",
    ]);
  });

  it("an error carries the operation and status only, never the body (which can echo a key)", async () => {
    const { p } = cloudflare(() => ({ status: 403, json: { errors: [{ message: KEY }] } }));
    const e = await p.ingest("uid1").catch((x: unknown) => x);
    expect(e).toBeInstanceOf(StreamProviderError);
    expect(String(e)).not.toContain(KEY);
    expect(e instanceof StreamProviderError ? [e.op, e.status] : null).toEqual(["ingest", 403]);
  });
});

describe("the fake", () => {
  it("records only while armed, stops by switching off, resumes unrecorded, and logs every call", async () => {
    const f = new FakeCameraStreams();
    const { inputRef } = await f.createInput({ tenantId: "ten_1", cameraId: "vcm_1" });
    f.setConnected(inputRef, true);
    expect(await f.connected(inputRef)).toBe(true);
    await f.arm(inputRef);
    expect(f.inputs.get(inputRef)?.recording).toBe(true);
    await f.stop(inputRef);
    expect(f.inputs.get(inputRef)).toMatchObject({ recording: false, enabled: false });
    expect(await f.connected(inputRef)).toBe(false);
    await f.resume(inputRef);
    expect(f.inputs.get(inputRef)).toMatchObject({ recording: false, enabled: true });
    expect(f.calls.map((c) => c.op)).toEqual([
      "createInput",
      "connected",
      "arm",
      "stop",
      "connected",
      "resume",
    ]);
  });

  it("answers refused shapes on demand, which safeIngest drops", async () => {
    const f = new FakeCameraStreams();
    const { inputRef } = await f.createInput({ tenantId: "ten_1", cameraId: "vcm_1" });
    expect(safeIngest(await f.ingest(inputRef))).not.toBeNull();
    f.ingestShape = "whip";
    expect(safeIngest(await f.ingest(inputRef))).toBeNull();
    f.ingestShape = "plain_rtmp";
    expect(safeIngest(await f.ingest(inputRef))).toBeNull();
  });

  it("purges by age and fails on demand", async () => {
    const f = new FakeCameraStreams();
    const { inputRef } = await f.createInput({ tenantId: "ten_1", cameraId: "vcm_1" });
    f.addRecording(inputRef, new Date("2026-10-01T00:00:00Z"));
    f.addRecording(inputRef, new Date("2026-11-28T00:00:00Z"));
    expect(await f.purgeRecordings(inputRef, new Date("2026-10-30T00:00:00Z"))).toBe(1);
    f.failing.add("stop");
    await expect(f.stop(inputRef)).rejects.toThrow("fake stream stop failed");
  });

  it("can take a change and still fail its answer (a timeout or a 5xx after the provider applied it)", async () => {
    const f = new FakeCameraStreams();
    const { inputRef } = await f.createInput({ tenantId: "ten_1", cameraId: "vcm_1" });
    f.failingAfter.add("arm");
    await expect(f.arm(inputRef)).rejects.toThrow("fake stream arm answer lost");
    expect(f.inputs.get(inputRef)).toMatchObject({ recording: true, enabled: true });
    f.failingAfter.add("stop");
    await expect(f.stop(inputRef)).rejects.toThrow("fake stream stop answer lost");
    expect(f.inputs.get(inputRef)).toMatchObject({ recording: false, enabled: false });
    f.reset();
    expect(f.failingAfter.size).toBe(0);
  });
});
