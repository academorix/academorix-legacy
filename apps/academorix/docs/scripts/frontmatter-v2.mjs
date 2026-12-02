// Move every Help Centre article to frontmatter v2 (docs plan section 6, ACA-2683; the fields are in
// apps/academorix/docs/src/internal/standards/docs-frontmatter.md and lib/frontmatter.ts checks them). No article text changes:
// only the frontmatter block, rewritten in the standard field order.
//
//   node scripts/frontmatter-v2.mjs           rewrite each article that lacks a v2 field (a second
//                                             run writes nothing)
//   node scripts/frontmatter-v2.mjs --check   exit 1 when an article still lacks a v2 field
//
// For each English article the table below gives the module (`status`), the permission, where the
// reader does it (`appliesTo`) and the files its claims come from (`sources`, read from the code on
// 29 Nov 2026 at the area level; the Docs checker narrows them page by page in phase 1). `product`
// and `section` are the page's folders; `shots` are the `<Screenshot id>`s on the page; `updated`
// is the day git last saw the file's text change (a pure move does not count); `assistant` keeps
// the old `assistant: false`. Every page starts at `review: pending`: no page has had the human
// review of owner decision 7 yet. Arabic and Russian files take their English page's values, with
// their own `updated` day.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const app = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(app, "../../..");
const content = join(app, "src", "content", "docs");
const DASH = "apps/academorix/console/src/components/dashboard";
const MOBILE = "apps/academorix/mobile/src/app";
const ROLES = "packages/academorix/iam/src/core/permissions/roles.ts";

/** English article (under content/docs, no extension) → [status, permission, appliesTo, sources]. */
const PAGES = {
  index: [
    "none",
    "none",
    ["console", "app"],
    ["apps/academorix/docs/src/functions/guides.function.ts"],
  ],
  "academorix/attendance/registers": [
    "attendance",
    "attendance.take",
    ["console", "app"],
    [
      `${DASH}/registers/registers-view.tsx`,
      `${DASH}/schedule/attendance-correction.tsx`,
      "services/academorix/attendance/src/modules/attendance/actions/api.action.ts",
    ],
  ],
  "academorix/communication/announcements-and-messages": [
    "announcements",
    "announcements.send",
    ["console", "app"],
    [
      `${DASH}/announcements-view.tsx`,
      `${DASH}/care/messages-view.tsx`,
      `${DASH}/notifications/delivery-log-view.tsx`,
      "services/academorix/messaging/src/modules/messaging/actions/api.action.ts",
    ],
  ],
  "academorix/development/progress-goals-and-awards": [
    "goals",
    "goals.manage",
    ["console", "app"],
    [
      `${DASH}/development/goal-create-flow.tsx`,
      `${DASH}/development/awards-view.tsx`,
      "services/academorix/development/src/modules/development/actions/api-goals.action.ts",
      "services/academorix/development/src/modules/development/actions/api-awards.action.ts",
      "services/academorix/development/src/modules/development/actions/api-pathways.action.ts",
    ],
  ],
  "academorix/enrolment/registrations": [
    "enrollment",
    "registrations.review",
    ["console", "app"],
    [
      `${DASH}/enrollment/registrations-view.tsx`,
      `${DASH}/enrollment/offers-view.tsx`,
      `${DASH}/enrollment/waitlist-view.tsx`,
    ],
  ],
  "academorix/marketing/leads-and-marketing": [
    "marketing",
    "marketing.manage",
    ["console"],
    [
      `${DASH}/enrollment/leads-view.tsx`,
      `${DASH}/marketing/campaigns-view.tsx`,
      `${DASH}/marketing/consent-ledger-view.tsx`,
      "services/academorix/marketing/src/modules/consent/services/consent.service.ts",
    ],
  ],
  "academorix/people/athletes": [
    "athletes",
    "athletes.edit",
    ["console"],
    [
      `${DASH}/athletes-view.tsx`,
      `${DASH}/athletes/athlete-profile.tsx`,
      "services/academorix/people/src/modules/athletes/actions/athletes.action.ts",
    ],
  ],
  "academorix/people/families": [
    "families",
    "guardians.manage",
    ["console", "app"],
    [
      `${DASH}/families/families-view.tsx`,
      `${DASH}/families/households.ts`,
      "services/academorix/people/src/modules/guardians/actions/guardians.action.ts",
    ],
  ],
  "academorix/people/staff-and-credentials": [
    "staff",
    "iam.grants.manage",
    ["console"],
    [
      `${DASH}/staff-view.tsx`,
      `${DASH}/staff/staff-invite-flow.tsx`,
      `${DASH}/attendance/credentials-panel.tsx`,
      `${DASH}/settings/users-access-page.tsx`,
    ],
  ],
  "academorix/reports/reports-and-exports": [
    "reports",
    "reports.view",
    ["console"],
    [
      `${DASH}/reports/reports-home-view.tsx`,
      `${DASH}/reports/reports-exports-history.tsx`,
      `${DASH}/reports/schedule-reports-list.tsx`,
      "services/academorix/reports/src/modules/reports/actions/api.action.ts",
    ],
  ],
  "academorix/schedule/bookings-and-credits": [
    "memberships",
    "entitlements.view",
    ["console", "app"],
    [
      `${DASH}/commerce/entitlements-view.tsx`,
      "services/academorix/scheduling/src/modules/scheduling/actions/bookings.action.ts",
    ],
  ],
  "academorix/schedule/sessions": [
    "schedule",
    "events.manage",
    ["console", "app"],
    [
      `${DASH}/schedule/schedule-page.tsx`,
      `${DASH}/schedule/new-session-flow.tsx`,
      "services/academorix/scheduling/src/infra/topics.ts",
    ],
  ],
  "academorix/settings-and-roles/roles": [
    "none",
    "iam.grants.view",
    ["console"],
    [ROLES, `${DASH}/settings/users-access-page.tsx`, `${DASH}/settings/custom-roles-card.tsx`],
  ],
  "academorix/settings-and-roles/settings": [
    "none",
    "settings.tenant.edit",
    ["console"],
    [
      `${DASH}/settings/settings-shell.tsx`,
      `${DASH}/settings/general-page.tsx`,
      `${DASH}/settings/branding-page.tsx`,
    ],
  ],
  "academorix/set-up/facilities-and-hires": [
    "facilities",
    "facilities.manage",
    ["console"],
    [
      `${DASH}/facilities/facilities-view.tsx`,
      `${DASH}/facilities/hires-view.tsx`,
      `${DASH}/facilities/bookings-view.tsx`,
    ],
  ],
  "academorix/set-up/seasons-and-teams": [
    "seasons",
    "structure.edit",
    ["console"],
    [`${DASH}/seasons-view.tsx`, `${DASH}/teams-view.tsx`, `${DASH}/teams/team-create-flow.tsx`],
  ],
  "academorix/set-up/sports-and-terminology": [
    "sports",
    "structure.edit",
    ["console"],
    [`${DASH}/sports-settings-view.tsx`, `${DASH}/sports-labels.ts`],
  ],
  "academorix/set-up/structure": [
    "structure",
    "structure.edit",
    ["console"],
    [`${DASH}/structure-view.tsx`, `${DASH}/structure-tree.tsx`],
  ],
  "app/athlete/athletes": ["athletes", "none", ["app"], [`${MOBILE}/athlete/_layout.tsx`]],
  "app/coach/coaches": ["schedule", "none", ["app"], [`${MOBILE}/coach/_layout.tsx`]],
  "app/family/families": ["families", "none", ["app"], [`${MOBILE}/family/_layout.tsx`]],
  "app/get-the-app/getting-the-app": [
    "none",
    "none",
    ["app"],
    [`${MOBILE}/welcome.tsx`, `${MOBILE}/have-invite.tsx`],
  ],
  "app/notifications/notifications": [
    "none",
    "none",
    ["app"],
    [`${MOBILE}/notifications/index.tsx`, `${MOBILE}/notifications/preferences.tsx`],
  ],
  "app/troubleshooting/app-problems": ["none", "none", ["app"], [`${MOBILE}/sync-conflicts.tsx`]],
  "care/consents/consents-and-access-log": [
    "consents",
    "none",
    ["app", "console"],
    [
      "services/care/safety/src/modules/family_safety/actions/family-consent.action.ts",
      "services/care/safety/src/modules/safety_admin/services/consent-policy.service.ts",
      `${MOBILE}/safety/consents/[athleteId].tsx`,
    ],
  ],
  "care/incidents/incidents-and-emergencies": [
    "incidents",
    "safety.manage",
    ["console", "app"],
    [
      `${MOBILE}/safety/report-incident.tsx`,
      "services/care/safety/src/modules/safety/listeners/emergency-delivery.listener.ts",
    ],
  ],
  "care/overview/who-can-see-what": [
    "none",
    "none",
    ["console", "app"],
    [
      "packages/academorix/iam/src/core/permissions/permissions.ts",
      "services/care/medical/src/modules/medical/actions/api.action.ts",
      "services/care/safety/src/modules/family_safety/functions/ai-access.function.ts",
    ],
  ],
  "care/safeguarding/raising-a-concern": [
    "raiseConcern",
    "safeguarding.concern.raise",
    ["app"],
    [`${MOBILE}/safety/concern.tsx`],
  ],
  "community/feed/community": [
    "community",
    "community.view",
    ["console", "app"],
    [
      `${DASH}/community/community-view.tsx`,
      "services/community/community/src/modules/feed/actions/api-posts.action.ts",
    ],
  ],
  "competitions/fixtures/competitions-and-matches": [
    "competition",
    "competitions.manage",
    ["console", "app"],
    [
      `${DASH}/competition/fixtures-list.tsx`,
      `${DASH}/competition/fixtures-standings.tsx`,
      "services/competitions/competition/src/modules/competition/actions/api.action.ts",
    ],
  ],
  "desk/reception/check-in-and-pickup": [
    "frontDesk",
    "reception.checkin",
    ["console", "station"],
    [
      `${DASH}/front-desk/reception-view.tsx`,
      `${DASH}/front-desk/pickup-sheet.tsx`,
      "services/desk/front-desk/src/modules/front_desk/actions/reception.action.ts",
    ],
  ],
  "pay/invoices/invoices": [
    "invoices",
    "finance.manage",
    ["console", "app"],
    [`${DASH}/commerce/invoice-actions.tsx`, `${DASH}/commerce/invoice-plan.tsx`],
  ],
  "pay/memberships/memberships-and-pricing": [
    "memberships",
    "pricing.manage",
    ["console"],
    [`${DASH}/memberships/memberships-view.tsx`, `${DASH}/commerce/discounts-view.tsx`],
  ],
  "pay/refunds/refunds": [
    "payments",
    "invoices.refund",
    ["console", "app"],
    [
      `${DASH}/commerce/disputes-view.tsx`,
      `${DASH}/settings/wallets-rules-card.tsx`,
      `${MOBILE}/refund/[orderId].tsx`,
    ],
  ],
  "pay/taking-payments/taking-payments": [
    "payments",
    "payments.record_desk",
    ["console", "app"],
    [`${DASH}/settings/pay-page.tsx`, `${MOBILE}/wallet.tsx`],
  ],
  "shop/orders/orders-discounts-and-returns": [
    "payments",
    "orders.manage",
    ["console", "app"],
    [`${DASH}/shop/shop-view.tsx`, `${DASH}/commerce/discounts-view.tsx`],
  ],
  "start/choose-your-role/admin": [
    "none",
    "console.workspace",
    ["console"],
    [ROLES, `${DASH}/nav-model.ts`],
  ],
  "start/choose-your-role/athlete": ["none", "none", ["app"], [`${MOBILE}/athlete/_layout.tsx`]],
  "start/choose-your-role/coach": ["none", "none", ["app"], [`${MOBILE}/coach/_layout.tsx`]],
  "start/choose-your-role/finance": [
    "none",
    "finance.manage",
    ["console"],
    [ROLES, `${DASH}/finance-ops/overview-view.tsx`],
  ],
  "start/choose-your-role/front-desk": [
    "frontDesk",
    "reception.use",
    ["console", "station"],
    [ROLES, `${DASH}/front-desk/reception-view.tsx`],
  ],
  "start/choose-your-role/medical": [
    "medicalRecords",
    "medical.profile.read",
    ["console", "app"],
    [ROLES, `${DASH}/care/medical-view.tsx`],
  ],
  "start/choose-your-role/owner": [
    "none",
    "none",
    ["console"],
    [ROLES, "apps/academorix/console/src/components/onboarding/academy-journey.tsx"],
  ],
  "start/choose-your-role/parent": ["none", "none", ["app"], [`${MOBILE}/family/_layout.tsx`]],
  "start/choose-your-role/staff": [
    "none",
    "console.access",
    ["console", "app"],
    [ROLES, `${MOBILE}/have-invite.tsx`],
  ],
  "start/contact-support/contact-support": [
    "none",
    "none",
    ["console", "app"],
    [
      "apps/academorix/console/src/components/help/contact-form.tsx",
      "services/platform/support/src/modules/support/actions/api.action.ts",
    ],
  ],
  "start/contact-support/support-access": [
    "none",
    "none",
    ["console"],
    [
      "apps/academorix/console/src/components/help/grant-access.tsx",
      "services/platform/service-kit/support-access.ts",
    ],
  ],
  "start/privacy/ai": [
    "none",
    "none",
    ["console", "app"],
    [
      "services/platform/ai/src/modules/ai/services/config.service.ts",
      "services/platform/ai/src/modules/ai/functions/bedrock-policy.function.ts",
    ],
  ],
  "start/privacy/cookies-and-analytics": [
    "none",
    "none",
    ["console", "app"],
    ["packages/figentra/analytics/src/index.ts"],
  ],
  "start/privacy/where-data-is-stored": [
    "none",
    "none",
    ["console", "app"],
    [
      "services/platform/service-kit/region-cell.ts",
      "services/platform/service-kit/region-guard.ts",
    ],
  ],
  "start/privacy/your-data": [
    "none",
    "none",
    ["console", "app"],
    [
      "services/id/identity/src/modules/identity/actions/data-export.action.ts",
      "services/id/identity/src/modules/account/actions/account-deletion.action.ts",
    ],
  ],
  "start/sign-in/sign-in-and-security": [
    "none",
    "none",
    ["console", "app"],
    [
      "services/id/identity/src/modules/identity/services/auth.service.ts",
      `${MOBILE}/security/passkeys.tsx`,
      `${MOBILE}/security/two-factor.tsx`,
    ],
  ],
  "start/troubleshooting/messages-not-arriving": [
    "announcements",
    "notifications.deliveries.retry",
    ["console", "app"],
    [
      `${DASH}/notifications/delivery-log-view.tsx`,
      "services/platform/notifications/src/modules/notifications/functions/delivery-status.function.ts",
    ],
  ],
  "start/troubleshooting/missing-pages-or-data": [
    "none",
    "none",
    ["console", "app"],
    ["packages/academorix/api/src/core/flags.ts", "services/platform/service-kit/module-gate.ts"],
  ],
  "start/troubleshooting/signing-in": [
    "none",
    "none",
    ["console", "app"],
    [
      "services/id/identity/src/modules/identity/services/auth.service.ts",
      `${MOBILE}/magic-link.tsx`,
      `${MOBILE}/switch-academy.tsx`,
    ],
  ],
  "studio/boards/boards-drills-and-curricula": [
    "studio",
    "studio.use",
    ["console", "app"],
    [
      "services/studio/studio/src/modules/boards/actions/boards.action.ts",
      "services/studio/studio/src/modules/library/actions/drills.action.ts",
      "services/studio/studio/src/modules/library/actions/curricula.action.ts",
    ],
  ],
};

/** Every file under `dir`, relative to it. */
function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path).map((f) => join(name, f)) : [name];
  });
}

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n/;
const FIELDS = [
  "title",
  "description",
  "product",
  "section",
  "status",
  "appliesTo",
  "updated",
  "sources",
  "permission",
  "shots",
  "review",
  "assistant",
];

/** The raw `key: value` lines of a frontmatter block, keeping each value as written. */
function rawFields(block) {
  return Object.fromEntries(
    block
      .split("\n")
      .map((l) => /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(l))
      .filter(Boolean)
      .map((m) => [m[1], m[2].trim()]),
  );
}

/** A list as a block of `  - "item"` lines (the form the formatter keeps), or `[]` when empty. */
const list = (items) => (items.length ? `\n${items.map((i) => `  - "${i}"`).join("\n")}` : " []");

/** The day git last saw this file's text change (adds and edits only, so a move does not count). */
function lastChanged(file) {
  const out = execFileSync(
    "git",
    ["log", "-1", "--format=%cs", "--follow", "--diff-filter=AM", "--", relative(root, file)],
    { cwd: root, encoding: "utf8" },
  ).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out)) throw new Error(`no git history for ${file}`);
  return out;
}

const check = process.argv.includes("--check");
const problems = [];
let written = 0;

for (const f of files(content).filter((n) => n.endsWith(".mdx"))) {
  const page = f.replace(/(\.(ar|ru))?\.mdx$/, "");
  const row = PAGES[page];
  if (!row) {
    problems.push(`${f}: no row in scripts/frontmatter-v2.mjs`);
    continue;
  }
  const [status, permission, appliesTo, sources] = row;
  for (const s of sources)
    if (!statSync(join(root, s), { throwIfNoEntry: false })?.isFile())
      problems.push(`${f}: source ${s} is not a file`);
  const path = join(content, f);
  const src = readFileSync(path, "utf8");
  const m = FRONTMATTER.exec(src);
  if (!m) {
    problems.push(`${f}: no frontmatter`);
    continue;
  }
  const old = rawFields(m[1]);
  const missing = FIELDS.filter((field) => !(field in old));
  if (check) {
    for (const field of missing) problems.push(`${f}: no ${field}`);
    continue;
  }
  // Already v2: leave it as it is (a second run writes nothing).
  if (missing.length === 0) continue;
  const folders = page.split("/");
  const shots = [
    ...new Set(
      [
        ...src.matchAll(/<(?:Figure[^>]*\bshot|Screenshot[^>]*\bid|Video[^>]*\bstill)="([^"]+)"/g),
      ].map((x) => x[1]),
    ),
  ];
  // Values start with their separator: a space, or a newline before a block list.
  const next = {
    title: ` ${old.title}`,
    description: ` ${old.description}`,
    product: ` ${page === "index" ? "start" : folders[0]}`,
    section: ` ${page === "index" ? "welcome" : folders[1]}`,
    status: ` ${status}`,
    appliesTo: ` [${appliesTo.join(", ")}]`,
    updated: ` ${lastChanged(path)}`,
    sources: list(sources),
    permission: ` ${permission}`,
    shots: list(shots),
    review: " pending",
    assistant: ` ${old.assistant ?? "true"}`,
  };
  const extra = Object.keys(old).filter((k) => !FIELDS.includes(k));
  if (extra.length) problems.push(`${f}: unknown frontmatter ${extra.join(", ")}`);
  const block = FIELDS.map((k) => `${k}:${next[k]}`).join("\n");
  const out = src.replace(FRONTMATTER, `---\n${block}\n---\n`);
  if (out !== src) {
    writeFileSync(path, out);
    written++;
  }
}

for (const p of problems) console.error(p);
if (problems.length) process.exit(1);
console.log(check ? "every article has frontmatter v2" : `rewrote ${written} articles`);
