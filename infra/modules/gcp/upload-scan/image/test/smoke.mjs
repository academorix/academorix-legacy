#!/usr/bin/env node
/*
 * academorix-scan container smoke test (ACA-2103 piece 2): the real image with the real clamd, a
 * fake bucket and a fake metadata server on this machine. No cloud access. Needs docker.
 *   node infra/modules/gcp/upload-scan/image/test/smoke.mjs <image>
 * Checks: EICAR → infected; a text file → clean; a zip nested past MaxRecursion → unscannable;
 * an object over the 200 MB cap → unscannable without being read; a bad body → 400; no object → 404.
 * The start-up freshclam is skipped here (no mirror traffic from CI) and the signature-age limit is
 * relaxed, since the signatures bundled in a pinned image age; the age rule is covered by lib.test.mjs.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";

const image = process.argv[2];
if (!image) throw new Error("usage: smoke.mjs <image>");

// EICAR test string, assembled so this file is not itself detected.
const eicar = Buffer.from(
  ["X5O!P%@AP[4\\PZX54(P^)7CC)7}$", "EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"].join(""),
);

/** A minimal stored zip with one entry. */
function zip(name, data) {
  const crc = crc32(data);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(n.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(n.length, 28);
  const cdOffset = local.length + n.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + n.length, 12);
  end.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, n, data, central, n, end]);
}
function crc32(buf) {
  let c = ~0;
  for (const b of buf) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}
let nested = Buffer.from("deep");
for (let i = 0; i < 25; i++) nested = zip(`level${i}.zip`, nested);

const objects = {
  "eicar.txt": { body: eicar },
  "hello.txt": { body: Buffer.from("hello from academorix\n") },
  "nested.zip": { body: nested },
  "huge.bin": { body: Buffer.alloc(0), size: String(300 * 1024 * 1024) },
};
let bytesServedForHuge = 0;

const fake = createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/token") {
    res.writeHead(200, { "content-type": "application/json" });
    return res.end(
      JSON.stringify({ access_token: "fake", expires_in: 3600, token_type: "Bearer" }),
    );
  }
  const m = /^\/storage\/v1\/b\/smoke\/o\/(.+)$/.exec(u.pathname);
  const key = m && decodeURIComponent(m[1]);
  const o = key && objects[key];
  if (!o) {
    res.writeHead(404);
    return res.end("{}");
  }
  if (u.searchParams.get("alt") === "media") {
    if (key === "huge.bin") bytesServedForHuge++;
    res.writeHead(200, { "content-type": "application/octet-stream" });
    return res.end(o.body);
  }
  res.writeHead(200, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      name: key,
      size: o.size ?? String(o.body.length),
      generation: "1700000000000001",
    }),
  );
});
await new Promise((r) => fake.listen(0, "127.0.0.1", r));
const fakePort = fake.address().port;
const port = 18000 + Math.floor(Math.random() * 1000);

const name = `academorix-scan-smoke-${process.pid}`;
const run = spawnSync(
  "docker",
  [
    "run",
    "-d",
    "--rm",
    "--name",
    name,
    "--network",
    "host",
    "-e",
    "BUCKET=smoke",
    "-e",
    `PORT=${port}`,
    "-e",
    "MAX_SIGNATURE_AGE_HOURS=876000",
    "-e",
    `GCS_API=http://127.0.0.1:${fakePort}`,
    "-e",
    `METADATA_URL=http://127.0.0.1:${fakePort}/token`,
    "--entrypoint",
    "/sbin/tini",
    image,
    "--",
    "sh",
    "-c",
    "clamd --config-file=/etc/clamav/clamd.conf & exec node /app/server.mjs",
  ],
  { encoding: "utf8" },
);
assert.equal(run.status, 0, run.stderr);
const base = `http://127.0.0.1:${port}`;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    up = await fetch(`${base}/healthz`).then(
      (r) => r.ok,
      () => false,
    );
  }
  assert.ok(up, "clamd did not come up in 4 minutes");
  const post = async (body, ct = "application/json") => {
    const r = await fetch(`${base}/scan`, {
      method: "POST",
      headers: { "content-type": ct },
      body,
    });
    return { status: r.status, body: await r.json() };
  };
  const scan = (objectKey) => post(JSON.stringify({ objectKey }));
  assert.deepEqual(await scan("eicar.txt"), { status: 200, body: { result: "infected" } });
  assert.deepEqual(await scan("hello.txt"), { status: 200, body: { result: "clean" } });
  assert.deepEqual(await scan("nested.zip"), { status: 200, body: { result: "unscannable" } });
  const huge = await scan("huge.bin");
  assert.deepEqual([huge.status, huge.body.result], [200, "unscannable"]);
  assert.equal(bytesServedForHuge, 0, "an object over the cap is never read");
  assert.equal((await post('{"objectKey":"hello.txt","bucket":"x"}')).status, 400);
  assert.equal((await post("{}", "text/plain")).status, 400);
  assert.equal((await scan("missing.txt")).status, 404);
  assert.equal((await fetch(`${base}/scan`)).status, 405);
  process.stdout.write("academorix-scan smoke: all checks passed\n");
} catch (e) {
  process.stderr.write(spawnSync("docker", ["logs", name], { encoding: "utf8" }).stdout);
  throw e;
} finally {
  spawnSync("docker", ["rm", "-f", name]);
  fake.close();
}
