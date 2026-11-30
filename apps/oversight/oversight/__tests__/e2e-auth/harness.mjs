/*
 * The two servers an authority-host journey needs besides the API:
 *
 *   startWorker   the real Worker handler (apps/oversight/oversight/src/worker/index.ts) on a Node HTTP server, in front of a
 *                 built `dist` (assets with the SPA fallback). The same code wrangler runs; only the platform
 *                 differs. `ASSETS.fetch` is a static file reader, `API_ORIGIN` and `AUTH_ORIGIN` are bindings.
 *   startAuthPage the sign-in host's `/custom-host` page, played by a script: it is what the console's
 *                 `CustomHostPage` does once the person is signed in: `POST /identity/realm-host/authorize`
 *                 { host, codeChallenge } with the person's session, then back to
 *                 `<return>/auth/callback?code&state`. Everything the Worker and the API do around it is real.
 *
 * Chromium resolves `*.localhost` to the loopback address, so `http://oversight.nysa.localhost:<port>` reaches
 * these servers with that Host header.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

import worker from "../../src/worker/index.ts";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ico": "image/x-icon",
  ".txt": "text/plain",
};

/** The Worker's `ASSETS` binding over a directory: the file, else `index.html` (single-page application). */
export function staticAssets(dir) {
  return {
    async fetch(request) {
      const url = new URL(request.url);
      const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
      if (rel.includes("..")) return new Response("bad", { status: 400 });
      const read = async (file) => {
        try {
          return await readFile(join(dir, file));
        } catch {
          return null;
        }
      };
      let body = rel ? await read(rel) : null;
      let type = TYPES[extname(rel)] ?? "application/octet-stream";
      if (!body) {
        body = await read("index.html");
        type = TYPES[".html"];
      }
      return body
        ? new Response(body, { headers: { "content-type": type } })
        : new Response("no dist", { status: 404 });
    },
  };
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks);
}

/** Serve a fetch-style handler on a port. */
function serve(port, handler) {
  const server = createServer(async (req, res) => {
    try {
      const host = req.headers.host ?? `localhost:${port}`;
      const hasBody = !["GET", "HEAD"].includes(req.method ?? "GET");
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers: Object.fromEntries(
          Object.entries(req.headers).filter(
            ([k]) => !["connection", "content-length"].includes(k),
          ),
        ),
        body: hasBody ? await readBody(req) : undefined,
        redirect: "manual",
      });
      const response = await handler(request);
      const headers = {};
      response.headers.forEach((v, k) => {
        if (k !== "set-cookie") headers[k] = v;
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length) headers["set-cookie"] = cookies;
      res.writeHead(response.status, headers);
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      res.writeHead(500, { "content-type": "text/plain" });
      res.end(String(error?.stack ?? error));
    }
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

export function startWorker({ dist, port, apiOrigin, authOrigin }) {
  const env = {
    ASSETS: staticAssets(dist),
    API_ORIGIN: apiOrigin,
    AUTH_ORIGIN: authOrigin,
    ENVIRONMENT: "local",
  };
  return serve(port, (request) => worker.fetch(request, env));
}

/**
 * The sign-in host's `/custom-host` page, played. `sim.user` is who is signed in on the sign-in host (null: nobody);
 * `getParentToken(user)` gives that person's session on it; `sim.tamper` ('state') and `sim.reuseCode` make the
 * hand-back wrong on purpose.
 */
export function startAuthPage({ port, workerPort, apiOrigin, getParentToken }) {
  const sim = { user: null, tamper: null, reuseCode: null, lastCode: null, calls: [] };
  const server = serve(port, async (request) => {
    const url = new URL(request.url);
    if (url.pathname !== "/custom-host") return new Response("not found", { status: 404 });
    const host = url.searchParams.get("return") ?? "";
    const state = url.searchParams.get("state") ?? "";
    const challenge = url.searchParams.get("code_challenge") ?? "";
    sim.calls.push(Object.fromEntries(url.searchParams));
    if (!sim.user) return new Response("sign in first", { status: 401 });
    const parent = await getParentToken(sim.user);
    const res = await fetch(`${apiOrigin}/identity/realm-host/authorize`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${parent}` },
      body: JSON.stringify({ host, codeChallenge: challenge }),
    });
    if (!res.ok) return new Response("This address is not available.", { status: 404 });
    const { code } = await res.json();
    sim.lastCode = code;
    const q = new URLSearchParams({
      code: sim.reuseCode ?? code,
      state: sim.tamper === "state" ? `${state}x` : state,
    });
    return new Response(null, {
      status: 302,
      headers: { location: `http://${host}:${workerPort}/auth/callback?${q}` },
    });
  });
  return { server, sim };
}
