import { api, APIError } from "encore.dev/api";
import { info } from "encore.dev/log";
import { tenancy } from "~encore/clients";

import { caller } from "../../lib/authz";
import { guard } from "../../lib/errors";
import { requireOperatorFlag } from "./policy";
import { rosterOf } from "./operator";

/*
 * Operator-issued academy invites (invite-only sign-up, row sec-invite-only). Same gate as the
 * other operator writes: the Operator Flag plus a roster entry with the `support` capability
 * (anything else answers not_found). The code is returned once, on issue, and never logged.
 */

export interface AcademyInviteWire {
  id: string;
  email: string | null;
  note: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string;
  status: "open" | "redeemed" | "revoked" | "expired";
}

async function gate(): Promise<string> {
  const a = caller();
  requireOperatorFlag(a);
  const roster = await rosterOf(a.userID);
  if (!roster?.capabilities.includes("support")) throw APIError.notFound("not found");
  return a.userID;
}

export const operatorAcademyInvites = api(
  { expose: true, auth: true, method: "GET", path: "/support/operator/academy-invites" },
  async (): Promise<{ invites: AcademyInviteWire[] }> =>
    guard(async () => {
      await gate();
      return tenancy.opsListAcademyInvites();
    }),
);

interface IssueInviteRequest {
  /** Required: the code is bound to this address, and the founder's account is created from it. */
  email: string;
  note?: string;
  /** Days until it expires (default 14, at most 90). */
  ttlDays?: number;
}

export const issueAcademyInvite = api(
  { expose: true, auth: true, method: "POST", path: "/support/operator/academy-invites" },
  async (req: IssueInviteRequest): Promise<{ invite: AcademyInviteWire; code: string }> =>
    guard(async () => {
      const operatorId = await gate();
      // The founder gets their account from this address (invite-only sign-up), so it is required.
      if (!req.email || !req.email.trim())
        throw APIError.invalidArgument(
          "Enter the founder's email address: their account is created from it and they sign in with a link to it",
        );
      const r = await tenancy.opsIssueAcademyInvite({
        operatorId,
        email: req.email,
        note: req.note,
        ttlDays: req.ttlDays,
      });
      info("support: operator issued an academy invite", {
        operator: operatorId,
        invite: r.invite.id,
      });
      return r;
    }),
);

export const revokeAcademyInvite = api(
  { expose: true, auth: true, method: "DELETE", path: "/support/operator/academy-invites/:id" },
  async (req: { id: string }): Promise<{ revoked: boolean }> =>
    guard(async () => {
      const operatorId = await gate();
      const r = await tenancy.opsRevokeAcademyInvite({ id: req.id });
      info("support: operator revoked an academy invite", { operator: operatorId, invite: req.id });
      return r;
    }),
);
