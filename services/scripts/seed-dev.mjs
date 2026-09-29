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

// Goals (development): people's events build development's read models asynchronously, so
// ask a few times until the athletes are there. A no-op for academies that already have goals.
for (let attempt = 1; attempt <= 10; attempt++) {
  const g = await fetch(`${base}/dev/seed-goals`, { method: "POST" });
  const gb = await g.json().catch(() => ({}));
  if (!g.ok) {
    console.error(`Goal seed failed (${g.status}):`, gb.message ?? gb);
    break;
  }
  if (gb.goals > 0 || gb.alreadySeeded > 0 || attempt === 10) {
    console.log(`${gb.goals} demo goals in ${gb.tenants} academ${gb.tenants === 1 ? "y" : "ies"}.`);
    break;
  }
  await new Promise((r) => setTimeout(r, 2000));
}

// Money history for the console's money screens (products, a promo code, wallet credit, a paid
// kit order with a return and a refund, a saved test card). A no-op for academies that have it.
{
  const m = await fetch(`${base}/dev/seed-commerce`, { method: "POST" });
  const mb = await m.json().catch(() => ({}));
  if (!m.ok) console.error(`Commerce seed failed (${m.status}):`, mb.message ?? mb);
  else console.log(`Commerce: ${mb.tenants} academ${mb.tenants === 1 ? "y" : "ies"} seeded.`);
}
