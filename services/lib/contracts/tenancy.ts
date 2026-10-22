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
}

export interface TenantMembershipWire {
  tenant: { id: string; name: string; slug: string; logoUrl: string | null; brandColor: string };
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
  crNumber: string | null;
  address: string;
  bankName?: string | null;
  bankAccountName?: string | null;
  /** Masked (`AE07 •••• 1234`); the full IBAN never leaves the service. */
  ibanMasked?: string | null;
  /** unverified | pending | verified | rejected */
  verificationStatus?: string;
  status: string;
  assignedScopeIds: string[];
}

export interface AccountAcademyWire {
  id: string;
  slug: string;
  name: string;
  businessType: string;
  businessTypeLabel: string;
  status: string;
  brandColor: string;
}

/** One organization in the switcher (`GET /me/organizations`). */
export interface OrganizationWire {
  id: string;
  name: string;
  role: "owner" | "admin" | "viewer";
  academies: AccountAcademyWire[];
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
