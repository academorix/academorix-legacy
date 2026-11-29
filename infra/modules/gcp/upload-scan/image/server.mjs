#!/usr/bin/env node
/*
 * academorix-scan HTTP front (ACA-2103 piece 2): POST /scan { objectKey, generation? }.
 *
 * Runs beside clamd and freshclam in one Cloud Run container (entrypoint.sh). Cloud Run IAM does
 * the auth (run.invoker for Encore's service account only); this server verifies nothing itself.
 * The scanner's own service account reads the object from the environment's care-files bucket
 * (objectViewer on that bucket only) and streams it to clamd INSTREAM on 127.0.0.1; nothing is
 * written anywhere. Node built-ins only (no npm dependencies). Rules and mapping: lib.mjs.
 *
 * Environment (set by Terraform, infra/stacks/academorix/app/scan):
 *   BUCKET                   the care-files bucket (required)
 *   MAX_OBJECT_BYTES         size cap, default 209715200 (200 MB)
 *   MAX_SIGNATURE_AGE_HOURS  default 24
 *   PORT                     Cloud Run's port, default 8080
 * GCS_API / METADATA_URL exist for the local smoke test only; Terraform never sets them.
 */
import { createServer } from "node:http";
import { connect } from "node:net";
import { Readable } from "node:stream";

import {
  DEFAULT_MAX_OBJECT_BYTES,
  DEFAULT_MAX_SIGNATURE_AGE_HOURS,
  MAX_BODY_BYTES,
  handleScan,
} from "./lib.mjs";

const BUCKET = process.env.BUCKET ?? "";
const MAX_OBJECT_BYTES = Number(process.env.MAX_OBJECT_BYTES ?? DEFAULT_MAX_OBJECT_BYTES);
const MAX_AGE = Number(process.env.MAX_SIGNATURE_AGE_HOURS ?? DEFAULT_MAX_SIGNATURE_AGE_HOURS);
const PORT = Number(process.env.PORT ?? 8080);
const GCS_API = process.env.GCS_API ?? "https://storage.googleapis.com";
const METADATA_URL =
  process.env.METADATA_URL ??
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token";
const CLAMD = { host: "127.0.0.1", port: 3310 };
const CHUNK = 64 * 1024;

/** One JSON line per event on stdout / stderr (Cloud Logging reads both). */
const log = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const logError = (o) => process.stderr.write(`${JSON.stringify(o)}\n`);

if (!BUCKET) {
  logError({ msg: "academorix-scan: BUCKET is not set" });
  process.exit(1);
}

// --- Google access token for the scanner's own service account (metadata server, cached) ---
let token = { value: "", until: 0 };
async function accessToken() {
  if (token.value && Date.now() < token.until) return token.value;
  const res = await fetch(METADATA_URL, {
    headers: { "Metadata-Flavor": "Google" },
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`metadata token: HTTP ${res.status}`);
  const j = await res.json();
  token = {
    value: j.access_token,
    until: Date.now() + Math.max(0, (Number(j.expires_in) || 0) - 120) * 1000,
  };
  return token.value;
}

function objectUrl(key, generation, media) {
  const q = new URLSearchParams();
  if (media) q.set("alt", "media");
  if (generation) q.set("generation", generation);
  const qs = q.toString();
  return `${GCS_API}/storage/v1/b/${encodeURIComponent(BUCKET)}/o/${encodeURIComponent(key)}${qs ? `?${qs}` : ""}`;
}

async function objectMeta(key, generation) {
  const res = await fetch(objectUrl(key, generation, false), {
    headers: { authorization: `Bearer ${await accessToken()}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`object metadata: HTTP ${res.status}`);
  const j = await res.json();
  return { size: j.size, generation: j.generation };
}

async function* objectBytes(key, generation) {
  const res = await fetch(objectUrl(key, generation, true), {
    headers: { authorization: `Bearer ${await accessToken()}` },
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok || !res.body) throw new Error(`object download: HTTP ${res.status}`);
  for await (const chunk of Readable.fromWeb(res.body)) yield Buffer.from(chunk);
}

// --- clamd over TCP on 127.0.0.1 (null-terminated "z" commands) ---
function clamdCommand(cmd, timeoutMs = 10_000) {
  return new Promise((resolve, reject) => {
    const s = connect(CLAMD);
    let out = "";
    s.setTimeout(timeoutMs, () => s.destroy(new Error("clamd timeout")));
    s.on("connect", () => s.write(`z${cmd}\0`));
    s.on("data", (d) => (out += d.toString("utf8")));
    s.on("end", () => resolve(out.replace(/\0/g, "").trim()));
    s.on("error", reject);
  });
}

function clamdScan(chunks) {
  return new Promise((resolve, reject) => {
    const s = connect(CLAMD);
    let out = "";
    let ended = false;
    s.setTimeout(100_000, () => s.destroy(new Error("clamd timeout")));
    s.on("data", (d) => (out += d.toString("utf8")));
    s.on("end", () => {
      ended = true;
      resolve(out.replace(/\0/g, "").trim());
    });
    // clamd closes early on its own stream limit: its reply still counts, write errors don't.
    s.on("error", (e) => (out ? resolve(out.replace(/\0/g, "").trim()) : reject(e)));
    s.on("connect", async () => {
      try {
        s.write("zINSTREAM\0");
        for await (const chunk of chunks) {
          for (let i = 0; i < chunk.length; i += CHUNK) {
            if (ended) return;
            const part = chunk.subarray(i, i + CHUNK);
            const len = Buffer.alloc(4);
            len.writeUInt32BE(part.length);
            if (!s.write(Buffer.concat([len, part]))) await new Promise((r) => s.once("drain", r));
          }
          if (ended) return;
        }
        s.write(Buffer.alloc(4)); // zero length: end of stream
      } catch (e) {
        s.destroy(e);
      }
    });
  });
}

const deps = {
  clamdVersion: () => clamdCommand("VERSION"),
  objectMeta,
  objectBytes,
  clamdScan,
};

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(text);
}

const server = createServer((req, res) => {
  const path = (req.url ?? "").split("?")[0];
  if (path === "/healthz" && req.method === "GET") {
    // clamd up (startup / liveness probes). Signature age is answered per scan, not here, so an
    // instance can start while freshclam catches up.
    clamdCommand("PING", 3_000)
      .then((r) => send(res, r === "PONG" ? 200 : 503, { clamd: r === "PONG" ? "up" : "down" }))
      .catch(() => send(res, 503, { clamd: "down" }));
    return;
  }
  if (path !== "/scan") return send(res, 404, { error: "not_found" });
  if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
  let raw = "";
  let tooBig = false;
  req.setEncoding("utf8");
  req.on("data", (d) => {
    if (tooBig) return;
    raw += d;
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) tooBig = true;
  });
  req.on("end", async () => {
    if (tooBig) return send(res, 400, { error: "bad_request", detail: "body too large" });
    try {
      const r = await handleScan(raw, req.headers["content-type"], deps, {
        maxObjectBytes: MAX_OBJECT_BYTES,
        maxSignatureAgeHours: MAX_AGE,
      });
      // Log the outcome only: never the object key (it can name a person's file).
      log({ msg: "scan", status: r.status, result: r.body.result ?? r.body.error });
      send(res, r.status, r.body);
    } catch (e) {
      logError({ msg: "scan failed", error: e instanceof Error ? e.message : "unknown" });
      send(res, 500, { error: "no_verdict" });
    }
  });
});

server.requestTimeout = 110_000;
server.listen(PORT, () => log({ msg: "academorix-scan listening", port: PORT }));
process.on("SIGTERM", () => server.close(() => process.exit(0)));
