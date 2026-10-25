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
 * (identity/demo-accounts.ts); docs/DEMO-ACCOUNTS.md says what to test with each.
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
  // Staging test accounts (owner decision 2026-10-25, QA): same password as every account here.
  {
    email: "vera@elite.academy",
    name: "Vera Lindqvist",
    description: "Viewer · read-only console role (no edits anywhere)",
    personas: [],
    consoleRole: "viewer",
  },
  {
    email: "dana@elite.academy",
    name: "Dana Farouk",
    description: "DSL only · the safeguarding cases inbox, no other console role",
    personas: [],
  },
  {
    email: "tariq@student.elite.academy",
    name: "Tariq Rahman",
    description:
      "Athlete, 16 · own login, guardian Nadia copied on staff threads, no photo consent, no peer messaging",
    personas: ["athlete"],
  },
];

/**
 * The staging QA operator (owner decision 2026-10-25): a platform operator, not an academy member.
 * Not in the demo world's people: identity's SeedKey-guarded `POST /ops/qa-operator` creates it
 * (same `DemoAccountPassword`), enrols its TOTP from the Infisical secret `QaOperatorTotpSecret`
 * and puts it on the operator roster (`tools/scripts/qa-operator.sh`). Never in production.
 */
export const QA_OPERATOR_ACCOUNT = {
  email: "qa.operator@elite.academy",
  name: "QA Operator",
  givenName: "QA",
  familyName: "Operator",
} as const;

/** The demo account a journey may delete (spec 050, account deletion); nothing else uses it. */
export const DEMO_DELETABLE_EMAIL = "rami@elite.academy";

/** The demo academy's designated safeguarding leads (a restricted `dsl` grant each). */
export const DEMO_DSL_USER_IDS: readonly Id<"user">[] = ["usr_reem", "usr_huda", "usr_dana"];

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
