// Academorix file contract:
// Purpose: Holds the handlers and input checks of the generated register, sent-links, decide and end endpoints, which run SQL on the transaction's entity manager and return the result and the audit line for the generated wrapper.
// Boundary: what link-handlers.service declares and nothing the rest of the person_registry module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { randomBytes } from "node:crypto";

import { fromPublicId, toPublicId } from "@academorix/db";
import { decideLink, endLink, type PersonLink } from "@academorix/domain";

import { can } from "../../../../../../lib/authz";
import { coded } from "../../../../../../lib/errors";
import type { ActionContext, ActionResult } from "../../../../../../lib/kit/action";
import {
  dobHash,
  ISO_DATE,
  LINK_SELECT,
  linkWire,
  loadLink,
  mayDecide,
  rootOf,
  saveLink,
  toLink,
  type LinkDbRow,
} from "../../../../registry";
import type { DecideRequest, LinkRequestWire, RegisterRequest } from "../../../../wire";

/*
 * The handlers of the endpoints api.ts generates (service.declaration.ts): plain functions, the
 * wrapper does gate, tenant, permission, input check, replay, transaction and audit in that order.
 */

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const newAcademorixId = () => `per_${[...randomBytes(12)].map((b) => ALPHABET[b & 31]).join("")}`;

/** Input check of `registerPerson` (runs BEFORE the permission check, as it always did). */
export function prepareRegisterPerson(req: RegisterRequest): string {
  fromPublicId("athlete", req.athleteId);
  if (!ISO_DATE.test(req.dateOfBirth ?? ""))
    throw coded.invalidArgument(
      "person_registry_dateofbirth_is_yyyy_mm_dd",
      "dateOfBirth is YYYY-MM-DD",
    );
  return req.athleteId;
}

export async function registerPersonHandler(
  { a, em }: ActionContext,
  req: RegisterRequest,
  _athleteId: string,
): Promise<ActionResult<{ academorixId: string; created: boolean }>> {
  const tenantUuid = fromPublicId("tenant", a.tenantID);
  const athleteUuid = fromPublicId("athlete", req.athleteId);
  const existing = await em.execute<{ id: string }[]>(
    "SELECT id FROM persons WHERE home_tenant_id = ? AND home_athlete_id = ?",
    [tenantUuid, athleteUuid],
  );
  if (existing[0]) return { out: { academorixId: existing[0].id, created: false }, audit: null };
  const id = newAcademorixId();
  await em.execute(
    "INSERT INTO persons (id, dob_hash, home_tenant_id, home_athlete_id, created_at) VALUES (?, ?, ?, ?, now())",
    [id, dobHash(id, req.dateOfBirth), tenantUuid, athleteUuid],
  );
  return {
    out: { academorixId: id, created: true },
    audit: {
      scopePath: rootOf(a),
      target: {
        type: "global_person",
        id: `…${id.slice(-4)}`,
        athleteId: req.athleteId,
      },
    },
  };
}

export async function sentLinksHandler({
  a,
  em,
}: ActionContext): Promise<{ links: LinkRequestWire[] }> {
  const rows = await em.execute<LinkDbRow[]>(
    `${LINK_SELECT} WHERE l.requester_tenant_id = ? ORDER BY l.created_at DESC LIMIT 100`,
    [fromPublicId("tenant", a.tenantID)],
  );
  return { links: rows.map((r) => linkWire(toLink(r), null)) };
}

/** Input check of `decideLinkRequest` and `endLinkRequest`: a link id. */
export function prepareLinkId(req: { id: string }): string {
  fromPublicId("personLink", req.id);
  return req.id;
}

export async function decideLinkRequestHandler(
  { a, em }: ActionContext,
  req: DecideRequest,
  _id: string,
): Promise<ActionResult<LinkRequestWire>> {
  const r = await loadLink(em, req.id);
  if (!r || !(await mayDecide(a, r)))
    throw coded.notFound("person_registry_link_request_not_found", "link request not found");
  const cur = toLink(r);
  const d = decideLink(
    cur,
    {
      approve: req.approve,
      fields: req.fields ?? [],
      byUserId: a.userID as PersonLink["decidedByUserId"] & string,
    },
    new Date(),
  );
  if (!d.ok) throw coded.failedPrecondition("person_registry_failed_precondition", d.reason);
  await saveLink(em, d.link, cur.version);
  const link = d.link;
  const home = toPublicId("athlete", r.home_athlete_id);
  return {
    out: linkWire(link, home),
    audit: {
      scopePath: rootOf(a),
      target: {
        type: "person_link",
        id: link.id,
        athleteId: home,
        label: link.requesterTenantName,
      },
      changes: [
        { field: "status", before: "pending", after: link.status, class: "internal" },
        { field: "grantedFields", after: link.grantedFields, class: "internal" },
      ],
    },
  };
}

export async function endLinkRequestHandler(
  { a, em }: ActionContext,
  req: { id: string },
  _id: string,
): Promise<ActionResult<LinkRequestWire>> {
  const r = await loadLink(em, req.id);
  if (!r) throw coded.notFound("person_registry_link_request_not_found", "link request not found");
  let by: "family" | "requester" | null = null;
  if (await mayDecide(a, r)) by = "family";
  else if (
    toPublicId("tenant", r.requester_tenant_id) === a.tenantID &&
    a.grantedPaths.some((p) => can(a, "person_links.request", p))
  )
    by = "requester";
  if (!by) throw coded.notFound("person_registry_link_request_not_found", "link request not found");
  const cur = toLink(r);
  const e = endLink(
    cur,
    { side: by, userId: a.userID as PersonLink["requestedByUserId"] },
    new Date(),
  );
  if (!e.ok) throw coded.failedPrecondition("person_registry_failed_precondition", e.reason);
  await saveLink(em, e.link, cur.version);
  const link = e.link;
  const home = toPublicId("athlete", r.home_athlete_id);
  return {
    out: linkWire(link, by === "family" ? home : null),
    audit: {
      scopePath: rootOf(a),
      target: {
        type: "person_link",
        id: link.id,
        athleteId: by === "family" ? home : null,
      },
      changes: [{ field: "status", after: link.status, class: "internal" }],
    },
  };
}
