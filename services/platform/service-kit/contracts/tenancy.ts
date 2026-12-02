/*
 * Wire shapes for tenancy. Field-for-field the @academorix/api / @academorix/domain types
 * (TenancySnapshot, ScopeNode, TenantScopeConfig, ScopeLevelsResult, Account, BusinessEntity),
 * with branded ids and literal unions widened to strings for Encore's parser.
 */

export interface TenantSportWire {
  sportKey: string;
  enabled: boolean;
  terminology?: Record<string, string>;
  activeAttributeKeys?: string[];
}

export interface TenantWire {
  id: string;
  accountId: string;
  slug: string;
  name: string;
  businessType: string;
  logoUrl: string | null;
  brandColor: string;
  reportingCurrency: string;
  sports: TenantSportWire[];
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. Read-only. */
  dataRegion: string;
}

export interface TenantMembershipWire {
  tenant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    brandColor: string;
    /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
    dataRegion?: string;
  };
  personas: string[];
}

export interface ScopeLabelOverrideWire {
  label?: string;
  pluralLabel?: string;
}

export interface TenantScopeConfigWire {
  enabled: string[];
  labels?: Record<string, ScopeLabelOverrideWire>;
}

export interface ScopeNodeWire {
  id: string;
  tenantId?: string;
  type: string;
  name: string;
  path: string;
  parentId: string | null;
  /** active | archived | provisioning */
  status?: string;
}

export interface TenancySnapshotWire {
  account: { id: string; name: string } | null;
  tenant: TenantWire;
  memberships: TenantMembershipWire[];
  scopeConfig: TenantScopeConfigWire;
  scopes: ScopeNodeWire[];
  grantedPaths: string[];
  consoleRole: string | null;
  flags: Record<string, boolean>;
}

export interface ScopeMoveWire {
  nodeId: string;
  name: string;
  type: string;
  fromParentId: string | null;
  toParentId: string | null;
  fromPath: string;
  toPath: string;
}

export interface ScopeLevelChangePreviewWire {
  created: ScopeNodeWire[];
  removed: { node: ScopeNodeWire; ownerAfter: string }[];
  moves: ScopeMoveWire[];
  after: ScopeNodeWire[];
  blocked: string[];
}

export interface ScopeLevelsResultWire {
  preview: ScopeLevelChangePreviewWire;
  applied: boolean;
  snapshot: TenancySnapshotWire;
}

export interface AccountWire {
  id: string;
  name: string;
  tenantIds: string[];
}

export interface BusinessEntityWire {
  id: string;
  accountId: string;
  legalName: string;
  country: string;
  type: string;
  vatNumber: string | null;
  /** unconfirmed | not_registered | registered (only `registered` charges VAT). */
  vatStatus?: "unconfirmed" | "not_registered" | "registered";
  /** `registered`: VAT applies to invoices issued on or after this day (YYYY-MM-DD); null = always. */
  vatEffectiveFrom?: string | null;
  crNumber: string | null;
  address: string;
  bankName?: string | null;
  bankAccountName?: string | null;
  /** Masked (`AE07 •••• 1234`); the full IBAN never leaves the service. */
  ibanMasked?: string | null;
  /** Uploaded legal documents (metadata only; downloads are signed by platform/files). */
  documents?: EntityDocumentWire[];
  /** unverified | pending | verified | rejected */
  verificationStatus?: string;
  status: string;
  assignedScopeIds: string[];
}

export interface EntityDocumentWire {
  id: string;
  name: string;
  mime: string;
  sizeBytes: number;
}

export interface AccountAcademyWire {
  id: string;
  slug: string;
  name: string;
  businessType: string;
  businessTypeLabel: string;
  status: string;
  brandColor: string;
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
  dataRegion: string;
}

// --- organizations above academies (BL 2.12) -----------------------------------------------

export type OrgRoleWire = "owner" | "admin" | "viewer";

/** An academy in the switcher. `member`: the caller can open it (`identity.switchTenant`). */
export interface OrganizationAcademyWire extends AccountAcademyWire {
  member: boolean;
}

/**
 * One organization in the switcher (`GET /me/organizations`). `role` is null when the caller
 * reaches the organization only through an academy membership (a coach, a guardian): they see
 * just their own academies and none of the organization actions.
 */
export interface OrganizationWire {
  id: string;
  name: string;
  role: OrgRoleWire | null;
  academies: OrganizationAcademyWire[];
  /** The server's answer — the console never recomputes it. */
  canCreateAcademy: boolean;
  canManageMembers: boolean;
  canRename: boolean;
  canMoveAcademies: boolean;
}

/** A member of an organization (`GET /organizations/:id/members`). */
export interface OrganizationMemberWire {
  userId: string;
  name: string;
  email: string;
  role: OrgRoleWire;
  /** Chosen academies (`ten_…`); null = every academy of the organization. */
  academyIds: string[] | null;
  /** The account's address is not verified yet: its academy access is inert until it is. */
  pending: boolean;
  createdAt: string;
  updatedAt: string;
}

/** An academy the organization role could not be applied to (e.g. its plan's staff logins are full). */
export interface OrganizationSkipWire {
  tenantId: string;
  reason: string;
}

export interface OrganizationMemberChangeWire {
  member: OrganizationMemberWire | null;
  skipped: OrganizationSkipWire[];
}

/** One academy's figures in the organization home. Money: integer minor units of `currency`. */
export interface AcademyRollupWire {
  tenantId: string;
  name: string;
  slug: string;
  status: string;
  /** The academy's home data region (ADR 0046): a registry id, e.g. `uae`. */
  dataRegion: string;
  currency: string;
  activeAthletes: number;
  overdueInvoices: number;
  overdueMinor: number;
  collected30dMinor: number;
  /** Safeguarding concerns raised in 30 days (count only); null when the reader may not see it. */
  safeguardingConcerns30d: number | null;
  /** When the figures were computed; null = not yet (the first refresh is pending). */
  refreshedAt: string | null;
}

/** `GET /organizations/:id/home` — the roll-up. RLS stays per academy. */
export interface OrganizationHomeWire {
  organization: { id: string; name: string; role: OrgRoleWire };
  academies: AcademyRollupWire[];
  totals: {
    academies: number;
    activeAthletes: number;
    overdueInvoices: number;
    safeguardingConcerns30d: number | null;
    /** Never summed across currencies. */
    money: { currency: string; overdueMinor: number; collected30dMinor: number }[];
  };
  /**
   * Show "finish single sign-on setup" (ACA-2677 finding 1): the Ops floor requires single sign-on
   * but the organization's connection hasn't passed a test sign-in, so the floor doesn't bind it
   * yet. Only ever true for a reader who manages its single sign-on (owners, admins of every
   * academy); false for everyone else.
   */
  finishSsoSetup: boolean;
}

// --- academy theme (spec 043) --------------------------------------------------------------

/** The Tenant Theme Input on the wire (@academorix/theming TenantThemeInput, unions widened). */
export interface TenantThemeInputWire {
  logo: { light: string | null; dark: string | null };
  /** Browser-tab icon (`fil_…` or https); missing/null = the product icon. */
  favicon?: string | null;
  /** oklch() after a save (hex accepted on input). */
  primary: string | null;
  accent: string | null;
  /** none | sm | md | lg | full */
  radius: string;
  fontId: string | null;
  /** light | dark | system */
  defaultMode: string;
  allowUserMode: boolean;
}

/** `GET /tenancy/theme`: the active academy theme (null = Academorix baseline). */
export interface TenantThemeWire {
  tenantId: string;
  theme: TenantThemeInputWire | null;
  /** The caller may edit it (`settings.tenant.edit`). */
  canEdit: boolean;
}
