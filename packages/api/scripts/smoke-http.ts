// `pnpm --filter @academorix/api smoke:http` — end-to-end check of the HTTP adapter against a
// real `encore run`: starts the backend on its own port (default 4300, so a running dev backend
// on 4000 is untouched), loads the dev seed, signs in as a seeded owner through Better Auth
// (bearer), enters their academy, and calls http-backed and fixture-backed methods.
//
//   ACADEMORIX_DEMO_PASSWORD=… pnpm --filter @academorix/api smoke:http
//
// The password comes from your shell (the human sets it) and is only sent to the local backend;
// without it the script skips. Needs the Encore CLI + Docker. Set SMOKE_API_URL to use an
// already-running backend instead of starting one.
import { spawn, type ChildProcess } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createFixtureClient } from "../src/fixtures/index.ts";
import { createHttpClient } from "../src/http/index.ts";

const password = process.env.ACADEMORIX_DEMO_PASSWORD;
if (!password) {
  process.stdout.write("smoke:http skipped — ACADEMORIX_DEMO_PASSWORD is not set in this shell.\n");
  process.exit(0);
}

const port = Number(process.env.SMOKE_PORT ?? 4300);
const external = process.env.SMOKE_API_URL?.replace(/\/$/, "");
const base = external ?? `http://127.0.0.1:${port}`;
const servicesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../../services");

let backend: ChildProcess | null = null;
const log: string[] = [];
const step = (s: string) => process.stdout.write(`  ✓ ${s}\n`);

function fail(msg: string): never {
  process.stderr.write(`smoke:http FAILED — ${msg}\n`);
  if (log.length)
    process.stderr.write(`--- encore run (last lines) ---\n${log.slice(-30).join("")}\n`);
  backend?.kill("SIGINT");
  process.exit(1);
}

async function waitUp(timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (backend?.exitCode != null) fail(`encore run exited (${backend.exitCode})`);
    try {
      const r = await fetch(`${base}/auth/ok`);
      if (r.ok) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  fail(`backend not up on ${base} after ${timeoutMs / 1000}s`);
}

try {
  if (!external) {
    backend = spawn("encore", ["run", `--port=${port}`, "--browser=never"], {
      cwd: servicesDir,
      stdio: ["ignore", "pipe", "pipe"],
    });
    backend.stdout?.on("data", (d) => log.push(String(d)));
    backend.stderr?.on("data", (d) => log.push(String(d)));
  }
  await waitUp(240_000);
  step(`backend up at ${base}`);

  const seed = await fetch(`${base}/dev/seed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ demoPassword: password }),
  });
  if (!seed.ok) fail(`seed ${seed.status}: ${await seed.text()}`);
  step("dev seed loaded");

  const fixture = createFixtureClient({ latencyMs: 0 });
  const owner = (await fixture.demoAccounts()).find((a) => a.consoleRole === "owner");
  if (!owner) fail("no owner in the fixture demo accounts");

  // Better Auth email sign-in; the bearer plugin returns the session token in `set-auth-token`.
  const signIn = await fetch(`${base}/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3200" },
    body: JSON.stringify({ email: owner.email, password }),
  });
  if (!signIn.ok) fail(`sign-in ${signIn.status}: ${await signIn.text()}`);
  const token =
    signIn.headers.get("set-auth-token") ??
    ((await signIn.json().catch(() => ({}))) as { token?: string }).token ??
    null;
  if (!token) fail("sign-in returned no bearer token");
  step(`signed in as the seeded owner (${owner.email.replace(/^[^@]+/, "…")})`);

  let current = token;
  const api = createHttpClient({
    baseURL: base,
    auth: { kind: "bearer", token: async () => current, onToken: (t) => void (current = t) },
    fixture,
  });

  const lookup = await fetch(`${base}/identity/lookup`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: owner.email }),
  });
  const hint = ((await lookup.json()) as { workspaces?: { tenantId: string; slug: string }[] })
    .workspaces?.[0];
  const memberships = hint ? [hint] : [];
  // Lookup may withhold workspaces (no enumeration); fall back to the session's own tenant.
  const tenantId = memberships[0]?.tenantId;
  const snap = tenantId
    ? await api.switchTenant({ idempotencyKey: `smoke-${Date.now()}`, tenantId })
    : await api.tenancy();
  step(`in tenant ${snap.tenant.slug} (${snap.scopes.length} scopes, http)`);

  const again = await api.tenancy();
  if (again.tenant.id !== snap.tenant.id) fail("tenancy() disagrees with switchTenant()");
  step("tenancy() over http");

  const audit = await api.auditLog({ limit: 5 });
  step(`auditLog() over http — ${audit.items.length} events, chain ok=${audit.chain.ok}`);

  const me = await api.me();
  if (me.activeTenantId !== snap.tenant.id) fail("me() did not take the real tenant");
  step(`me() via the fixture shadow — consoleRole=${me.consoleRole}`);

  const teams = await api.adminTeams();
  step(`adminTeams() via the fixture shadow — ${teams.length} teams`);

  process.stdout.write("smoke:http passed\n");
} catch (e) {
  fail(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
} finally {
  backend?.kill("SIGINT");
}
