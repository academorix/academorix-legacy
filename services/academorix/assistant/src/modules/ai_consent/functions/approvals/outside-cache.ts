import { StructKeyspace, expireInHours, expireInMinutes } from "encore.dev/storage/cache";

import { cluster } from "../../../../../../../platform/service-kit/cache-cluster";

/*
 * Short-lived state of approvals for writes outside assistants ask for (ACA-2723). Every key is
 * the person's own (tenant + user) and expires on its own.
 *
 *   outsideApprovalTokens   approval id → the confirmation token it presses. The raw token is
 *                           kept here (the press needs it to mark the confirmation approved) for
 *                           as long as the confirmation lives, at most 15 minutes, and deleted on
 *                           the decision; the confirmation store keys the same token for the same
 *                           time (cache.ts). It never goes to Postgres (only its SHA-256), to the
 *                           app, a log or the audit log.
 *   elicitations            elicitation id → the approval it answers, its preview hash and the
 *                           asking connection; taken (deleted) by the one answer that counts
 *   mcpSessions             the MCP session id issued at `initialize` → whether the client declared
 *                           elicitation, and the connection it belongs to
 */

export interface PersonKey {
  tenant: string;
  user: string;
}

export const outsideApprovalTokens = new StructKeyspace<
  PersonKey & { approval: string },
  { token: string; expiresAt: number }
>(cluster, {
  keyPattern: "assistant/outside-approval/:tenant/:user/:approval",
  defaultExpiry: expireInMinutes(15),
});

export interface ElicitationRecord {
  approvalId: string;
  previewHash: string;
  requester: string;
  expiresAt: number;
}

export const elicitations = new StructKeyspace<
  PersonKey & { elicitation: string },
  ElicitationRecord
>(cluster, {
  keyPattern: "assistant/elicitation/:tenant/:user/:elicitation",
  defaultExpiry: expireInMinutes(10),
});

export interface McpSessionRecord {
  elicitation: boolean;
  requester: string;
}

export const mcpSessions = new StructKeyspace<PersonKey & { session: string }, McpSessionRecord>(
  cluster,
  {
    keyPattern: "assistant/mcp-session/:tenant/:user/:session",
    defaultExpiry: expireInHours(24),
  },
);
