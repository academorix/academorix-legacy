import { toPublicId } from "@academorix/db";

import type { AcademyInviteWire } from "./academy-invites.action";
import {
  effectiveStage,
  type InviteStatus,
  type SalesLeadFields,
  type SalesLeadStage,
} from "./sales-leads-model";

/*
 * Ops sales leads (ACA-2636): the row as stored, the wire shape the operator reads, and the SET list
 * of an edit. Pure (no Encore, no database connection), so `sales-leads-model.test.ts` covers it.
 */

/** One lead as the operator sees it. */
export interface SalesLeadWire {
  /** sld_… */
  id: string;
  academyName: string;
  contactName: string | null;
  contactRole: string | null;
  email: string | null;
  phone: string | null;
  country: string | null;
  athletes: number | null;
  branches: number | null;
  source: string;
  stage: SalesLeadStage;
  demoAt: string | null;
  plan: string | null;
  /** The academy invite sent from this lead, with its status (null before Send invitation). */
  invitation: {
    id: string;
    /** null when the invite is older than the invite list keeps (the stage still says invited). */
    status: InviteStatus | null;
    sentAt: string | null;
    expiresAt: string | null;
    offer: string | null;
  } | null;
  /** The operator who added it (usr_…). */
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  /** When the stage last changed (the board's age). */
  stageAt: string;
}

export interface SalesLeadRow {
  id: string;
  academy_name: string;
  contact_name: string | null;
  contact_role: string | null;
  email: string | null;
  phone: string | null;
  country: string | null;
  athletes: number | null;
  branches: number | null;
  source: string;
  stage: string;
  demo_at: Date | string | null;
  plan: string | null;
  invite_id: string | null;
  invited_at: Date | string | null;
  created_by: string;
  created_at: Date | string;
  updated_at: Date | string;
  stage_at: Date | string;
}

export const SALES_LEAD_COLUMNS = `id, academy_name, contact_name, contact_role, email, phone, country, athletes,
  branches, source, stage, demo_at, plan, invite_id, invited_at, created_by, created_at,
  updated_at, stage_at`;

const iso = (v: Date | string | null): string | null =>
  v === null ? null : new Date(v).toISOString();

/** Pure: a row and its invite (if listed) as the wire shape. */
export function toWire(row: SalesLeadRow, invite: AcademyInviteWire | undefined): SalesLeadWire {
  const status = invite?.status ?? null;
  return {
    id: toPublicId("salesLead", row.id),
    academyName: row.academy_name,
    contactName: row.contact_name,
    contactRole: row.contact_role,
    email: row.email,
    phone: row.phone,
    country: row.country,
    athletes: row.athletes,
    branches: row.branches,
    source: row.source,
    stage: effectiveStage(row.stage, status),
    demoAt: iso(row.demo_at),
    plan: row.plan,
    invitation: row.invite_id
      ? {
          id: row.invite_id,
          status,
          sentAt: iso(row.invited_at),
          expiresAt: invite?.expiresAt ?? null,
          offer: invite?.offer ?? null,
        }
      : null,
    createdBy: toPublicId("user", row.created_by),
    createdAt: new Date(row.created_at).toISOString(),
    updatedAt: new Date(row.updated_at).toISOString(),
    stageAt: new Date(row.stage_at).toISOString(),
  };
}

/** The fields an edit may set, in the order the SET list writes them. */
const FIELD_ORDER = [
  "academyName",
  "contactName",
  "contactRole",
  "email",
  "phone",
  "country",
  "athletes",
  "branches",
  "source",
  "demoAt",
  "plan",
] as const satisfies readonly (keyof SalesLeadFields)[];

/** The column of each field. */
const FIELD_COLUMNS: Record<(typeof FIELD_ORDER)[number], { column: string; cast?: string }> = {
  academyName: { column: "academy_name" },
  contactName: { column: "contact_name" },
  contactRole: { column: "contact_role" },
  email: { column: "email" },
  phone: { column: "phone" },
  country: { column: "country" },
  athletes: { column: "athletes" },
  branches: { column: "branches" },
  source: { column: "source" },
  demoAt: { column: "demo_at", cast: "::timestamptz" },
  plan: { column: "plan" },
};

/** Pure: the SET list and values of an edit, in a fixed column order. */
export function updateSet(
  f: SalesLeadFields,
  stage: string | null,
  now: string,
): { set: string; values: unknown[] } {
  const parts: string[] = [];
  const values: unknown[] = [];
  for (const key of FIELD_ORDER) {
    if (!(key in f)) continue;
    const c = FIELD_COLUMNS[key];
    parts.push(`${c.column} = ?${c.cast ?? ""}`);
    values.push(f[key] ?? null);
  }
  if (stage) {
    // Back to a manual stage drops the old invitation (the invite itself stays on the Invites page).
    parts.push("stage = ?", "invite_id = NULL", "invited_at = NULL", "stage_at = ?::timestamptz");
    values.push(stage, now);
  }
  parts.push("updated_at = ?::timestamptz");
  values.push(now);
  return { set: parts.join(", "), values };
}
