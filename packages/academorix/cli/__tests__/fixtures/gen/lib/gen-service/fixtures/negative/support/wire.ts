import type { Header } from "encore.dev/api";

export interface ThingWire {
  /** The topic tests publish it as a v1 event (G22). */
  version: 1;
  id: string;
}

export interface ThingDraftWire {
  name: string;
}

// Named request types of a write (the typed client names them); the generator reads each one.
export interface ThingKeyedWire {
  name: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface ThingOptionalKeyWire {
  name: string;
  idempotencyKey?: Header<"Idempotency-Key">;
}

export interface ThingMistypedKeyWire {
  name: string;
  idempotencyKey: Header<"X-Other">;
}

export interface ThingStringKeyWire {
  name: string;
  idempotencyKey: string;
}

export interface ThingTenantWire {
  name: string;
  tenantId: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface ThingChildWire extends ThingKeyedWire {
  more: string;
}

interface ThingHiddenWire {
  name: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export type ThingAliasWire = ThingKeyedWire;

export const hiddenSample: ThingHiddenWire | null = null;
