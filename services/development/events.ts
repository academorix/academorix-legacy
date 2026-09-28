import { Topic } from "encore.dev/pubsub";

/*
 * Events development publishes. Subscribers import only the Topic from here.
 */

/**
 * `development.card-updated` v1 — an assessment saved new player-card values for an
 * enrollment. people may mirror `values` onto its enrollment record (`attributes`); the
 * notifications service may tell the family ("New assessment"). No notes, no names.
 */
export interface CardUpdatedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  enrollmentId: string;
  athleteId: string;
  teamId: string;
  sportKey: string;
  seasonId: string | null;
  values: Record<string, number | string | boolean>;
  changed: string[];
  /** The card moved up a tier ("bronze" → "silver"), when it did. */
  evolvedTo: string | null;
  assessmentId: string;
  occurredAt: string;
}

export const cardUpdated = new Topic<CardUpdatedV1>("card-updated", {
  deliveryGuarantee: "at-least-once",
});

/**
 * `development.award-issued` v1 — an award was issued (or revoked). Notifications tells the
 * athlete's guardians; nothing else leaves here (certificates are fetched through the API).
 */
export interface AwardIssuedV1 {
  version: 1;
  dedupeKey: string;
  tenantId: string;
  kind: "issued" | "revoked";
  awardId: string;
  athleteId: string;
  templateName: string;
  level: string | null;
  occurredAt: string;
}

export const awardIssued = new Topic<AwardIssuedV1>("award-issued", {
  deliveryGuarantee: "at-least-once",
});
