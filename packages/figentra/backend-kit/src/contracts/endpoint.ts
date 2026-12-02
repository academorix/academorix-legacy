/*
 * Types of `defineEndpoint()` (backlog 14.17, cbc6fc6270:docs/plans/define-app.md). Options are read by
 * `figentra encore compose` at build time: the Encore part becomes literal `api()` options, the rest
 * goes into the app-wide endpoint registry (`services/endpoints.json`).
 */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export type ToolRisk = "low" | "medium" | "high";

export interface EndpointOptions {
  /** Encore `expose`; default true. An internal endpoint (cron target, `~encore/clients` only) sets false. */
  expose?: boolean;
  /** Encore `auth`; default true. A public endpoint (health, webhook, public content) sets false. */
  auth?: boolean;
  /** Required when exposed. */
  method?: HttpMethod;
  /** Required when exposed; Encore path syntax (`/equipment/loans/:id/return`). */
  path?: string;
  /** Resource the endpoint reads or writes — hooks query keys, Refine CRUD mapping, ⌘K. */
  resource?: string;
  /** Resources whose queries a successful call invalidates. */
  invalidates?: string[];
  /** The caller must send an idempotency key; generated hooks add one. */
  idempotent?: boolean;
  /** Permission key (`equipment.loans.manage`) — server check, permission catalog, console `useCan`. */
  permission?: string;
  /** Special-category data (ACA-3002): no client caching (gcTime 0), never persisted, never an AI/MCP tool. Encore's own trace-redaction `sensitive` is a different flag. */
  specialCategory?: boolean;
  /** Audit action name (`loan.returned`). */
  audit?: string;
  /** AI/MCP tool exposure; the tool runs the same permission check as a human. */
  tool?: { expose: boolean; risk: ToolRisk };
}

/** One registry entry: the options with Encore's defaults applied. */
export interface EndpointRegistryEntry extends EndpointOptions {
  expose: boolean;
  auth: boolean;
}

/** `services/endpoints.json`: `"<service>.<export>"` → entry, keys sorted. */
export type EndpointRegistry = Record<string, EndpointRegistryEntry>;

/** What a handler receives besides the request: the service's context (auth …) plus its own options. */
export type EndpointContext<Extra = object> = Extra & { options: Readonly<EndpointOptions> };

export interface EndpointDefinition<Req, Res, Extra = object> {
  readonly kind: "endpoint";
  readonly options: Readonly<EndpointOptions>;
  readonly handler: (req: Req, ctx: EndpointContext<Extra>) => Promise<Res>;
  /** What the generated `api()` wrapper calls. */
  run(...args: undefined extends Req ? [req?: Req] : [req: Req]): Promise<Res>;
}
