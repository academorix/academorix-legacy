/*
 * The active scope's path, readable outside React (ACA-2653 R2, moved from the console's tenancy provider): the
 * web API client sends it as `X-Scope-Path` (`createWebHttpClient({ scopePath })`) and Refine's data provider
 * filters every list to it, neither of which can use a hook. The app's TenantProvider publishes it when the
 * active scope changes; it is a view filter the server re-checks against the caller's grants, never a permission.
 */
let currentPath: string | null = null;

export const activeScope = {
  /** The scope path lists are filtered to, or null for "All". */
  path: (): string | null => currentPath,
  set(path: string | null): void {
    currentPath = path;
  },
};
