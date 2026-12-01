#!/usr/bin/env node
// Load the demo world (Elite Sports Academy + Ace Tennis Club, every persona, every service's
// demo rows — the same world staging gets from POST /ops/seed-demo) into the LOCAL backend.
// Start it first with `pnpm dev` (encore run).
//
//   ACADEMORIX_DEMO_PASSWORD=<your choice, 12+ chars> pnpm --filter @academorix/backend seed:dev
//   … seed:dev -- --reset      FULL wipe of every app table first (or use
//                              packages/academorix/cli/src/core/scripts/deploy/seed-env.sh local --reset: `encore db reset --all`)
//   … seed:dev -- --top-up     fill only the services added after the world was loaded (additive,
//                              never wipes; apps/academorix/help/src/internal/runbooks/staging.md "Top-up")
//
// The password is read from your shell and sent to your local backend only; it is never stored
// in the repo. Without it, demo accounts are passwordless (sign in with a magic link or
// POST /dev/sign-in). Accounts and what to test with each: apps/academorix/help/src/internal/standards/demo-accounts.md.
const base = process.env.ACADEMORIX_API_URL ?? "http://localhost:4000";
const demoPassword = process.env.ACADEMORIX_DEMO_PASSWORD || undefined;
const reset = process.argv.includes("--reset");
const topUp = process.argv.includes("--top-up");
if (reset && topUp) {
  console.error("--top-up never wipes: use it without --reset.");
  process.exit(2);
}

// The world takes 15-30 minutes, longer than a request may stay open (a gateway cuts it, and the
// fetch client gives up after 300 s without headers): start the run, then ask for its status.
const started = await fetch(`${base}/dev/seed-world/start`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    ...(demoPassword ? { demoPassword } : {}),
    ...(reset ? { reset, confirm: "local" } : {}),
    ...(topUp ? { topUp } : {}),
  }),
});
const first = await started.json().catch(() => ({}));
if (!started.ok) {
  console.error(`Seed failed (${started.status}):`, first.message ?? first);
  process.exit(1);
}
console.log(`seed run ${first.runId} started`);
let run = first;
let lastStep = "";
let failedPolls = 0;
while (run.status === "running") {
  await new Promise((r) => setTimeout(r, 5_000));
  const poll = await fetch(`${base}/dev/seed-world/runs/${first.runId}`).catch(() => null);
  if (poll?.status === 404) {
    console.error("Seed failed: the backend does not know this run any more (it restarted?)");
    process.exit(1);
  }
  const next = poll?.ok ? await poll.json().catch(() => null) : null;
  if (!next) {
    if (++failedPolls >= 24) {
      console.error("Seed failed: the run's status could not be read");
      process.exit(1);
    }
    continue;
  }
  failedPolls = 0;
  run = next;
  if (run.currentStep && run.currentStep !== lastStep) {
    lastStep = run.currentStep;
    console.log(`  ${run.currentStep} (${run.stepsDone}/${run.stepsTotal}, ${run.durationSec} s)`);
  }
}
if (run.status !== "succeeded") {
  console.error(`Seed failed after ${run.durationSec} s: ${run.error ?? run.status}`);
  process.exit(1);
}
const body = run.result;
console.log(`seed duration: ${run.durationSec} s (${Math.round(run.durationSec / 6) / 10} min)`);
for (const t of body.tenants)
  console.log(`${t.created ? "created" : "exists "}  ${t.slug}  ${t.tenantId}`);
console.log(`${body.users} people, ${body.passwordAccounts} password accounts.`);
if (body.purge)
  console.log(
    `reset: ${body.purge.deleted} rows of ${body.purge.tenants} academies deleted in ${body.purge.services} services`,
  );
for (const s of body.steps.filter((x) => x.name !== "settle"))
  console.log(`${s.ok ? "ok  " : "FAIL"} ${s.name}: ${s.detail}`);
const c = body.coverage;
console.log(
  `coverage: ${c.withRows}/${c.tables} ${topUp ? "top-up" : "tenant-owned"} tables have rows`,
);
for (const t of c.empty) console.log(`  empty: ${t}`);
for (const t of c.unreadable) console.log(`  unreadable: ${t}`);
if (c.empty.length || c.unreadable.length || (topUp && body.steps.some((s) => !s.ok)))
  process.exitCode = 1;
