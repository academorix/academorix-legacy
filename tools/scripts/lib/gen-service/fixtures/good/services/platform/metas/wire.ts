import type { Header, Query } from "encore.dev/api";

export interface MetaWire {
  id: string;
  name: string;
}

export interface ListMetasRequest {
  q?: Query<string>;
}

export interface MetaDraft {
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
}
