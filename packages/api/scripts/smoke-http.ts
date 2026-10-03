// `pnpm --filter @academorix/api smoke:http` — end-to-end check of the HTTP adapter against a
// real `encore run`: starts the backend on a free port (a dev backend on 4000 is untouched),
// loads the dev seed, signs in as the seeded owner and coach, and runs the migrated methods
// over http — the contract scenarios (`src/http/contract-scenarios.ts`), coach scoping, and a
// write round trip (a session created now → the coach's register saved).
//
//   pnpm --filter @academorix/api smoke:http              run it
//   pnpm --filter @academorix/api smoke:http --record     … and re-record src/http/__recorded__/
//                                                          (the contract test replays those)
//   SMOKE_SCENARIOS=owner-safety,coach-safety …           only those scenarios (no write checks)
//
// Sign-in: with ACADEMORIX_DEMO_PASSWORD in your shell (a human sets it; it goes to the local
// backend only) the script signs in through Better Auth's email + password. Without it the
// seed makes the demo accounts passwordless and the script uses `POST /dev/sign-in`, which
// exists only on Encore's local cloud (development / test) — `not_found` anywhere else
// (services/identity/dev-sign-in.ts, guard tested in dev-sign-in.test.ts).
//
// Needs the Encore CLI + Docker. The backend runs in its own Encore infrastructure namespace
// (`smoke-http`, created on first use; SMOKE_NAMESPACE overrides) so the seed always has a world
// to load and your `default` namespace is untouched. SMOKE_API_URL uses an already-running
// backend instead; SMOKE_PORT pins the port.
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { AcademorixClient } from "../src/client.ts";
import { newIdempotencyKey } from "../src/idempotency.ts";
import { createFixtureClient } from "../src/fixtures/index.ts";
import { createHttpClient } from "../src/http/index.ts";
import { PERSONA_EMAIL, SCENARIOS, type Persona } from "../src/http/contract-scenarios.ts";
import type { Exchange, Recording } from "../src/http/recording.ts";

const here = dirname(fileURLToPath(import.meta.url));
const servicesDir = resolve(here, "../../../services");
const recordDir = resolve(here, "../src/http/__recorded__");
const record = process.argv.includes("--record");
const password = process.env.ACADEMORIX_DEMO_PASSWORD || undefined;
const external = process.env.SMOKE_API_URL?.replace(/\/$/, "");
const namespace = process.env.SMOKE_NAMESPACE ?? "smoke-http";

let backend: ChildProcess | null = null;
const log: string[] = [];
const step = (s: string) => process.stdout.write(`  ✓ ${s}\n`);

function fail(msg: string): never {
  process.stderr.write(`smoke:http FAILED — ${msg}\n`);
  if (log.length)
    process.stderr.write(`--- encore run (last lines) ---\n${log.slice(-40).join("")}\n`);
  backend?.kill("SIGINT");
  process.exit(1);
}

function check(ok: unknown, msg: string): asserts ok {
  if (!ok) fail(msg);
}

async function freePort(): Promise<number> {
  if (process.env.SMOKE_PORT) return Number(process.env.SMOKE_PORT);
  return new Promise((ok, ko) => {
    const s = createServer();
    s.once("error", ko);
    s.listen(0, "127.0.0.1", () => {
      const a = s.address();
      s.close(() => (typeof a === "object" && a ? ok(a.port) : ko(new Error("no port"))));
    });
  });
}

async function waitUp(base: string, timeoutMs: number) {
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

/** Better Auth email + password (bearer token) when the password is set, else /dev/sign-in. */
async function sessionToken(base: string, email: string): Promise<string> {
  if (password) {
    const r = await fetch(`${base}/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3200" },
      body: JSON.stringify({ email, password }),
    });
    if (!r.ok) fail(`sign-in ${r.status}: ${await r.text()}`);
    const t =
      r.headers.get("set-auth-token") ??
      ((await r.json().catch(() => ({}))) as { token?: string }).token;
    check(t, "sign-in returned no bearer token");
    return t;
  }
  const r = await fetch(`${base}/dev/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email }),
  });
  if (!r.ok) fail(`/dev/sign-in ${r.status}: ${await r.text()}`);
  return ((await r.json()) as { token: string }).token;
}

/** Arrays in a recording keep their first few elements (shape, not volume). */
function trim(v: unknown): unknown {
  if (Array.isArray(v)) return v.slice(0, 5).map(trim);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]));
  return v;
}

/** An http client for one persona; every API exchange (not /auth, not /dev) is recorded. */
async function clientFor(base: string, persona: Persona) {
  let token = await sessionToken(base, PERSONA_EMAIL[persona]);
  const exchanges: Exchange[] = [];
  const recordingFetch: typeof fetch = async (input, init) => {
    const res = await fetch(input, init);
    const url = new URL(String(input));
    if (url.pathname.startsWith("/auth/") || url.pathname.startsWith("/dev/")) return res;
    const text = await res.clone().text();
    let body: unknown = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = text;
    }
    exchanges.push({
      method: (init?.method ?? "GET").toUpperCase(),
      path: url.pathname,
      status: res.status,
      body: res.ok ? trim(body) : body,
    });
    return res;
  };
  const api = createHttpClient({
    baseURL: base,
    auth: {
      kind: "bearer",
      token: async () => token,
      onToken: (t) => void (token = t),
    },
    fetch: recordingFetch,
    fixture: createFixtureClient({ latencyMs: 0 }),
  });
  return { api, exchanges };
}

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t = Date.now();
  try {
    const out = await fn();
    step(`${label} (${Date.now() - t} ms)`);
    return out;
  } catch (e) {
    fail(`${label}: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`);
  }
}

try {
  let base = external;
  if (!base) {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    // Its own Encore infrastructure namespace: a fresh database the first time (so the seed
    // loads the whole demo world), and your `default` namespace's data is never touched.
    spawnSync("encore", ["namespace", "create", namespace], { cwd: servicesDir, stdio: "ignore" });
    backend = spawn(
      "encore",
      ["run", `--port=${port}`, "--browser=never", `--namespace=${namespace}`],
      {
        cwd: servicesDir,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    backend.stdout?.on("data", (d) => log.push(String(d)));
    backend.stderr?.on("data", (d) => log.push(String(d)));
  }
  await waitUp(base, 300_000);
  step(`backend up at ${base}`);

  const seed = await fetch(`${base}/dev/seed`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(password ? { demoPassword: password } : {}),
  });
  if (!seed.ok) fail(`seed ${seed.status}: ${await seed.text()}`);
  const seededTenants = ((await seed.json()) as { tenants?: { tenantId: string }[] }).tenants ?? [];
  step(`dev seed loaded (${password ? "password sign-in" : "passwordless → /dev/sign-in"})`);
  // Money history (products, credit, a paid kit order with a return + refund, a saved card).
  const money = await fetch(`${base}/dev/seed-commerce`, { method: "POST" });
  if (!money.ok) fail(`seed-commerce ${money.status}: ${await money.text()}`);
  const moneyOut = (await money.json()) as { errors?: string[] };
  check(!moneyOut.errors?.length, `seed-commerce: ${moneyOut.errors?.join("; ")}`);
  step(`commerce seed loaded`);
  // Operations history (announcements, a document near expiry, a form to sign, a pickup person).
  const ops = await fetch(`${base}/dev/seed-ops`, { method: "POST" });
  if (!ops.ok) fail(`seed-ops ${ops.status}: ${await ops.text()}`);
  step(`operations seed loaded (${((await ops.json()) as { seeded: number }).seeded} academies)`);
  // A league with one played fixture (competition reads, once the team read model has synced).
  await new Promise((r) => setTimeout(r, 3000));
  const comp = await fetch(`${base}/dev/seed-competition`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ tenantIds: seededTenants.map((t) => t.tenantId) }),
  });
  if (!comp.ok) fail(`seed-competition ${comp.status}: ${await comp.text()}`);
  step(`competition seed loaded (${((await comp.json()) as { seeded: number }).seeded} academies)`);

  // --- the contract scenarios ------------------------------------------------------------------
  const clock = { now: Date.now() };
  const results = new Map<string, Record<string, unknown>>();
  // SMOKE_SCENARIOS=a,b runs (and records) only those scenarios, then stops — for one lane's
  // recordings while other lanes' backends are mid-change. The full run does everything below.
  const only = process.env.SMOKE_SCENARIOS?.split(",").map((x) => x.trim());
  for (const sc of SCENARIOS) {
    if (only && !only.includes(sc.name)) continue;
    const { api, exchanges } = await clientFor(base, sc.persona);
    const out = await timed(`${sc.name} (${sc.persona})`, () => sc.run(api, clock));
    results.set(sc.name, out);
    for (const [method, value] of Object.entries(out)) {
      const backing = api.backing[method];
      check(backing === "http", `${method} is not http-backed (${backing})`);
      check(value !== undefined, `${method} returned nothing`);
    }
    if (record) {
      mkdirSync(recordDir, { recursive: true });
      const rec: Recording = {
        scenario: sc.name,
        persona: sc.persona,
        now: clock.now,
        exchanges,
      };
      writeFileSync(resolve(recordDir, `${sc.name}.json`), `${JSON.stringify(rec, null, 2)}\n`);
    }
  }
  if (record) step(`recorded ${results.size} scenarios into src/http/__recorded__/`);
  if (only) {
    process.stdout.write("smoke:http passed (SMOKE_SCENARIOS: scenarios only)\n");
    backend?.kill("SIGINT");
    process.exit(0);
  }

  // --- what the numbers say --------------------------------------------------------------------
  const owner = results.get("owner-athletes")!;
  const coach = results.get("coach-day")!;
  const ownerAthletes = owner.adminAthletes as readonly { athlete: { id: string } }[];
  const coachAthletes = coach.adminAthletes as readonly {
    athlete: { id: string };
    teams: readonly { id: string }[];
  }[];
  const coachMe = coach.me as Awaited<ReturnType<AcademorixClient["me"]>>;
  check(coachMe.consoleRole === "coach", `coach consoleRole is ${coachMe.consoleRole}`);
  const coachTeams = new Set(
    coachMe.grants
      .filter((g) => g.role === "coach" || g.role === "head_coach")
      .map((g) => g.scopePath),
  );
  check(coachTeams.size > 0, "the seeded coach holds no team grants");
  check(
    coachAthletes.length > 0 && coachAthletes.length < ownerAthletes.length,
    `coach sees ${coachAthletes.length} of ${ownerAthletes.length} athletes`,
  );
  step(
    `coach scoping: ${coachAthletes.length} of ${ownerAthletes.length} athletes, ${coachTeams.size} team grants`,
  );
  const households = owner.adminHouseholds as { total: number; items: unknown[] };
  step(`households: ${households.total} (first page ${households.items.length})`);

  // --- writes: owner creates a session now on a coached team; the coach saves the register ------
  const o = await clientFor(base, "owner");
  const c = await clientFor(base, "coach");
  await o.api.me(); // a fresh session enters its academy on the first me(), as the apps do
  await c.api.me();
  const teamId = coachAthletes[0]!.teams[0]!.id;
  // A wall time in the academy's zone, 15 minutes from now (the register opens 30 before).
  const zone = (results.get("owner-schedule")!.scheduleBoard as { timeZone: string }).timeZone;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(new Date(Date.now() + 15 * 60_000))
      .map((p) => [p.type, p.value]),
  );
  const startLocal = `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
  // Any coach of the team who is free now (a session with athletes needs one; a repeat run
  // within the hour must not double-book the first).
  const board = results.get("owner-schedule")!.scheduleBoard as {
    teams: { id: string; coachStaffIds: string[] }[];
  };
  const candidates = [
    ...(coachMe.staffId ? [coachMe.staffId] : []),
    ...(board.teams.find((t) => t.id === teamId)?.coachStaffIds ?? []),
  ];
  let created: Awaited<ReturnType<AcademorixClient["createSessions"]>> | null = null;
  for (const staffId of new Set(candidates)) {
    created = await o.api
      .createSessions({
        idempotencyKey: newIdempotencyKey(),
        teamId: teamId as never,
        kind: "training",
        title: "Smoke session",
        startLocal,
        durationMinutes: 20,
        resourceIds: [],
        coachStaffIds: [staffId as never],
        recurrence: null,
        skipBreaks: false,
        rsvp: {
          required: false,
          opensDaysBefore: 7,
          closesHoursBefore: 0,
          reminderHoursBefore: null,
        },
        acknowledgeWarnings: true,
      })
      .catch(() => null);
    if (created?.eventIds.length) break;
  }
  check(created?.eventIds.length, "createSessions: no coach of the team was free");
  step(`createSessions (owner, a session on a coached team in 15 min)`);
  const eventId = created.eventIds[0]!;
  const sheet = await timed("attendance (coach)", () => c.api.attendance(eventId as never));
  const saved = await timed("saveAttendance (coach, draft)", () =>
    c.api.saveAttendance({
      idempotencyKey: newIdempotencyKey(),
      eventId: eventId as never,
      marks: sheet.marks.slice(0, 1).map((m) => ({ ...m, status: "late" as const })),
      version: sheet.version,
      submit: false,
    }),
  );
  check(saved.version === sheet.version + 1, `register version ${saved.version}`);
  const detail = await timed("event (coach) shows the saved register", () =>
    c.api.event(eventId as never),
  );
  check(detail.attendance?.version === saved.version, "event().attendance is not the register");

  process.stdout.write("smoke:http passed\n");
} catch (e) {
  fail(e instanceof Error ? `${e.name}: ${e.message}` : String(e));
} finally {
  backend?.kill("SIGINT");
}
