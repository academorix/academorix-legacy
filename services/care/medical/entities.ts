import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import type {
  Allergy,
  EmergencyContact,
  EmergencyPlan,
  Immunisation,
  MedicalCondition,
} from "@academorix/domain";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/* medical's tables — all tenant-owned, all special category (see AGENTS.md). */

const ts = () => p.datetime().columnType("timestamptz");

export const CardRow = defineEntity({
  name: "CardRow",
  tableName: "cards",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    allergies: p.json<Allergy[]>().defaultRaw("'[]'"),
    conditions: p.json<MedicalCondition[]>().defaultRaw("'[]'"),
    medications: p.json<string[]>().defaultRaw("'[]'"),
    emergencyContacts: p.json<EmergencyContact[]>().defaultRaw("'[]'"),
    bloodType: p.text().nullable(),
    /** Optimistic lock: bumped on every save; a save names the version its form loaded. */
    version: p.integer().default(0),
    /** The alert-flag rule this record's flag was last published under (`alert-flag.ts`). */
    alertRule: p.integer().default(2),
    updatedAt: ts(),
    updatedBy: publicIdRef("user"),
  },
});

export const ProfileRow = defineEntity({
  name: "ProfileRow",
  tableName: "profiles",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    immunisations: p.json<Immunisation[]>().defaultRaw("'[]'"),
    emergencyPlan: p.json<EmergencyPlan | null>().nullable(),
    /** Optimistic lock over immunisations, plan and clinical notes (one save writes all three). */
    version: p.integer().default(0),
    /** The alert-flag rule this record's flag was last published under (`alert-flag.ts`). */
    alertRule: p.integer().default(2),
    updatedAt: ts(),
    updatedBy: publicIdRef("user"),
  },
});

/** Behind a RESTRICTIVE policy: only `withClinical` (after the permission check) sees rows. */
export const ClinicalRow = defineEntity({
  name: "ClinicalRow",
  tableName: "clinical_notes",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    notes: p.text(),
    updatedAt: ts(),
    updatedBy: publicIdRef("user"),
  },
});

export const InjuryRow = defineEntity({
  name: "InjuryRow",
  tableName: "injuries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("injury"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    label: p.text(),
    occurredOn: p.text(),
    incidentId: p.text().nullable(),
    status: p.text(),
    resolvedBy: publicIdRef("clearance").nullable(),
    resolvedOn: p.text().nullable(),
    recordedBy: publicIdRef("user"),
    recordedAt: ts(),
  },
});

/** Clinical kinds sit behind a RESTRICTIVE policy: only `withClinical` sees or writes them. */
export const InjuryEntryRow = defineEntity({
  name: "InjuryEntryRow",
  tableName: "injury_entries",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("injuryEntry"),
    ...tenantColumns(),
    injuryId: publicIdRef("injury"),
    kind: p.text(),
    body: p.text(),
    fileId: publicIdRef("file").nullable(),
    enteredOn: p.text(),
    recordedBy: publicIdRef("user"),
    recordedAt: ts(),
  },
});

export const ClearanceRow = defineEntity({
  name: "ClearanceRow",
  tableName: "clearances",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("clearance"),
    ...tenantColumns(),
    athleteId: publicIdRef("athlete"),
    kind: p.text(),
    outcome: p.text(),
    restrictions: p.text().nullable(),
    issuedOn: p.text(),
    expiresOn: p.text().nullable(),
    issuedBy: publicIdRef("user"),
    issuedByName: p.text(),
    reference: p.text().nullable(),
    injuryId: publicIdRef("injury").nullable(),
    recordedAt: ts(),
  },
});

/** The clearance cron's once-only marks (row 2.55); `clearances` itself is append-only. */
export const ClearanceReminderRow = defineEntity({
  name: "ClearanceReminderRow",
  tableName: "clearance_reminders",
  filters: tenantFilters(),
  properties: {
    id: p.text().primary(),
    ...tenantColumns(),
    clearanceId: publicIdRef("clearance"),
    step: p.text(),
    sentAt: ts(),
  },
});

/** J3: that a guardian answered the medical-card prompt, and when. No card value lives here. */
export const CardPromptRow = defineEntity({
  name: "CardPromptRow",
  tableName: "card_prompts",
  filters: tenantFilters(),
  properties: {
    athleteId: publicIdPk("athlete").fieldName("athlete_id"),
    ...tenantColumns(),
    state: p.text(),
    answeredBy: publicIdRef("user"),
    answeredAt: ts(),
    remindAt: ts().nullable(),
  },
});

export const ENTITIES = [
  CardPromptRow,
  CardRow,
  ProfileRow,
  ClinicalRow,
  InjuryRow,
  InjuryEntryRow,
  ClearanceRow,
  ClearanceReminderRow,
];

export type Card = InferEntity<typeof CardRow>;
export type Injury = InferEntity<typeof InjuryRow>;
export type InjuryEntryEntity = InferEntity<typeof InjuryEntryRow>;
export type ClearanceEntity = InferEntity<typeof ClearanceRow>;
