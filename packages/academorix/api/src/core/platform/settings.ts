import type {
  Account,
  BusinessEntity,
  BusinessEntityId,
  BusinessEntityStatus,
  BusinessEntityType,
  BusinessType,
  DataRegionId,
  Id,
} from "@academorix/domain";

/*
 * Account settings (`platform/tenancy` account + business entities, and per-scope settings
 * values). ONE store behind the API: commerce resolves invoice issuers from the same
 * business entities the console's Settings → Organization page edits, so a VAT number
 * added there shows up on the next invoice.
 *
 * Reads are owner / admin only (the account and its legal entities are private to the
 * people who run the business); writes carry an idempotency key like every write.
 */

export type AcademyStatus = "active" | "setup" | "suspended";

/** An academy (tenant) under the caller's account, as the Organization page lists it. */
export interface AccountAcademy {
  id: Id<"tenant">;
  slug: string;
  name: string;
  businessType: BusinessType;
  /** Human label for `businessType` ("Multi-sport academy"). */
  businessTypeLabel: string;
  status: AcademyStatus;
  brandColor: string;
  /** The academy's home data region (ADR 0046); `dataRegion(id)` gives its name and flag. */
  dataRegion: DataRegionId;
}

export type OrganizationRole = "owner" | "admin" | "viewer";

/** An academy inside an organization of the switcher. `member`: the caller can open it. */
export interface OrganizationAcademy extends AccountAcademy {
  member: boolean;
}

/**
 * One organization in the switcher (`GET /me/organizations`). `role` is null when the caller
 * reaches it only through an academy membership. The `can*` flags are the server's answer.
 */
export interface MyOrganization {
  id: string;
  name: string;
  role: OrganizationRole | null;
  academies: OrganizationAcademy[];
  canCreateAcademy: boolean;
  canManageMembers: boolean;
  canRename: boolean;
  canMoveAcademies: boolean;
}

/** What "Sign everyone out now" ended (`POST /organizations/:id/sessions/end`). */
export interface OrganizationSessionsEnded {
  /** Members whose sessions were ended. */
  people: number;
  /** Sessions ended. */
  ended: number;
  /** The caller's current session was kept. */
  keptMine: boolean;
}

/** One academy's figures in the organization home. Money: integer minor units of `currency`. */
export interface OrganizationAcademyRollup {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  dataRegion: string;
  currency: string;
  activeAthletes: number;
  overdueInvoices: number;
  overdueMinor: number;
  collected30dMinor: number;
  /** A count; null when the reader may not see it. */
  safeguardingConcerns30d: number | null;
  /** null = the first refresh is pending. */
  refreshedAt: string | null;
}

/** `GET /organizations/:id/home` */
export interface OrganizationHome {
  organization: { id: string; name: string; role: OrganizationRole };
  academies: OrganizationAcademyRollup[];
  totals: {
    academies: number;
    activeAthletes: number;
    overdueInvoices: number;
    safeguardingConcerns30d: number | null;
    /** Never summed across currencies. */
    money: { currency: string; overdueMinor: number; collected30dMinor: number }[];
  };
  /**
   * Show "finish single sign-on setup" (ACA-2677): the Ops floor requires single sign-on but the
   * organization's connection hasn't passed a test sign-in yet. The server's answer: true only for
   * a reader who manages the organization's single sign-on.
   */
  finishSsoSetup: boolean;
}

/** A member of an organization (`GET /organizations/:id/members`). */
export interface OrganizationMember {
  userId: string;
  name: string;
  email: string;
  role: OrganizationRole;
  /** `ten_…` ids; null = every academy of the organization. */
  academyIds: string[] | null;
  pending: boolean;
  createdAt: string;
  updatedAt: string;
}

/** A limit an organization plan sets; null = unlimited. */
export interface OrganizationLimits {
  academies: number | null;
  branches: number | null;
  activeAthletes: number | null;
  staffSeats: number | null;
}

/** What one more academy or branch adds per billing period, quoted before it is created. */
export interface OrganizationAddOnQuote {
  /** New add-on seats it would start billing (0 = inside the allowance). */
  seats: number;
  /** Integer minor units of the billing currency, per billing period. */
  periodMinor: number;
  /** False when the plan sells no add-on and the allowance is full (upgrade or contact sales). */
  allowed: boolean;
}

export type OrganizationInvoiceLineKind = "plan" | "academy" | "branch";

/** One line of an invoice the next period produces. */
export interface OrganizationInvoiceLine {
  kind: OrganizationInvoiceLineKind;
  tenantId: string | null;
  scopeId: string | null;
  label: string;
  /** True when the line is an add-on seat past the plan's allowance. */
  addOn: boolean;
  amountMinor: number;
}

/** One invoice of the next period: the organization's (null entity) or an academy's own entity. */
export interface OrganizationInvoicePreview {
  billingEntityId: string | null;
  lines: OrganizationInvoiceLine[];
  totalMinor: number;
}

/**
 * `GET /account/billing` — the organization's billing (row 2.72): usage against the plan, add-on
 * seats billed now and quoted before checkout, and the next period's invoices. Every amount is in
 * `currency` (integer minor units). Owners / admins of the organization with
 * `settings.billing.manage` only; anyone else is refused by the server.
 */
export interface OrganizationBilling {
  accountId: string;
  /** null = no plan record (sales-provisioned: no limits, no add-ons). */
  plan: string | null;
  name: string;
  interval: "month" | "year";
  currency: string;
  limits: OrganizationLimits | null;
  usage: {
    academies: number;
    branches: number;
    activeAthletes: number;
    staffSeats: number;
    /** True when some academy's counts were unavailable. */
    partial: boolean;
  };
  addOnSeats: { academy: number; branch: number };
  nextAddOn: { academy: OrganizationAddOnQuote; branch: OrganizationAddOnQuote };
  invoices: OrganizationInvoicePreview[];
}

/** A branch on the organization map; `location` null = listed, not drawn (never geocoded). */
export interface OrganizationMapBranch {
  scopeId: string;
  name: string;
  city: string;
  location: { lat: number; lng: number } | null;
}

/** An academy in the caller's organization reach, with its live branches. */
export interface OrganizationMapAcademy {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  /** The academy's home data region (ADR 0046). */
  dataRegion: string;
  branches: OrganizationMapBranch[];
}

/** `GET /account/map` — the academies in the caller's organization reach (ADR 0030). */
export interface OrganizationMap {
  organization: { id: string; name: string };
  academies: OrganizationMapAcademy[];
}

/** Settings values for one settings page at one scope. */
export type SettingsValues = Record<string, string | number | boolean | readonly string[] | null>;

export interface BusinessEntityInput {
  legalName: string;
  country: string;
  type: BusinessEntityType;
  vatNumber: string | null;
  crNumber: string | null;
  address: string;
}

export type BusinessEntityPatch = Partial<
  Omit<BusinessEntity, "id" | "accountId" | "ibanMasked" | "documents" | "verificationStatus">
> & {
  /** Write-only; null clears it. */
  iban?: string | null;
  /** The whole document list: `entity_document` uploads (`fil_…`); omit to keep it. */
  documentIds?: string[];
};

export interface SettingsApi {
  /** `GET /account` — the account that owns the active academy. */
  account(): Promise<Account>;
  /** `PATCH /account` */
  renameAccount(input: { idempotencyKey: string; name: string }): Promise<Account>;
  /** `GET /account/entities` — every business entity, archived ones included. */
  businessEntities(): Promise<readonly BusinessEntity[]>;
  /** `POST /account/entities` */
  createBusinessEntity(
    input: { idempotencyKey: string } & BusinessEntityInput,
  ): Promise<BusinessEntity>;
  /** `PATCH /account/entities/:id` — also archives / restores through `status`. */
  updateBusinessEntity(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    patch: BusinessEntityPatch;
  }): Promise<BusinessEntity>;
  /**
   * `PUT /account/entities/:id/vat-status` — the owner's answer to "Is this business registered
   * for VAT?". `not_registered` ("Not registered yet") is a valid answer; `registered` needs a valid
   * tax number (omit to keep the stored one) and takes the day VAT applies from (default today).
   * Issued invoices never change.
   */
  setEntityVatStatus(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    status: "not_registered" | "registered";
    vatNumber?: string | null;
    effectiveFrom?: string | null;
  }): Promise<BusinessEntity>;
  /** `PUT /account/entities/:id/status` */
  setBusinessEntityStatus(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
    status: BusinessEntityStatus;
  }): Promise<BusinessEntity>;
  /**
   * `PUT /account/entities/:id/verification` — send the entity for verification (KYB). Needs an
   * IBAN on file and complete tax details (`failed_precondition` names what is missing); a repeat
   * while pending is a no-op. Any later legal or bank edit resets it to unverified.
   */
  requestEntityVerification(input: {
    idempotencyKey: string;
    id: BusinessEntityId;
  }): Promise<BusinessEntity>;
  /**
   * `GET /account/entities/:entityId/documents/:fileId` — a signed GET URL (5 min) for one of the
   * entity's legal documents, from any academy of the account (owners / admins).
   */
  entityDocumentUrl(input: {
    entityId: BusinessEntityId;
    fileId: Id<"file">;
  }): Promise<{ url: string; expiresAt: string }>;
  /** `GET /account/academies` */
  accountAcademies(): Promise<readonly AccountAcademy[]>;
  /** `GET /me/organizations` — the switcher; needs no active academy. */
  myOrganizations(): Promise<readonly MyOrganization[]>;
  /** `GET /organizations/:id/home` — figures per academy in reach; the server decides who reads. */
  organizationHome(id: string): Promise<OrganizationHome>;
  /** `GET /organizations/:id/members` — owners / admins only (anyone else is refused). */
  organizationMembers(id: string): Promise<readonly OrganizationMember[]>;
  /**
   * `POST /organizations/:id/sessions/end` — "Sign everyone out now" (owners / admins; anyone else
   * is refused): ends every session of the organization's members now, keeping the caller's
   * current one unless `includeMine`. Audited in each academy.
   */
  endOrganizationSessions(input: {
    idempotencyKey: string;
    organizationId: string;
    includeMine: boolean;
  }): Promise<OrganizationSessionsEnded>;
  /**
   * `GET /account/billing` — the active academy's organization billing: usage against the plan,
   * add-on quotes and the next period's invoices. Organization owners / admins with
   * `settings.billing.manage`; anyone else gets `permission_denied`.
   */
  organizationBilling(): Promise<OrganizationBilling>;
  /**
   * `GET /account/map` — the academies in the caller's organization reach with each branch's stored
   * pin (null = no pin). Organization members only; anyone else gets `permission_denied`.
   */
  organizationMap(): Promise<OrganizationMap>;
  /** `GET /settings/:key` — `key` = `<scopeId|tenant>:<page>`. */
  scopeSettings(key: string): Promise<SettingsValues>;
  /** `PATCH /settings/:key` — merges `values` into the stored ones. */
  saveScopeSettings(input: {
    idempotencyKey: string;
    key: string;
    values: SettingsValues;
  }): Promise<SettingsValues>;
}
