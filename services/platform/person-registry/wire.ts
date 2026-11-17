// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header } from "encore.dev/api";

export interface RegisterRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  athleteId: string;
  dateOfBirth: string;
}

/** What the requesting academy / the family see. The person id is shown as a hint only. */
export interface LinkRequestWire {
  id: string;
  personHint: string;
  requesterTenantName: string;
  requestedFields: string[];
  purpose: string;
  status: string;
  grantedFields: string[];
  createdAt: string;
  expiresAt: string;
  decidedAt: string | null;
  endedAt: string | null;
  /** Home side only: the home athlete record the family controls. */
  homeAthleteId: string | null;
  version: number;
}

export interface DecideRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  id: string;
  approve: boolean;
  /** On approval: a subset of the requested fields. */
  fields?: string[];
}
