#!/usr/bin/env node
// Load the demo world (Elite Sports Academy + Ace Tennis Club, every persona, every service's
// demo rows — the same world staging gets from POST /ops/seed-demo) into the LOCAL backend.
// Start it first with `pnpm dev` (encore run).
//
//   ACADEMORIX_DEMO_PASSWORD=<your choice, 12+ chars> pnpm --filter @academorix/backend seed:dev
//   … seed:dev -- --reset      FULL wipe of every app table first (or use
//                              tools/scripts/seed-env.sh local --reset: `encore db reset --all`)
//   … seed:dev -- --top-up     fill only the services added after the world was loaded (additive,
//                              never wipes; docs/staging.md "Top-up")
//
// The password is read from your shell and sent to your local backend only; it is never stored
// in the repo. Without it, demo accounts are passwordless (sign in with a magic link or
// POST /dev/sign-in). Accounts and what to test with each: docs/DEMO-ACCOUNTS.md.
const base = process.env.ACADEMORIX_API_URL ?? "http://localhost:4000";
const demoPassword = process.env.ACADEMORIX_DEMO_PASSWORD || undefined;
const reset = process.argv.includes("--reset");
const topUp = process.argv.includes("--top-up");
if (reset && topUp) {
  console.error("--top-up never wipes: use it without --reset.");
  process.exit(2);
}

const res = await fetch(`${base}/dev/seed-world`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    ...(demoPassword ? { demoPassword } : {}),
    ...(reset ? { reset, confirm: "local" } : {}),
    ...(topUp ? { topUp } : {}),
  }),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Seed failed (${res.status}):`, body.message ?? body);
  process.exit(1);
}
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
