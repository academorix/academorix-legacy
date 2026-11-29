// API wire types use plain strings for Encore compatibility

// --- Organizations ---

export interface OrganizationWire {
  scopeId: string;
  name: string;
  isDefault: boolean;
  canManage: boolean;
}

// --- Regions ---

export interface RegionWire {
  id: string;
  name: string;
  currency: string;
  taxRate: number;
  countries: string[];
  canManage: boolean;
}

// --- Branches ---

export interface BranchWire {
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

export interface BranchDetailWire extends BranchWire {
  teams: TeamSummaryWire[];
}

export interface TeamSummaryWire {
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

export interface StructureNodeWire {
  scopeId: string;
  scopePath: string;
  type: string; // academy | organization | branch | team
  name: string;
  status: string;
  children: StructureNodeWire[];
}
