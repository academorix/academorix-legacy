import { publicIdPk, publicIdRef, tenantColumns, tenantFilters } from "@academorix/db";
import type {
  AbTest,
  AudienceFilters,
  CampaignSchedule,
  InAppSpec,
  MarketingContent,
  SiteDocument,
} from "@academorix/domain";
import { defineEntity, p } from "@mikro-orm/core";

/*
 * marketing's tables (migrations/1_marketing.up.sql, 2_automations.up.sql). Handlers read and write through
 * `withTenant` with SQL; the entities keep the schema-drift check honest.
 */

const ts = () => p.datetime().columnType("timestamptz");
const tsNull = () => p.datetime().columnType("timestamptz").nullable();

// The former `marketing_settings` row moved to the Settings Service (./settings.ts, row 2.8).

export const AudienceRow = defineEntity({
  name: "AudienceRow",
  tableName: "audiences",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("audience"),
    ...tenantColumns(),
    name: p.text(),
    filters: p.json<AudienceFilters>(),
    lastCount: p.integer().nullable(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    archivedAt: tsNull(),
  },
});

export const TemplateRow = defineEntity({
  name: "TemplateRow",
  tableName: "templates",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("marketingTemplate"),
    ...tenantColumns(),
    name: p.text(),
    channels: p.array().columnType("text[]"),
    content: p.json<MarketingContent>(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
    archivedAt: tsNull(),
  },
});

export const TemplateVersionRow = defineEntity({
  name: "TemplateVersionRow",
  tableName: "template_versions",
  filters: tenantFilters(),
  properties: {
    templateId: publicIdPk("marketingTemplate").fieldName("template_id"),
    /** Part of the key with the template: one row per version (migration 5). */
    version: p.integer().primary(),
    name: p.text(),
    channels: p.array().columnType("text[]"),
    content: p.json<MarketingContent>(),
    updatedBy: publicIdRef("user").fieldName("updated_by"),
    updatedAt: ts().fieldName("updated_at"),
  },
});

export const CampaignRow = defineEntity({
  name: "CampaignRow",
  tableName: "campaigns",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("campaign"),
    ...tenantColumns(),
    name: p.text(),
    kind: p.text(),
    state: p.text(),
    audienceId: publicIdRef("audience").nullable(),
    audience: p.json<AudienceFilters>(),
    audienceLabel: p.text(),
    channels: p.array().columnType("text[]"),
    templateId: publicIdRef("marketingTemplate").nullable(),
    content: p.json<MarketingContent>(),
    schedule: p.json<CampaignSchedule>().nullable(),
    recipients: p.integer(),
    nextSendAt: tsNull(),
    occurrence: p.text().nullable(),
    createdBy: publicIdRef("user"),
    requestedBy: publicIdRef("user").nullable(),
    approvedBy: publicIdRef("user").nullable(),
    approvedAt: tsNull(),
    sentAt: tsNull(),
    cancelledAt: tsNull(),
    createdAt: ts(),
    updatedAt: ts(),
    version: p.integer(),
    abTest: p.json<AbTest>().nullable(),
    /** In-app format and window (row R1-100, migration 47), or null. */
    inApp: p.json<InAppSpec>().nullable(),
  },
});

export const ConsentRecordRow = defineEntity({
  name: "ConsentRecordRow",
  tableName: "consent_records",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("marketingConsent"),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    channel: p.text(),
    value: p.text(),
    source: p.text(),
    textVersion: p.text().nullable(),
    actorUserId: publicIdRef("user").nullable(),
    evidence: p.text().nullable(),
    at: ts(),
  },
});

export const SendRow = defineEntity({
  name: "SendRow",
  tableName: "sends",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("marketingSend"),
    ...tenantColumns(),
    campaignId: publicIdRef("campaign"),
    occurrence: p.text(),
    userId: publicIdRef("user"),
    channel: p.text(),
    status: p.text(),
    reason: p.text().nullable(),
    provider: p.text().nullable(),
    accountModel: p.text().nullable(),
    units: p.integer().nullable(),
    notificationId: publicIdRef("notification").nullable(),
    unsubscribeHash: p.text().nullable(),
    scheduledAt: ts(),
    sentAt: tsNull(),
    deliveredAt: tsNull(),
    openedAt: tsNull(),
    clickedAt: tsNull(),
    unsubscribedAt: tsNull(),
    createdAt: ts(),
    updatedAt: ts(),
    variant: p.text().nullable(),
    /** In-app (R1-100): times the member's app showed it, and when they closed it. */
    impressions: p.integer().default(0),
    dismissedAt: tsNull(),
  },
});

export const AutomationRow = defineEntity({
  name: "AutomationRow",
  tableName: "automations",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("marketingAutomation"),
    ...tenantColumns(),
    name: p.text(),
    audienceId: publicIdRef("audience"),
    channels: p.array().columnType("text[]"),
    content: p.json<MarketingContent>(),
    delayDays: p.integer(),
    status: p.text(),
    seededAt: tsNull(),
    evaluatedAt: tsNull(),
    createdBy: publicIdRef("user"),
    updatedBy: publicIdRef("user"),
    createdAt: ts(),
    updatedAt: ts(),
  },
});

export const AutomationEnrolmentRow = defineEntity({
  name: "AutomationEnrolmentRow",
  tableName: "automation_enrolments",
  filters: tenantFilters(),
  properties: {
    ...tenantColumns(),
    automationId: publicIdPk("marketingAutomation"),
    userId: publicIdPk("user"),
    state: p.text(),
    enrolledAt: ts(),
    dueAt: ts(),
  },
});

export const ConversionRow = defineEntity({
  name: "ConversionRow",
  tableName: "campaign_conversions",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("marketingConversion"),
    ...tenantColumns(),
    campaignId: publicIdRef("campaign"),
    sendId: publicIdRef("marketingSend"),
    channel: p.text(),
    userId: publicIdRef("user"),
    kind: p.text(),
    sourceId: p.text(),
    amountMinor: p.integer().nullable(),
    currency: p.text().nullable(),
    occurredAt: ts(),
    createdAt: ts(),
  },
});

/** A family's referral code (referrals.ts, row 15.25). */
export const ReferralCodeRow = defineEntity({
  name: "ReferralCodeRow",
  tableName: "referral_codes",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    userId: publicIdRef("user").primary(),
    code: p.text(),
    createdAt: ts(),
  },
});

/** One family referring another (referrals.ts, row 15.25). */
export const ReferralRow = defineEntity({
  name: "ReferralRow",
  tableName: "referrals",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("referral"),
    ...tenantColumns(),
    code: p.text(),
    referrerUserId: publicIdRef("user"),
    refereeUserId: publicIdRef("user"),
    athleteId: p.text(),
    status: p.text(),
    rewardMonths: p.integer(),
    referrerReward: p.text().nullable(),
    refereeReward: p.text().nullable(),
    qualifyingSourceId: p.text().nullable(),
    createdAt: ts(),
    qualifiedAt: tsNull(),
    updatedAt: ts(),
    version: p.integer().default(1),
  },
});

export const KnownTenantRow = defineEntity({
  name: "KnownTenantRow",
  tableName: "known_tenants",
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    rootPath: p.text().nullable(),
    firstSeenAt: ts(),
  },
});

/** Website form fallback (website-leads.ts). Global by design: no tenant, no RLS. */
export const WebsiteLeadRow = defineEntity({
  name: "WebsiteLeadRow",
  tableName: "website_leads",
  properties: {
    id: p.uuid().primary(),
    kind: p.text(),
    ref: p.text().unique(),
    replyTo: p.text(),
    fields: p.json<{ name: string; value: string }[]>(),
    attempts: p.integer().default(0),
    lastError: p.text().nullable(),
    nextAttemptAt: ts().defaultRaw("now()"),
    createdAt: ts().defaultRaw("now()"),
  },
});

/** Website leads waiting for the Twenty CRM (crm-twenty.ts; global, no RLS). */
export const CrmLeadRow = defineEntity({
  name: "CrmLeadRow",
  tableName: "crm_leads",
  properties: {
    id: p.uuid().primary(),
    kind: p.text(),
    ref: p.text().unique(),
    email: p.text(),
    fields: p.json<{ name: string; value: string }[]>(),
    personId: p.text().nullable(),
    opportunityId: p.text().nullable(),
    attempts: p.integer().default(0),
    lastError: p.text().nullable(),
    nextAttemptAt: ts().defaultRaw("now()"),
    createdAt: ts().defaultRaw("now()"),
  },
});

/** Short links (short-links.ts). */
export const ShortLinkRow = defineEntity({
  name: "ShortLinkRow",
  tableName: "short_links",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("shortLink"),
    ...tenantColumns(),
    code: p.text().unique(),
    label: p.text(),
    targetUrl: p.text(),
    expiresAt: tsNull(),
    revokedAt: tsNull(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

/** Per-day scan counters: nothing that could identify a scanner. */
export const ShortLinkScanRow = defineEntity({
  name: "ShortLinkScanRow",
  tableName: "short_link_scans",
  filters: tenantFilters(),
  uniques: [{ properties: ["linkId", "day"], name: "short_link_scans_link_day_key" }],
  properties: {
    id: p.uuid().primary(),
    ...tenantColumns(),
    linkId: publicIdRef("shortLink"),
    day: p.date(),
    scans: p.integer().default(0),
  },
});

/** The public resolver's code -> tenant index. Global by design: no RLS, no personal data. */
export const ShortLinkCodeRow = defineEntity({
  name: "ShortLinkCodeRow",
  tableName: "short_link_codes",
  properties: {
    code: p.text().primary(),
    tenantId: publicIdRef("tenant"),
  },
});

/** The academy website (site.ts, ADR-0021): one document per academy, draft + published. */
export const SiteDocumentRow = defineEntity({
  name: "SiteDocumentRow",
  tableName: "site_documents",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    draft: p.json<SiteDocument>(),
    published: p.json<SiteDocument>().nullable(),
    version: p.integer(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
    publishedBy: publicIdRef("user").nullable(),
    publishedAt: tsNull(),
    /** Renderer of the live copy (migration 12): null = classic, `v2` = the redesigned one. */
    publishedRenderer: p.text().nullable(),
    /** The last v1 published document, kept at the first v2 publish (revert; older Workers). */
    classicPublished: p.json<SiteDocument>().nullable(),
    /** The last v1 draft, kept at the first v2 save (the old editor shows it read-only). */
    classicDraft: p.json<SiteDocument>().nullable(),
    /** Random per academy: public keys of chosen records are HMACs under it. */
    dataSalt: p.text().nullable(),
    /** The template the draft was started from (migration 24); null when none. */
    draftTemplate: p.text().nullable(),
    /** Members who saved the draft since it last went live (migration 24; user uuids). */
    draftEditors: p.array().columnType("text[]").defaultRaw("'{}'"),
  },
});

/**
 * The website's shared live draft (plan sites-builder §18, migration 13): the merged Yjs state
 * site-sync persists through `saveSiteLiveDocument`, which merges — never replaces — it.
 */
export const SiteLiveDocumentRow = defineEntity({
  name: "SiteLiveDocumentRow",
  tableName: "site_live_documents",
  filters: tenantFilters(),
  properties: {
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    ydocState: p.blob(),
    sizeBytes: p.integer(),
    /** The `site_documents.version` already folded into this state. */
    draftVersion: p.integer(),
    /** That draft as JSON: the base of the three-way fold of a draft saved elsewhere. */
    draftBase: p.json<Record<string, unknown>>(),
    updatedBy: publicIdRef("user"),
    updatedAt: ts(),
  },
});

/** A CSV contact import (row 2.75): counts only, never a row's content. */
export const ContactImportRow = defineEntity({
  name: "ContactImportRow",
  tableName: "contact_imports",
  filters: tenantFilters(),
  properties: {
    id: publicIdPk("contactImport"),
    ...tenantColumns(),
    channels: p.array().columnType("text[]"),
    evidence: p.text(),
    textVersion: p.text(),
    totalRows: p.integer(),
    invalid: p.integer(),
    unmatched: p.integer(),
    notEligible: p.integer(),
    already: p.integer(),
    optedOut: p.integer(),
    invited: p.integer(),
    createdBy: publicIdRef("user"),
    createdAt: ts(),
  },
});

/** One imported person's double opt-in confirmation (token stored hashed). */
export const ConsentConfirmationRow = defineEntity({
  name: "ConsentConfirmationRow",
  tableName: "consent_confirmations",
  filters: tenantFilters(),
  properties: {
    // The key is (tenant_id, import_id, user_id), as migration 15 creates it.
    tenantId: publicIdPk("tenant").fieldName("tenant_id"),
    importId: publicIdPk("contactImport"),
    userId: publicIdPk("user"),
    channels: p.array().columnType("text[]"),
    status: p.text(),
    tokenHash: p.text().nullable(),
    textVersion: p.text().nullable(),
    expiresAt: tsNull(),
    sentAt: tsNull(),
    confirmedAt: tsNull(),
    createdAt: ts(),
  },
});

/**
 * A website preview grant, stored (site-preview.ts, migration 44, ACA-2463): the source of truth
 * for whether a preview token still works. The token's SHA-256 only; the cache entries carry the
 * grant's fields between calls, but every check needs this row and an end deletes it.
 */
export const SitePreviewGrantRow = defineEntity({
  name: "SitePreviewGrantRow",
  tableName: "site_preview_grants",
  filters: tenantFilters(),
  properties: {
    tokenHash: p.text().primary(),
    ...tenantColumns(),
    userId: publicIdRef("user"),
    expiresAt: ts(),
    createdAt: ts(),
  },
});

export const ENTITIES = [
  AudienceRow,
  TemplateRow,
  TemplateVersionRow,
  CampaignRow,
  ConsentRecordRow,
  SendRow,
  AutomationRow,
  AutomationEnrolmentRow,
  ConversionRow,
  ReferralCodeRow,
  ReferralRow,
  KnownTenantRow,
  WebsiteLeadRow,
  CrmLeadRow,
  ShortLinkRow,
  ShortLinkScanRow,
  ShortLinkCodeRow,
  SiteDocumentRow,
  SiteLiveDocumentRow,
  ContactImportRow,
  ConsentConfirmationRow,
  SitePreviewGrantRow,
];
