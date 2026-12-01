#!/usr/bin/env node
// Edge check (backlog 6.6): is `/config/bootstrap` served from the Cloudflare cache, and do
// WebSocket upgrades pass through Cloudflare to the Encore gateway? Runbook: apps/academorix/docs/src/internal/runbooks/edge.md.
//
//   API_URL=https://staging.api.academorix.com node packages/academorix/cli/bin/academorix.mjs deploy edge-check
//
// Env: EDGE_TOKEN  optional bearer session token; with it the WebSocket probe expects 101,
//                  without it a 401 from the gateway proves the upgrade reached Encore (never printed)
//      EDGE_WS_PATH  stream path to probe (default /presence)
// Two GETs and one upgrade attempt, no writes. Exit 1 when either check fails.
import https from "node:https";
import http from "node:http";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";

/** The second of two identical GETs must be a cache HIT for the edge cache to be working. */
export function classifyCache(first, second) {
  if (second === "HIT") return { ok: true, note: "served from the Cloudflare cache" };
  if (first === "DYNAMIC" && second === "DYNAMIC")
    return { ok: false, note: "DYNAMIC: no Cache Rule makes this path eligible (see the runbook)" };
  if (!second)
    return { ok: false, note: "no cf-cache-status header: the host is not behind Cloudflare" };
  return { ok: false, note: `second request was ${second}, expected HIT` };
}

/** 101 = upgraded; 401/403 without a token = the gateway answered, so Cloudflare let the upgrade through. */
export function classifyUpgrade(status, { hasToken, encore }) {
  if (status === 101) return { ok: true, note: "upgraded (101)" };
  if (!hasToken && (status === 401 || status === 403) && encore)
    return {
      ok: true,
      note: `gateway answered ${status}: upgrade reached Encore (set EDGE_TOKEN for a full 101)`,
    };
  return {
    ok: false,
    note: `got ${status}${encore ? "" : " without an Encore header (blocked at the edge?)"}`,
  };
}

async function cacheStatus(url) {
  const res = await fetch(url);
  await res.arrayBuffer();
  return res.headers.get("cf-cache-status") ?? undefined;
}

function upgrade(url, token) {
  const mod = url.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(url, {
      headers: {
        connection: "Upgrade",
        upgrade: "websocket",
        "sec-websocket-version": "13",
        "sec-websocket-key": randomBytes(16).toString("base64"),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      timeout: 10_000,
    });
    req.on("upgrade", (res, socket) => {
      socket.destroy();
      resolve({ status: res.statusCode, encore: true });
    });
    req.on("response", (res) => {
      res.resume();
      const encore = Boolean(
        res.headers["x-encore-trace-id"] || res.headers["x-powered-by"]?.includes("encore"),
      );
      resolve({ status: res.statusCode, encore });
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    req.end();
  });
}

async function main() {
  const base = (process.env.API_URL ?? "https://staging.api.academorix.com").replace(/\/$/, "");
  // Cache-busting query keeps this run's first GET a MISS without purging anything shared.
  const boot = `${base}/config/bootstrap?platform=web&version=1.0.0&edgecheck=${Date.now()}`;
  const first = await cacheStatus(boot);
  const second = await cacheStatus(boot);
  const cache = classifyCache(first, second);
  console.log(
    `${cache.ok ? "PASS" : "FAIL"} cache /config/bootstrap ${first ?? "-"} -> ${second ?? "-"}: ${cache.note}`,
  );

  const token = process.env.EDGE_TOKEN;
  const wsPath = process.env.EDGE_WS_PATH ?? "/presence";
  const r = await upgrade(new URL(base + wsPath), token).catch((e) => ({
    status: 0,
    encore: false,
    err: e,
  }));
  const ws = classifyUpgrade(r.status, { hasToken: Boolean(token), encore: r.encore });
  console.log(`${ws.ok ? "PASS" : "FAIL"} websocket ${wsPath}: ${r.err ? r.err.message : ws.note}`);
  process.exit(cache.ok && ws.ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main();
