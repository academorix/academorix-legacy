import { newPublicId } from "@academorix/db";
import { currentRequest } from "encore.dev";
import { api, type Header } from "encore.dev/api";
import { info } from "encore.dev/log";
import { identity } from "~encore/clients";

import { guard } from "../../../../../service-kit/errors";
import { idempotent, idempotencyActor } from "../../../../../service-kit/idempotency";
import { publishAuditMessage } from "../functions/audit-publish.function";
import { idempotencyStore } from "../../../infra/cache";
import {
  organizationAcademyIds,
  organizationMembers,
  rootPathOf,
} from "../../org/services/org-access.service";
import { requireOrgPermission } from "../../org/services/org-guard.service";
import { sessionsEndedAuditMessages } from "./org-security-audit";

/*
 * "Sign everyone out now" (AuthRealmStates E issue, CTO 28 Nov 2026; board OrgSignInPolicy, beside
 * "Addresses at … must use single sign-on"). Turning single sign-on on leaves the sessions people
 * already have to end by policy B (at their next sign-in); this ends them NOW. Owners and admins of
 * the organization only (`rename` in orgCan, as its sign-in settings). Server-side only (CTO
 * ruling b): no console button. Every member's sessions of THIS organization's realms end, on
 * every device: its own host, its academies' hosts and platform sessions; an authority's session
 * and another organization's or academy's host's session survive (identity org-sign-out-scope.ts).
 * The caller keeps the session they pressed it from unless they choose to end it too. One audit line per academy (ids only) and an identity security event (the
 * organization id and counts). Replays of the same press answer the first result.
 *
 *   POST /organizations/:id/sessions/end   { includeMine }   →  { people, ended, keptMine }
 */

interface EndSessionsRequest {
  idempotencyKey: Header<"Idempotency-Key">;
  id: string;
  /** End the caller's own current session too (they sign in again). */
  includeMine: boolean;
}

export interface EndOrganizationSessionsWire {
  /** Members whose sessions were ended. */
  people: number;
  /** Sessions ended. */
  ended: number;
  /** The caller's current session was kept. */
  keptMine: boolean;
}

export const endOrganizationSessions = api(
  {
    expose: true,
    sensitive: true,
    auth: true,
    method: "POST",
    path: "/organizations/:id/sessions/end",
  },
  async (req: EndSessionsRequest): Promise<EndOrganizationSessionsWire> =>
    guard(async () => {
      // The organization guard first (owner / admin, `rename` in orgCan), before any read; a
      // replay never runs the callback (C-37).
      const { a, role } = await requireOrgPermission(req.id, "rename");
      return idempotent(
        idempotencyStore,
        {
          tenant: null,
          actor: idempotencyActor(a),
          op: `endOrganizationSessions:${req.id}`,
          key: req.idempotencyKey,
        },
        async () => {
          const members = await organizationMembers(req.id);
          const academyIds = await organizationAcademyIds(req.id);
          const keep = req.includeMine === true ? null : (a.sessionRef ?? null);
          const { ended } = await identity.endOrganizationMemberSessions({
            accountId: req.id,
            actorId: a.userID,
            userIds: members.map((m) => m.userId),
            academyIds,
            keepSessionRef: keep,
          });
          const roots = new Map<string, string>();
          for (const tenantId of academyIds) roots.set(tenantId, await rootPathOf(tenantId));
          const at = new Date().toISOString();
          for (const m of sessionsEndedAuditMessages({
            accountId: req.id,
            actorUserId: a.userID,
            actorRole: role,
            roots,
            at,
            requestId: currentRequest()?.trace?.traceId ?? newPublicId("event"),
          }))
            await publishAuditMessage(m);
          info("organization sessions ended", { accountId: req.id, people: members.length, ended });
          return { people: members.length, ended, keptMine: keep !== null };
        },
      );
    }),
);
