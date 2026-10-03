import type { Id, Persona, Role } from "@academorix/domain";

/*
 * The demo accounts of the seeded demo world (`POST /dev/seed`, tenancy) — the people a
 * developer signs in as. identity's local-only `GET /dev/demo-accounts` lists the ones the seed
 * created in this database, for the apps' sign-in screens.
 *
 * Seed data only: it is loaded where `seedPolicy` (./policy.ts) allows demo data (local, the
 * Encore development environment) and never in staging or production.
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
    personas: [],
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
    email: "maya@elite.academy",
    name: "Maya Khoury",
    description: "Adult athlete, 19 · Junior Tennis Group assistant player — signs her own forms",
    personas: ["athlete"],
  },
];

/** The demo academy's designated safeguarding leads (a restricted `dsl` grant each). */
export const DEMO_DSL_USER_IDS: readonly Id<"user">[] = ["usr_reem"];
