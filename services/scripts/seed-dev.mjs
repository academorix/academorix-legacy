#!/usr/bin/env node
// Load the fixture world (Elite Sports Academy + Ace Tennis Club, demo accounts, memberships,
// grants) into the LOCAL backend. Start it first with `pnpm dev` (encore run).
//
//   ACADEMORIX_DEMO_PASSWORD=<your choice, 12+ chars> pnpm --filter @academorix/backend seed:dev
//
// The password is read from your shell and sent to your local backend only; it is never stored
// in the repo. Without it, demo accounts are passwordless (sign in with a magic link).
const base = process.env.ACADEMORIX_API_URL ?? "http://localhost:4000";
const demoPassword = process.env.ACADEMORIX_DEMO_PASSWORD || undefined;

const res = await fetch(`${base}/dev/seed`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(demoPassword ? { demoPassword } : {}),
});
const body = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Seed failed (${res.status}):`, body.message ?? body);
  process.exit(1);
}
for (const t of body.tenants)
  console.log(
    `${t.created ? "created" : "exists "}  ${t.slug}  ${t.tenantId}  (${t.nodes} scope nodes)`,
  );
console.log(`${body.users.length} users, ${body.grants} grants.`);
for (const u of body.users) console.log(`  ${u.email}`);
