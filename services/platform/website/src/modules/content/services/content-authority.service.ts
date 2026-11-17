// Academorix file contract:
// Purpose: Writes the history row and operator-trail line of a content change (page, structure or redirect), ids and field names only.
// Boundary: what content-authority.service declares and nothing the rest of the content module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { newPublicId } from "@academorix/db";
import type { EntityManager } from "@mikro-orm/postgresql";
import { error as logError } from "encore.dev/log";
import { support } from "~encore/clients";

import { ChangeRow } from "../../site_control/models/entities.model";
import type { Operator } from "../../site_control/services/operator-authority.service";

/*
 * The history row and the operator trail of a content write. Same rules as `authority.ts` (ids, states,
 * field names, version numbers; never words), for the subjects the content bridge adds: `page`,
 * `structure`, `redirect`. The gate itself (`operatorToRead` / `operatorToWrite`) is `authority.ts`.
 */

export interface ContentChange {
  subject: "page" | "structure" | "redirect";
  /** The address or path it is about (`/pricing`, `navigation`, `/football`). */
  key: string;
  /** A redirect's row id (uuid); null otherwise. */
  id?: string | null;
  action: string;
  from?: string | null;
  to?: string | null;
  /** Field names, languages or section keys only (never words). */
  fields?: string[];
  version?: number | null;
  reason?: string | null;
  /** The actor when it is not the caller (a scheduled publish runs as the operator who scheduled it). */
  actorUserId?: string;
}

export function addContentChange(em: EntityManager, userId: string, c: ContentChange): void {
  em.create(ChangeRow, {
    id: newPublicId("websiteChange") as never,
    subject: c.subject,
    subjectKey: c.key.slice(0, 300),
    subjectId: (c.id ?? null) as never,
    action: c.action,
    fromState: c.from ?? null,
    toState: c.to ?? null,
    fields: (c.fields ?? []).slice(0, 60),
    version: c.version ?? null,
    reason: c.reason ?? null,
    actorUserId: (c.actorUserId ?? userId) as never,
    at: new Date(),
  });
}

/** The operator trail (support) as well; a failure is logged, never thrown (the change is committed). */
export async function contentTrail(o: Operator, c: ContentChange): Promise<void> {
  const body = [
    `${c.subject} ${c.key}`,
    c.from || c.to ? `${c.from ?? "-"} -> ${c.to ?? "-"}` : null,
    c.version != null ? `version ${c.version}` : null,
    c.fields?.length ? `fields: ${c.fields.slice(0, 20).join(", ")}` : null,
  ]
    .filter(Boolean)
    .join("; ");
  try {
    await support.recordOperatorAction(
      {
        tenantId: null,
        action: `website.${c.subject}_${c.action}`.replace(/[^a-z0-9_.]/g, "_"),
        body: body.slice(0, 1900),
        key: `website.${c.subject}`,
      },
      { authData: o.auth },
    );
  } catch (e) {
    logError("website: content change not in the operator trail", {
      subject: c.subject,
      operator: o.userId,
      error: e instanceof Error ? e.name : "unknown",
    });
  }
}
