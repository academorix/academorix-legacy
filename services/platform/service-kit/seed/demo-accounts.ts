import type { Id, Persona, Role } from "@academorix/domain";

/*
 * The demo accounts of the seeded demo world (`POST /dev/seed`, tenancy) — the people a
 * developer signs in as. identity's local-only `GET /dev/demo-accounts` lists the ones the seed
 * created in this database, for the apps' sign-in screens.
 *
 * Seed data only: it is loaded where the seed policy (./policy.ts) allows demo data — local, the
 * Encore development environment and staging (owner decision 2026-10-04; staging only through
 * the key-protected `POST /ops/seed-demo`) — never production. In staging every account here has
 * an email + password credential whose password is the `DemoAccountPassword` secret
 * (identity/demo-accounts.ts); apps/academorix/docs/src/internal/standards/demo-accounts.md says what to test with each.
 *
 * The addresses are fictional demo addresses of the demo world; nothing in the seed mails them.
 */

export interface DemoAccount {
  email: string;
  name: string;
  description: string;
  personas: readonly Persona[];
  /** Academy staff who use the web console; absent for app-only accounts. */
  consoleRole?: Role;
}

export const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    email: "reem@elite.academy",
    name: "Reem Aziz",
    description: "Academy owner · the web dashboard",
    // The derived staff persona (spec 054), so the app's dev list offers the staff tabs.
    personas: ["staff"],
    consoleRole: "owner",
  },
  {
    email: "hessa@elite.academy",
    name: "Hessa Al Suwaidi",
    description: "Front desk · the web dashboard, read-only on structure and seasons",
    personas: [],
    consoleRole: "front_desk",
  },
  {
    email: "noor@elite.academy",
    name: "Dr Noor Khalil",
    description: "Medical staff · medical profiles, clearances and injuries (console)",
    personas: [],
    consoleRole: "medical",
  },
  {
    email: "farah@elite.academy",
    name: "Farah Al Nuaimi",
    description: "Academy admin · the web dashboard: structure, people, settings",
    personas: [],
    consoleRole: "admin",
  },
  {
    email: "karim@elite.academy",
    name: "Karim Saleh",
    description: "Finance · invoices, payments, expenses and payroll (console)",
    personas: [],
    consoleRole: "finance",
  },
  {
    email: "daniel@elite.academy",
    name: "Daniel Costa",
    description: "Coach · the console for his teams (U12 Girls, Junior Tennis; assistant U10 Boys)",
    personas: ["coach"],
    consoleRole: "coach",
  },
  {
    email: "sara@elite.academy",
    name: "Sara Al Mansoori",
    description: "Parent of Adam (football) and Layla (swimming) · pays Adam's membership",
    personas: ["family"],
  },
  {
    email: "khalid@elite.academy",
    name: "Khalid Al Mansoori",
    description: "Parent · pays Layla's membership, read-only on Adam's",
    personas: ["family"],
  },
  {
    email: "omar@elite.academy",
    name: "Omar Haddad",
    description: "Head coach U10 Boys, assistant U12 Girls — and Yousef's dad",
    personas: ["coach", "family"],
  },
  {
    email: "lina@elite.academy",
    name: "Lina Park",
    description: "Head coach, Advanced Swim Squad",
    personas: ["coach"],
  },
  {
    email: "zain@student.elite.academy",
    name: "Zain Rahman",
    description: "Athlete, 15 · swim squad captain",
    personas: ["athlete"],
  },
  {
    email: "huda@elite.academy",
    name: "Huda Saeed",
    description:
      "Branch manager, Downtown Sports Park · designated safeguarding lead (DSL rota) — the cases inbox",
    personas: [],
    consoleRole: "branch_manager",
  },
  {
    email: "maya@elite.academy",
    name: "Maya Khoury",
    description: "Adult athlete, 19 · Junior Tennis Group assistant player — signs her own forms",
    personas: ["athlete"],
  },
  {
    email: "rami@elite.academy",
    name: "Rami Saab",
    description:
      "Parent, no children yet · the deletable account: the account-deletion journey deletes it (re-seed to restore)",
    personas: ["family"],
  },
  // Ace Tennis Club (the second academy of the Elite Group): its own admin and an adult athlete
  // with a record there, so the one-level club can be tested from the console and the app without
  // a cross-academy account (CTO ruling 27 Nov).
  {
    email: "yasmin@ace.elite.academy",
    name: "Yasmin Farouk",
    description:
      "Academy admin, Ace Tennis Club only · the console for a club with squads, no branches",
    personas: [],
    consoleRole: "admin",
  },
  {
    email: "sami@ace.elite.academy",
    name: "Sami Nassar",
    description:
      "Adult athlete, 24 · Ace Tennis Club, Adult cardio squad — his own login, no guardians",
    personas: ["athlete"],
  },
];

/**
 * The demo organisation (owner, 16 Nov 2026): the account that holds Elite Sports Academy and Ace
 * Tennis Club, with the board's name and a free hub address. Reem Aziz is its owner and Farah Al
 * Nuaimi an admin, both reaching every academy: sign in as `reem@elite.academy` and open
 * Organization and Website hub. Seeded by tenancy/dev-seed-organization.ts after the academies'
 * websites are published.
 */
export const DEMO_ORGANIZATION = {
  name: "Horizon Sports Group",
  /** The hub's address label: `horizon.<sites apex>`. */
  hubSlug: "horizon",
  /** Seed user ids of the demo world (`usr_…` keys, not the identity service's ids). */
  owner: "usr_reem",
  admin: "usr_farah",
} as const;

/** The demo account a journey may delete (spec 050, account deletion); nothing else uses it. */
export const DEMO_DELETABLE_EMAIL = "rami@elite.academy";

/** The demo academy's designated safeguarding leads (a restricted `dsl` grant each). */
export const DEMO_DSL_USER_IDS: readonly Id<"user">[] = ["usr_reem", "usr_huda"];

/** The demo world's mail domains (sign-in accounts) and the reserved example domains it uses. */
const DEMO_MAIL_DOMAINS = ["elite.academy", "example.com", "example.test"];

/**
 * Whether an address belongs to the demo world: a demo sign-in domain (or a subdomain, e.g.
 * `student.elite.academy`) or a reserved example domain. Outbound mail to these is never handed
 * to the real email provider where the demo world can exist (notifications/channels.ts).
 */
export function isDemoWorldAddress(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@").pop() ?? "";
  return DEMO_MAIL_DOMAINS.some((d) => domain === d || domain.endsWith(`.${d}`));
}
