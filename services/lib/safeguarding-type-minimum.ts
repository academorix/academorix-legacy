/**
 * The platform flag behind the safeguarding minimum of document types and incident kinds (ACA-2708,
 * carried from ACA-1938): `care.safeguardingTypeMinimum`, on in development and staging, OFF in
 * production until its staging run. Read per request through `config.platformCapabilityFlag` by
 * people (`document-type-gate.ts`) and safety (`incident-kind-gate.ts`): the generated client
 * belongs to the calling service, so each keeps its own reader. Only an answer from the flag store
 * counts as on; an unreadable store reads as off, and off changes nothing.
 */
export const SAFEGUARDING_TYPE_MINIMUM_FLAG = "care.safeguardingTypeMinimum";
