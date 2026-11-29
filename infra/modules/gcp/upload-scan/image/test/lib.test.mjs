/* academorix-scan: request rules, size cap, stale signatures and the verdict mapping (no cloud,
   no clamd: GCS and clamd are stubbed). Run: node --test infra/modules/gcp/upload-scan/image/test/ */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_MAX_OBJECT_BYTES,
  handleScan,
  mapClamdReply,
  parseScanRequest,
  signaturesStale,
  signatureTime,
} from "../lib.mjs";

const JSON_CT = "application/json";
const NOW = new Date("2026-11-23T12:00:00Z");
const FRESH = "ClamAV 1.5.5/28191/Mon Nov 23 01:40:12 2026";
const STALE = "ClamAV 1.5.5/28189/Sat Nov 21 09:00:00 2026";

function stub({
  version = FRESH,
  meta = { size: "11", generation: "1700000000000001" },
  chunks = [Buffer.from("hello world")],
  reply = "stream: OK",
} = {}) {
  const calls = { meta: [], bytes: [], scanned: 0 };
  return {
    calls,
    deps: {
      clamdVersion: async () => {
        if (version instanceof Error) throw version;
        return version;
      },
      objectMeta: async (k, g) => {
        calls.meta.push([k, g]);
        return meta;
      },
      objectBytes: (k, g) => {
        calls.bytes.push([k, g]);
        return (async function* () {
          for (const c of chunks) yield c;
        })();
      },
      clamdScan: async (it) => {
        for await (const c of it) calls.scanned += c.length;
        return reply;
      },
    },
  };
}
const scan = (body, s, opts = {}) =>
  handleScan(typeof body === "string" ? body : JSON.stringify(body), JSON_CT, s.deps, {
    now: NOW,
    ...opts,
  });

test("400: anything but exactly { objectKey, generation? }", async () => {
  const bad = [
    "not json",
    "[]",
    "null",
    "{}",
    { objectKey: "" },
    { objectKey: 5 },
    { objectKey: "a", extra: 1 },
    { objectKey: "a", bucket: "other-bucket" },
    { objectKey: "a", generation: 123 },
    { objectKey: "a", generation: "12x" },
    { objectKey: "a", generation: "0" },
    { objectKey: "/etc/passwd" },
    { objectKey: "a/../b" },
    { objectKey: "a\nb" },
    { objectKey: "x".repeat(1025) },
  ];
  for (const b of bad) {
    const s = stub();
    const r = await scan(b, s);
    assert.equal(r.status, 400, `${JSON.stringify(b)} must be refused`);
    assert.equal(s.calls.meta.length, 0, "a refused request never reaches the bucket");
  }
  const s = stub();
  const r = await handleScan(JSON.stringify({ objectKey: "a" }), "text/plain", s.deps, {
    now: NOW,
  });
  assert.equal(r.status, 400);
  assert.equal(
    (await handleScan("x".repeat(5000), JSON_CT, stub().deps, { now: NOW })).status,
    400,
  );
});

test("accepted request shapes", () => {
  assert.deepEqual(parseScanRequest('{"objectKey":"t/acad/f/1.pdf"}', JSON_CT), {
    objectKey: "t/acad/f/1.pdf",
    generation: null,
  });
  assert.deepEqual(
    parseScanRequest(
      '{"objectKey":"k","generation":"1700000000000001"}',
      "application/json; charset=utf-8",
    ),
    {
      objectKey: "k",
      generation: "1700000000000001",
    },
  );
});

test("503 when signatures are older than 24 h, unreadable, or clamd is down (no bucket read)", async () => {
  for (const version of [STALE, "garbage", "", new Error("ECONNREFUSED")]) {
    const s = stub({ version });
    const r = await scan({ objectKey: "k" }, s);
    assert.equal(r.status, 503, String(version));
    assert.equal(s.calls.meta.length, 0);
  }
  assert.equal(signaturesStale(FRESH, NOW), false);
  assert.equal(signaturesStale("ClamAV 1.5.5/28191/Sun Nov 22 11:59:00 2026", NOW), true);
  assert.equal(
    signatureTime("ClamAV 1.5.5/28191/Mon Nov  2 01:40:12 2026").toISOString(),
    "2026-11-02T01:40:12.000Z",
  );
});

test("over the size cap: unscannable from the metadata alone, never read", async () => {
  const s = stub({ meta: { size: String(DEFAULT_MAX_OBJECT_BYTES + 1), generation: "7" } });
  const r = await scan({ objectKey: "k" }, s);
  assert.deepEqual([r.status, r.body.result], [200, "unscannable"]);
  assert.equal(s.calls.bytes.length, 0);
  const at = stub({ meta: { size: String(DEFAULT_MAX_OBJECT_BYTES), generation: "7" } });
  assert.equal(
    (await scan({ objectKey: "k" }, at)).body.result,
    "clean",
    "exactly the cap is scanned",
  );
});

test("an object larger than its metadata said stops at the cap: unscannable, never clean", async () => {
  const s = stub({
    meta: { size: "10", generation: "7" },
    chunks: [Buffer.alloc(60), Buffer.alloc(60)],
    reply: "stream: OK",
  });
  const r = await scan({ objectKey: "k" }, s, { maxObjectBytes: 100 });
  assert.deepEqual([r.status, r.body.result], [200, "unscannable"]);
  assert.ok(s.calls.scanned <= 100);
});

test("reads exactly the requested generation, else the one the metadata named", async () => {
  const s = stub();
  await scan({ objectKey: "k", generation: "42" }, s);
  assert.deepEqual(s.calls.meta[0], ["k", "42"]);
  assert.deepEqual(s.calls.bytes[0], ["k", "42"]);
  const t = stub({ meta: { size: "1", generation: "99" } });
  await scan({ objectKey: "k" }, t);
  assert.deepEqual(t.calls.bytes[0], ["k", "99"]);
});

test("404 when the object (or that generation) is gone", async () => {
  const r = await scan({ objectKey: "k" }, stub({ meta: null }));
  assert.equal(r.status, 404);
});

test("verdict mapping: limits, encryption and broken files are unscannable; never clean", async () => {
  const cases = {
    "stream: OK": "clean",
    "stream: Eicar-Test-Signature FOUND": "infected",
    "stream: Win.Trojan.Agent-123 FOUND": "infected",
    "stream: Heuristics.Phishing.Email.SpoofedDomain FOUND": "infected",
    "stream: Heuristics.Limits.Exceeded.MaxFileSize FOUND": "unscannable",
    "stream: Heuristics.Limits.Exceeded.MaxScanSize FOUND": "unscannable",
    "stream: Heuristics.Limits.Exceeded.MaxRecursion FOUND": "unscannable",
    "stream: Heuristics.Limits.Exceeded.MaxFiles FOUND": "unscannable",
    "stream: Heuristics.Limits.Exceeded.MaxScanTime FOUND": "unscannable",
    "stream: Heuristics.Limits.Exceeded FOUND": "unscannable",
    "stream: Heuristics.Encrypted.Zip FOUND": "unscannable",
    "stream: Heuristics.Encrypted.PDF FOUND": "unscannable",
    "stream: Heuristics.Broken.Executable FOUND": "unscannable",
    "INSTREAM size limit exceeded. ERROR": "unscannable",
  };
  for (const [reply, want] of Object.entries(cases)) {
    assert.equal(mapClamdReply(reply).result, want, reply);
    const r = await scan({ objectKey: "k" }, stub({ reply }));
    assert.deepEqual([r.status, r.body.result], [200, want], reply);
  }
});

test("clamd errors and unknown replies: no verdict (500), the backend asks again", async () => {
  for (const reply of [
    "Can't allocate memory ERROR",
    "",
    "stream: something odd",
    "lstat() failed. ERROR",
  ]) {
    assert.equal(mapClamdReply(reply).retry, true, reply);
    const r = await scan({ objectKey: "k" }, stub({ reply }));
    assert.equal(r.status, 500, reply);
    assert.equal(r.body.result, undefined);
  }
});

test("a bucket error is not a verdict", async () => {
  const s = stub();
  s.deps.objectMeta = async () => {
    throw new Error("object metadata: HTTP 403");
  };
  await assert.rejects(scan({ objectKey: "k" }, s));
});
