/**
 * Identity verification (KYC + KYB) contract, ADR 0012: normalized statuses, reason codes, policy,
 * events and the provider-neutral adapter interfaces. Pure types and rules; the service
 * `services/platform/identity/verification` owns storage, endpoints and the provider adapters.
 */
export * from "./contract";
export * from "./provider";
export * from "./policy";
