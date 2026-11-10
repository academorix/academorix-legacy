/*
 * @academorix/access — Academorix's authorization definitions, bound to the shared factory.
 *
 *   "@academorix/access"        everything `@academorix/iam` exports, plus the Academorix catalog,
 *                               roles, conditions, console areas and resource policies, API key
 *                               levels, the bound `check` / `explain` / `resolvePermissions`, and
 *                               the "who viewed" access-log projection over audit events
 *   "@academorix/access/react"  IamProvider, useCan, <Can>, useExplain bound to that catalog
 *
 * Pure TypeScript: the backend, the console and the app evaluate the same rules. Clients use
 * the answer to hide UI; the server's answer is the authority.
 */
export * from "@academorix/iam";
export * from "./iam";
export * from "./audit/access-log";
