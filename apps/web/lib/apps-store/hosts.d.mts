/** Types of `hosts.mjs` (the Apps store's host, address segment and production switch). */

export interface StoreRoute {
  source: string;
  destination: string;
  has?: { type: "host"; value: string }[];
  missing?: { type: "host"; value: string }[];
  permanent?: boolean;
}

export declare const APPS_STORE_HOSTS: Readonly<{ production: string; staging: string }>;
export declare const STORE_SEGMENT: "store";
export declare const APPS_STORE_IN_PRODUCTION: boolean;
export declare function storeOpen(appEnv: string | undefined, inProduction?: boolean): boolean;
export declare function storeOrigin(raw: string | undefined): string | null;
export declare function storeUrl(path: string, prefix: string, origin: string | null): string;
export declare function storeRewrites(prefixes: readonly string[]): StoreRoute[];
export declare function storeRedirects(
  prefixes: readonly string[],
  origin: string | null,
  open: boolean,
): StoreRoute[];
