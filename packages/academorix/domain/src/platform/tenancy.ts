import type { DataRegionId } from "./data-regions";
import type { Id, Iso, IsoDate } from "../core/ids";
import type { SportKey, TenantSport } from "../sports/sports";

export type BusinessType =
  | "sports_center"
  | "gym"
  | "activity_center"
  | "club"
  | "academy"
  | "multi_sport";

/** The customer — one academy business, the isolation boundary. */
export interface Tenant {
  id: Id<"tenant">;
  /** The paying account this academy belongs to (Account → Tenant(s) → scope tree). */
  accountId: Id<"account">;
  slug: string;
  name: string;
  businessType: BusinessType;
  logoUrl: string | null;
  /** Brand accent (hex) used to tint the tenant's surfaces. */
  brandColor: string;
  /** Tenant reporting currency (ISO 4217). */
  reportingCurrency: string;
  sports: readonly TenantSport[];
  /**
   * Where the academy's data lives (ADR 0046): its home region in `DATA_REGION_REGISTRY`, fixed
   * when the academy was created. Read-only everywhere.
   */
  dataRegion: DataRegionId;
}

/**
 * A node in the tenant's configurable scope tree (`scopes.ts`): academy (root) →
 * organization? → region? → branch? → team (leaf). `type` is a key from the tenant's
 * scope-type set (`defineScopeTypes`); `path` is the ltree path and a grant on a path
 * covers every descendant.
 */
export interface ScopeNode {
  id: Id<"scope">;
  /** Owning tenant. Optional where a caller holds a single tenant's tree. */
  tenantId?: Id<"tenant">;
  /** A scope-type key (`academy`, `organization`, `region`, `branch`, `team` in the preset). */
  type: string;
  name: string;
  path: string;
  parentId: Id<"scope"> | null;
  /** Archived nodes keep their path (history) but take no new children. Default active. */
  status?: ScopeStatus;
}

export type ScopeStatus = "active" | "archived";

/** @deprecated Scope types are configurable — use `AcademorixScopeTypeKey` or a `ScopeTypeSet`'s keys. */
export type ScopeKind = "organization" | "branch" | "team";

/** Commercial context a branch bills under — not a place, not a scope level. */
export interface Region {
  id: Id<"region">;
  name: string;
  currency: string;
  locale: string;
  timezone: string;
  /** VAT/sales tax in basis points (500 = 5%). */
  taxBps: number;
  /** ISO 3166-1 alpha-2 country codes this region bills in. */
  countries: readonly string[];
}

/**
 * A sub-brand or division inside the tenant. It *is* a scope node, so its
 * identity is the node's id (no separate `org_` id). A default organization
 * always exists, so every code path is uniform.
 */
export interface Organization {
  scopeId: Id<"scope">;
  name: string;
  isDefault: boolean;
  /** Optional sub-brand accent (hex); falls back to the tenant's. */
  brandColor: string | null;
}

/** A physical venue. Its identity is its scope node id. */
/** A WGS-84 point (decimal degrees) — venue pins on console maps. */
export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface Branch {
  scopeId: Id<"scope">;
  organizationScopeId: Id<"scope">;
  regionId: Id<"region">;
  name: string;
  address: string;
  city: string;
  sports: readonly SportKey[];
  /** Athletes the venue can hold at once across all teams; null = not tracked. */
  capacity: number | null;
  /** Facilities on site ("25m pool", "3 floodlit pitches"). */
  facilities: readonly string[];
  /** The main site's position; absent until geocoded (list ↔ map toggles hide the map). */
  location?: GeoPoint | null;
}

export type SeasonStatus = "upcoming" | "active" | "closed" | "archived";

export interface Season {
  id: Id<"season">;
  /** The organization this season belongs to (one ACTIVE season per organization). */
  organizationScopeId: Id<"scope">;
  name: string;
  status: SeasonStatus;
  startsOn: IsoDate;
  endsOn: IsoDate;
  /** Age cut-off date used for eligibility (e.g. Jan 1). */
  ageCutoff: IsoDate;
  /** Earliest window opening / latest window closing — a summary of the season's windows. */
  registrationOpensAt: Iso | null;
  registrationClosesAt: Iso | null;
}

/** What a registration window admits into. */
export type WindowScope =
  | { kind: "season" }
  | { kind: "programme"; sportKey: SportKey }
  | { kind: "team"; teamId: Id<"team"> };

/** A period in which registrations are accepted, optionally capped. */
export interface RegistrationWindow {
  id: Id<"window">;
  seasonId: Id<"season">;
  name: string;
  opensAt: Iso;
  closesAt: Iso;
  /** Maximum registrations through this window; null = uncapped. */
  capacity: number | null;
  /** Registrations taken so far. */
  registered: number;
  scope: WindowScope;
}

/**
 * Age eligibility for one age group in a season. Ages are whole years on
 * `cutoff`, inclusive: U10 = `maxAge` 9 ("under 10 on the cut-off date").
 */
export interface AgeRule {
  id: Id<"ageRule">;
  seasonId: Id<"season">;
  ageGroup: string;
  cutoff: IsoDate;
  minAge: number | null;
  maxAge: number;
}

/** True when `scopePath` equals or sits under `grantedPath` (ltree `<@`). */
export function isWithin(scopePath: string, grantedPath: string): boolean {
  return scopePath === grantedPath || scopePath.startsWith(`${grantedPath}.`);
}
