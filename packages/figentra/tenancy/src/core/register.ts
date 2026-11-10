import type { ScopeNodeShape, TenantScopeConfig } from "./scopes";

/*
 * The snapshot this package reads, and how a product tells it the exact type.
 *
 * The provider, the model and the switchers only need the fields in `TenancySnapshotShape`. A
 * product's snapshot carries more (its tenant record, its id and role types), and the hooks
 * should hand those back untouched. The product registers its type once, in the app:
 *
 *   declare module "@academorix/tenancy" {
 *     interface TenancyRegister {
 *       snapshot: MySnapshot;
 *     }
 *   }
 *
 * Without a registration the hooks answer with the shape below. Nothing here names a product.
 */

/** The tenant fields the switchers and the branding read. */
export interface TenantShape {
  id: string;
  name: string;
  logoUrl: string | null;
  /** Brand accent (hex). */
  brandColor: string;
}

/** One tenant the caller belongs to (drives the tenant switcher). */
export interface TenantMembershipShape {
  tenant: TenantShape;
  personas: readonly string[];
}

/** What `TenantProvider` needs from the server's tenancy answer. */
export interface TenancySnapshotShape {
  /** The paying account behind the tenant; this package passes it through unread. */
  account: unknown;
  tenant: TenantShape;
  memberships: readonly TenantMembershipShape[];
  /** The levels this tenant uses and its label overrides. */
  scopeConfig: TenantScopeConfig;
  /** The part of the tree the caller can see: granted subtrees plus their ancestors. */
  scopes: readonly ScopeNodeShape[];
  /** ltree paths the caller holds grants on in this tenant. */
  grantedPaths: readonly string[];
  /** The caller's console role in this tenant, if any (presentation only). */
  consoleRole: string | null;
  /** Flags / entitlements for this tenant. */
  flags: Readonly<Record<string, boolean>>;
}

/** Augmented by the product's app with `snapshot: <its snapshot type>`. */
export interface TenancyRegister {}

/** The registered snapshot type, or the shape when the product registered none. */
export type TenancySnapshot = TenancyRegister extends {
  snapshot: infer S extends TenancySnapshotShape;
}
  ? S
  : TenancySnapshotShape;

/** A node of the registered snapshot's scope tree. */
export type ScopeNode = TenancySnapshot["scopes"][number];
