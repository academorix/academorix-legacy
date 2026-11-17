// Academorix file contract:
// Purpose: Holds an unused copy of the wire shapes under API-suffixed names, imported by nothing; the repo-tidy lane plans to delete it.
// Boundary: what wire-api.type declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md
// API contract types - using plain strings instead of Id<K> for Encore compatibility

// --- Organizations ---

export interface OrganizationWireAPI {
  scopeId: string;
  name: string;
  isDefault: boolean;
  canManage: boolean;
}

// --- Regions ---

export interface RegionWireAPI {
  id: string;
  name: string;
  currency: string;
  taxRate: number;
  countries: string[];
  canManage: boolean;
}

// --- Branches ---

export interface BranchWireAPI {
  scopeId: string;
  organizationScopeId: string;
  regionId: string;
  name: string;
  address: string;
  city: string;
  sports: string[];
  capacity: number | null;
  facilities: string[];
  canManage: boolean;
  blockedReason: string | null;
}

export interface BranchDetailWireAPI extends BranchWireAPI {
  teams: TeamSummaryWireAPI[];
}

export interface TeamSummaryWireAPI {
  teamId: string;
  scopeId: string;
  name: string;
  sportKey: string;
  ageGroup: string;
  level: string;
  capacity: number;
  enrolled: number;
  seasonId: string | null;
  status: string;
}

// --- Structure tree ---

export interface StructureNodeWireAPI {
  scopeId: string;
  scopePath: string;
  type: string; // academy | organization | branch | team
  name: string;
  status: string;
  children: StructureNodeWireAPI[];
}
