// Academorix file contract:
// Purpose: Declares the service's MikroORM entities (promotions, status chips, providers, change history, catalogue versions, redirects, counters, page schedules) and their JSON shapes.
// Boundary: what entities.model declares and nothing the rest of the site_control module owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
import { publicIdPk, publicIdRef } from "@academorix/db";
import { defineEntity, p, type InferEntity } from "@mikro-orm/core";

/*
 * website's entities. Every table is GLOBAL by design (Academorix's own marketing site, no tenant):
 * access is code-enforced behind the roster capability `website` (operators) and the public reads
 * return only visitor-safe fields. See migrations/1_website.up.sql.
 */

const ts = () => p.datetime().columnType("timestamptz");

export interface PromotionCopyLocale {
  tag: string;
  text: string;
  linkLabel: string;
  dismissLabel: string;
  ariaLabel: string;
}
export type PromotionCopy = Partial<Record<"en" | "ar" | "ru", Partial<PromotionCopyLocale>>>;
export interface PromotionTargets {
  mode: "all" | "groups" | "paths";
  groups: string[];
  paths: string[];
  excludePaths: string[];
}

export const PromotionRow = defineEntity({
  name: "PromotionRow",
  tableName: "website_promotions",
  properties: {
    id: publicIdPk("websitePromotion"),
    key: p.text(),
    revision: p.integer(),
    revisionOf: publicIdRef("websitePromotion").nullable(),
    name: p.text(),
    kind: p.text(),
    copy: p.json<PromotionCopy>(),
    linkHref: p.text(),
    targets: p.json<PromotionTargets>(),
    startsAt: ts().nullable(),
    endsAt: ts().nullable(),
    priority: p.integer(),
    liveSource: p.text(),
    offerKey: p.text(),
    state: p.text(),
    rejectionReason: p.text().nullable(),
    supersededAt: ts().nullable(),
    createdBy: publicIdRef("user").nullable(),
    createdAt: ts(),
    updatedAt: ts(),
    submittedBy: publicIdRef("user").nullable(),
    submittedAt: ts().nullable(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: ts().nullable(),
    pausedAt: ts().nullable(),
    endedAt: ts().nullable(),
    endedBy: publicIdRef("user").nullable(),
  },
});

export const StatusChipRow = defineEntity({
  name: "StatusChipRow",
  tableName: "website_status_chips",
  properties: {
    key: p.text().primary(),
    label: p.text(),
    kind: p.text(),
    status: p.text(),
    notes: p.json<Partial<Record<"en" | "ar" | "ru", string>>>(),
    changedBy: publicIdRef("user").nullable(),
    changedAt: ts(),
    reason: p.text().nullable(),
  },
});

export const ProviderRow = defineEntity({
  name: "ProviderRow",
  tableName: "website_providers",
  properties: {
    key: p.text().primary(),
    showOnSite: p.boolean(),
    wording: p.json<Partial<Record<"en" | "ar" | "ru", string>>>(),
    subprocessor: p.boolean(),
    processingLocation: p.text().nullable(),
    purpose: p.json<Partial<Record<"en" | "ar" | "ru", string>>>(),
    changedBy: publicIdRef("user").nullable(),
    changedAt: ts(),
  },
});

export const ChangeRow = defineEntity({
  name: "ChangeRow",
  tableName: "website_changes",
  properties: {
    id: publicIdPk("websiteChange"),
    subject: p.text(),
    subjectKey: p.text(),
    subjectId: p.uuid().nullable(),
    action: p.text(),
    fromState: p.text().nullable(),
    toState: p.text().nullable(),
    fields: p.array().columnType("text[]"),
    version: p.integer().nullable(),
    reason: p.text().nullable(),
    actorUserId: publicIdRef("user"),
    at: ts(),
  },
});

export const CatalogueVersionRow = defineEntity({
  name: "CatalogueVersionRow",
  tableName: "website_catalogue_versions",
  properties: {
    id: publicIdPk("catalogueVersion"),
    version: p.integer(),
    state: p.text(),
    content: p.json<unknown>(),
    basedOn: p.integer().nullable(),
    note: p.text().nullable(),
    effectiveAt: ts().nullable(),
    rejectionReason: p.text().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    submittedBy: publicIdRef("user").nullable(),
    submittedAt: ts().nullable(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: ts().nullable(),
    scheduledBy: publicIdRef("user").nullable(),
    scheduledAt: ts().nullable(),
  },
});

/**
 * The redirects the landing edge applies (migration 4). The content endpoints read and write them with
 * raw SQL (a conflict-tolerant import, counters joined in one statement); the entity is here so the
 * schema-drift test covers the table. Ids are raw UUIDv7 (`uuidv7()`), never shown outside the service.
 */
export const RedirectDbRow = defineEntity({
  name: "RedirectDbRow",
  tableName: "website_redirects",
  properties: {
    id: p.uuid().primary(),
    fromPath: p.text(),
    toPath: p.text(),
    status: p.integer(),
    locales: p.boolean(),
    createdBy: p.uuid().nullable(),
    createdAt: ts(),
    updatedBy: p.uuid().nullable(),
    updatedAt: ts(),
  },
});

/** What the public site reports without personal data: fallbacks served and redirects used, per day (migration 4). */
export const ContentCountRow = defineEntity({
  name: "ContentCountRow",
  tableName: "website_content_counts",
  properties: {
    kind: p.text().primary(),
    path: p.text().primary(),
    locale: p.text().primary(),
    day: p.date().primary(),
    hits: p.integer(),
    firstAt: ts(),
    lastAt: ts(),
  },
});

/** A page publish an operator scheduled; the cron publishes what is due (migration 4). */
export const PageScheduleRow = defineEntity({
  name: "PageScheduleRow",
  tableName: "website_page_schedules",
  properties: {
    docType: p.text().primary(),
    slug: p.text().primary(),
    publishAt: ts(),
    locales: p.array().columnType("text[]"),
    scheduledBy: p.uuid(),
    scheduledAt: ts(),
  },
});

export const ENTITIES = [
  PromotionRow,
  StatusChipRow,
  ProviderRow,
  ChangeRow,
  CatalogueVersionRow,
  RedirectDbRow,
  ContentCountRow,
  PageScheduleRow,
];

export type PromotionEntity = InferEntity<typeof PromotionRow>;
export type CatalogueVersionEntity = InferEntity<typeof CatalogueVersionRow>;
