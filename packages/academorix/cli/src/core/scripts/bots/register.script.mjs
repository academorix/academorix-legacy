// Owner-run registration listener behind register.sh (apps/academorix/help/src/internal/runbooks/bots.md). Never run by an agent.
// Receives GitHub manifest-flow and Linear OAuth codes on http://localhost:8787, exchanges them and
// stores the results in Infisical /agents. Values are never printed or left on disk.
import { createSign, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.FIGBOT_ROOT;
const PORT = 8787;
const ORG = "figentra";
const PRODUCTS = ["academorix", "figentra", "retail-os", "legal-os"];
const keyOf = (p) => p.toUpperCase().replaceAll("-", "_");

const log = (m) => process.stdout.write(`${m}\n`);
const fail = (m) => {
  console.error(`register: ${m}`);
  process.exit(1);
};

/** Store a value at /agents via a 0600 file in a 0700 temp dir; the file is zeroed and removed at once. */
function store(name, value) {
  const dir = mkdtempSync(join(tmpdir(), "figbot-")); // mkdtemp creates the directory 0700
  const file = join(dir, "v");
  try {
    writeFileSync(file, value, { mode: 0o600 });
    const r = spawnSync(
      "infisical",
      ["secrets", "set", `${name}=@${file}`, "--path", "/agents", "--silent"],
      {
        cwd: ROOT,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    if (r.status !== 0)
      fail(`infisical secrets set ${name} failed (exit ${r.status}); check: infisical login`);
  } finally {
    try {
      writeFileSync(file, Buffer.alloc(Buffer.byteLength(value)));
    } catch {}
    rmSync(dir, { recursive: true, force: true });
  }
  log(`stored ${name}`);
}

function readSecret(name) {
  const r = spawnSync(
    "infisical",
    ["secrets", "get", name, "--path", "/agents", "--silent", "--plain"],
    {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    },
  );
  const v = r.stdout?.trim();
  if (r.status !== 0 || !v) fail(`${name} not set in Infisical /agents`);
  return v;
}

const b64url = (s) => Buffer.from(s).toString("base64url");
function appJwt(appId, pem) {
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify({ iat: now - 60, exp: now + 540, iss: String(appId) }))}`;
  return `${unsigned}.${createSign("RSA-SHA256").update(unsigned).sign(pem, "base64url")}`;
}

async function github(path, { method = "GET", token } = {}) {
  const r = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "figbot-register",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`GitHub ${method} ${path}: ${r.status} ${j.message ?? ""}`);
  return j;
}

/** Poll the app's installations until the org installs it (15 min), then store the id. */
async function storeInstallation(product, appId, pem, slug) {
  log(`install ${slug} on the ${product} repos: https://github.com/apps/${slug}/installations/new`);
  log(
    "waiting for the installation (Ctrl-C to stop; rerun: packages/academorix/cli/src/core/scripts/bots/register.sh github-install " +
      product +
      ")",
  );
  for (let i = 0; i < 180; i++) {
    const list = await github("/app/installations", { token: appJwt(appId, pem) });
    const inst = list.find((x) => x.account?.login?.toLowerCase() === ORG);
    if (inst) return store(`FIGBOT_${keyOf(product)}_GH_INSTALLATION_ID`, String(inst.id));
    await new Promise((r) => setTimeout(r, 5000));
  }
  fail(`no installation of ${slug} on ${ORG} after 15 minutes`);
}

const page = (res, status, text) => {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(text);
};

function listen(handler) {
  const server = createServer((req, res) =>
    handler(new URL(req.url, `http://localhost:${PORT}`), res, server).catch((e) => {
      page(res, 500, "failed — see the terminal");
      fail(e.message);
    }),
  );
  server.listen(PORT, "127.0.0.1");
  return server;
}

const [mode, ...args] = process.argv.slice(2);

if (mode === "github") {
  const wanted = new Set(args.length ? args : PRODUCTS);
  for (const p of wanted) if (!PRODUCTS.includes(p)) fail(`unknown product ${p}`);
  let busy = Promise.resolve(); // one product at a time so the terminal output stays in order
  listen(async (url, res, server) => {
    if (url.pathname === "/" || url.pathname === "/create-github-apps.html") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(readFileSync(join(HERE, "../../../config/bots/create-github-apps.html")));
    }
    const m = url.pathname.match(/^\/(github-app-[a-z-]+\.json)$/);
    if (m && PRODUCTS.some((p) => m[1] === `github-app-${p}.json`)) {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(readFileSync(join(HERE, m[1])));
    }
    if (url.pathname !== "/github") return page(res, 404, "not found");
    const product = url.searchParams.get("state");
    const code = url.searchParams.get("code");
    if (!wanted.has(product) || !code || !/^[\w-]+$/.test(code))
      return page(res, 400, "unexpected callback");
    wanted.delete(product);
    page(
      res,
      200,
      `${product}: received. Follow the terminal (install the app on the ${product} repos).`,
    );
    busy = busy
      .then(async () => {
        const app = await github(`/app-manifests/${code}/conversions`, { method: "POST" });
        const expected = `${product}-bot`;
        if (app.slug !== expected)
          console.error(
            `register: warning: GitHub gave slug ${app.slug}, figbot expects ${expected} — update figbot's product table`,
          );
        const k = keyOf(product);
        store(`FIGBOT_${k}_GH_APP_ID`, String(app.id));
        store(`FIGBOT_${k}_GH_PRIVATE_KEY`, app.pem);
        await storeInstallation(product, app.id, app.pem, app.slug);
        if (!wanted.size) server.close(); // queued products still finish
      })
      .catch((e) => fail(e.message));
  });
  log(`open http://localhost:${PORT}/ and click Create for: ${[...wanted].join(", ")}`);
} else if (mode === "github-install") {
  const [product] = args;
  if (!PRODUCTS.includes(product))
    fail(`usage: register.sh github-install <${PRODUCTS.join("|")}>`);
  const k = keyOf(product);
  const appId = readSecret(`FIGBOT_${k}_GH_APP_ID`);
  const pem = readSecret(`FIGBOT_${k}_GH_PRIVATE_KEY`);
  const app = await github("/app", { token: appJwt(appId, pem) });
  await storeInstallation(product, appId, pem, app.slug);
} else if (mode === "linear") {
  const { FIGBOT_LINEAR_CLIENT_ID: clientId, FIGBOT_LINEAR_CLIENT_SECRET: clientSecret } =
    process.env;
  if (!clientId || !clientSecret) fail("client id/secret missing (register.sh prompts for them)");
  const redirect = `http://localhost:${PORT}/callback`;
  const state = randomBytes(16).toString("hex");
  const authorize = new URL("https://linear.app/oauth/authorize");
  for (const [k, v] of Object.entries({
    client_id: clientId,
    redirect_uri: redirect,
    response_type: "code",
    scope: "read,write,issues:create,comments:create",
    actor: "app",
    state,
    prompt: "consent",
  }))
    authorize.searchParams.set(k, v);
  listen(async (url, res, server) => {
    if (url.pathname !== "/callback") return page(res, 404, "not found");
    if (url.searchParams.get("state") !== state) return page(res, 400, "state mismatch");
    const code = url.searchParams.get("code");
    if (!code)
      return page(
        res,
        400,
        `Linear returned no code: ${url.searchParams.get("error") ?? "unknown"}`,
      );
    const r = await fetch("https://api.linear.app/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        redirect_uri: redirect,
        client_id: clientId,
        client_secret: clientSecret,
        grant_type: "authorization_code",
      }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) {
      page(res, 500, "token exchange failed — see the terminal");
      fail(`Linear token exchange: ${r.status} ${j.error ?? ""}`);
    }
    store("FIGBOT_LINEAR_TOKEN", j.access_token);
    if (j.expires_in)
      log(
        `note: Linear says this token expires in ${Math.round(j.expires_in / 3600)} h — rerun register.sh linear then`,
      );
    page(res, 200, "Linear: stored. You can close this tab.");
    server.close();
  });
  log(`open this URL and approve "Figentra Bot" for the workspace:\n${authorize}`);
} else {
  fail("usage: register.sh github [product…] | github-install <product> | linear");
}
