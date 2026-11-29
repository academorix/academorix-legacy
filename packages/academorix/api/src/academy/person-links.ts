/**
 * Academorix ID links — cross-academy person linking (the contract).
 *
 * FIXTURE ONLY TODAY. The real version needs (1) a platform person registry
 * service that owns `GlobalPerson` outside every tenant database, and (2) a
 * data-residency decision: where that registry lives when academies in the UAE
 * and Saudi Arabia link the same child. Neither exists yet; this contract is
 * what that service will serve.
 *
 * - `lookupAcademorixId` answers exactly `{ found }` (id AND date of birth must
 *   match), is rate limited per caller (`resource_exhausted`) and is logged.
 * - A request shares nothing until the guardian — or the athlete, if an adult —
 *   approves in the app, choosing a subset of the requested fields. Medical and
 *   safeguarding data are never shareable.
 * - Either side can end a link; every lookup, decision, end and shared read is
 *   audited.
 */
import type {
  GlobalPerson,
  Id,
  Iso,
  IsoDate,
  LookupResult,
  PersonLink,
  PersonLinkStatus,
  ShareField,
  SharedRecord,
} from "@academorix/domain";

import type { Idempotent } from "../core/idempotency";

/** A link as an academy sees it. */
export interface PersonLinkView extends Omit<PersonLink, "status"> {
  /** Effective (a lapsed pending request reads "expired"). */
  status: PersonLinkStatus;
  /** "01JZ-AIN7-F3K9". */
  displayId: string;
  direction: "sent" | "received";
  /** Received: our athlete's name. Sent: the shared name, only when "name" was granted. */
  personName: string | null;
  /** Received only: our athlete. */
  athleteId: Id<"athlete"> | null;
  requestedByName: string | null;
  /** Sent + approved: the shared record can be opened. */
  canReadShared: boolean;
  canWithdraw: boolean;
}

export interface LookupLogRow {
  at: Iso;
  byName: string;
  queriedHint: string;
  found: boolean;
  limited: boolean;
}

export interface PersonLinksOverview {
  sent: readonly PersonLinkView[];
  received: readonly PersonLinkView[];
  /** This academy's own lookups (most recent first). */
  lookups: readonly LookupLogRow[];
  can: { request: boolean };
  limit: { max: number; remaining: number; windowMinutes: number };
}

/** A request as the deciding family sees it in the app. */
export interface FamilyLinkRequest {
  id: Id<"personLink">;
  athleteId: Id<"athlete">;
  athleteName: string;
  displayId: string;
  requesterTenantName: string;
  purpose: string;
  requestedFields: readonly ShareField[];
  grantedFields: readonly ShareField[];
  status: PersonLinkStatus;
  createdAt: Iso;
  expiresAt: Iso;
  decidedAt: Iso | null;
  /** "guardians" = a parent decides; "self" = the adult athlete does. */
  decidedBy: "self" | "guardians";
  canDecide: boolean;
  canRevoke: boolean;
}

export interface FamilyAcademorixIds {
  /** Children (or yourself) and their Academorix IDs — to give another academy. */
  people: readonly {
    athleteId: Id<"athlete">;
    name: string;
    personId: GlobalPerson["id"];
    displayId: string;
  }[];
  requests: readonly FamilyLinkRequest[];
}

export interface PersonLinksApi {
  // academy (console)
  lookupAcademorixId(input: { personId: string; dateOfBirth: IsoDate }): Promise<LookupResult>;
  requestPersonLink(
    input: Idempotent & {
      personId: string;
      dateOfBirth: IsoDate;
      fields: readonly string[];
      purpose: string;
      athleteId?: Id<"athlete"> | null;
    },
  ): Promise<PersonLinkView>;
  personLinks(): Promise<PersonLinksOverview>;
  withdrawPersonLink(input: Idempotent & { linkId: Id<"personLink"> }): Promise<PersonLinkView>;
  /** Sent + approved only; every read is audited. */
  sharedPersonRecord(linkId: Id<"personLink">): Promise<SharedRecord>;

  // family (app)
  myAcademorixIds(): Promise<FamilyAcademorixIds>;
  decidePersonLink(
    input: Idempotent & { linkId: Id<"personLink">; approve: boolean; fields?: readonly string[] },
  ): Promise<FamilyLinkRequest>;
  revokePersonLink(input: Idempotent & { linkId: Id<"personLink"> }): Promise<FamilyLinkRequest>;
}
