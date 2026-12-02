/*
 * ACA-3116: what one member's account erasure (`identity.account-erased`) does to every support
 * column that holds a person's user id. Pure (no Encore runtime): member-erasure-rules.test.ts
 * reads the service's migrations and fails when a column that holds a user id has no rule here,
 * so a new table cannot keep an erased member's data by accident. A `kept` rule names why.
 */

/** The display name an erased member's message keeps (identity's placeholder, as in messaging). */
export const ERASED_AUTHOR_NAME = "Deleted user";

/** One column's rule on account erasure. */
export type MemberErasureRule =
  | { kind: "deleted"; how: string }
  | { kind: "cleared"; how: string }
  | { kind: "kept"; why: string };

const STAFF_TRAIL =
  "an operator's own record on the platform (staff, not a member); append-only or operator authorship";
const SUPPORT_ACCESS =
  "the support-access consent and activity record (spec 046); erased with the academy (tenant erasure); account erasure of it is a follow-up (ACA-3116 findings)";

/**
 * Every `<table>.<column>` in support's migrations that holds a user id (`*user_id`, `*_by`,
 * `by_user`, or a column whose comment says `usr_`), with its rule.
 */
export const MEMBER_ERASURE_RULES: Readonly<Record<string, MemberErasureRule>> = {
  "support_tickets.user_id": {
    kind: "deleted",
    how: "the member's own tickets, with every message and file request on them (support-tickets-account-erased)",
  },
  "support_tickets.assignee_user_id": {
    kind: "cleared",
    how: "set to null on a ticket that stays (someone else's)",
  },
  "support_ticket_messages.author_user_id": {
    kind: "cleared",
    how: "on someone else's ticket the message stays with the name 'Deleted user', an empty body and no file refs; on the member's own ticket it is deleted with the ticket",
  },
  "support_file_requests.sent_by": {
    kind: "cleared",
    how: "set to null on a request that stays; deleted with the member's own ticket",
  },
  "support_file_requests.requested_by": {
    kind: "kept",
    why: "the operator who asked (staff), ids only and no text; deleted with the member's own ticket",
  },
  "app_requests.user_id": {
    kind: "deleted",
    how: "the member's app requests (support-app-requests-account-erased)",
  },
  "support_grants.grantor_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "support_grants.impersonated_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "support_grants.ended_by": { kind: "kept", why: SUPPORT_ACCESS },
  "account_grants.grantor_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "account_grants.ended_by": { kind: "kept", why: SUPPORT_ACCESS },
  "impersonation_sessions.member_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "impersonation_sessions.operator_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "impersonation_requests.member_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "impersonation_requests.operator_user_id": { kind: "kept", why: SUPPORT_ACCESS },
  "operator_roster.user_id": { kind: "kept", why: STAFF_TRAIL },
  "operator_roster.added_by": { kind: "kept", why: STAFF_TRAIL },
  "operator_roster_changes.user_id": { kind: "kept", why: STAFF_TRAIL },
  "operator_roster_changes.changed_by": { kind: "kept", why: STAFF_TRAIL },
  "operator_tenant_log.operator_user_id": { kind: "kept", why: STAFF_TRAIL },
  "platform_incidents.declared_by": { kind: "kept", why: STAFF_TRAIL },
  "platform_incident_updates.posted_by": { kind: "kept", why: STAFF_TRAIL },
  "ops_proposals.created_by": { kind: "kept", why: STAFF_TRAIL },
  "ops_proposal_events.by_user": { kind: "kept", why: STAFF_TRAIL },
  "sales_leads.created_by": { kind: "kept", why: STAFF_TRAIL },
};

/** True when a column, by its name or its migration comment, holds a person's user id. */
export function holdsUserId(column: string, comment: string): boolean {
  return /user_id$|_by$|^by_user$/.test(column) || /usr_/.test(comment);
}

/**
 * The `<table>.<column>` pairs that hold a user id in a list of migration files (in apply
 * order): columns of `CREATE TABLE` and every `ADD COLUMN` (on the `ALTER TABLE` line or the
 * lines under it). Read as text, so it needs no database.
 */
export function userIdColumns(migrations: readonly string[]): string[] {
  const out = new Set<string>();
  for (const sql of migrations) {
    let creating: string | null = null;
    let altering: string | null = null;
    for (const raw of sql.split("\n")) {
      const [code = "", ...rest] = raw.split("--");
      const comment = rest.join("--");
      let m: RegExpExecArray | null;
      if ((m = /^\s*CREATE TABLE (?:IF NOT EXISTS )?([a-z_]+)\s*\(/i.exec(code))) {
        creating = m[1] ?? null;
        altering = null;
        continue;
      }
      if (creating && /^\s*\);/.test(code)) {
        creating = null;
        continue;
      }
      if ((m = /^\s*ALTER TABLE (?:IF EXISTS )?([a-z_]+)\b/i.exec(code))) {
        altering = m[1] ?? null;
        creating = null;
      }
      const add = /\bADD COLUMN (?:IF NOT EXISTS )?([a-z_]+)\s+[a-z]+/i.exec(code);
      if (add && altering) {
        if (holdsUserId(add[1] ?? "", comment)) out.add(`${altering}.${add[1]}`);
      } else if (creating && (m = /^\s*([a-z_]+)\s+(?:uuid|text)\b/i.exec(code))) {
        if (holdsUserId(m[1] ?? "", comment)) out.add(`${creating}.${m[1]}`);
      }
      if (altering && /;\s*$/.test(code)) altering = null;
    }
  }
  return [...out];
}
