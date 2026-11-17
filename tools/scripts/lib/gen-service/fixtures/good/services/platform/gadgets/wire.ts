import type { Header, Query } from "encore.dev/api";

export interface GadgetWire {
  id: string;
  name: string;
}

export interface ListGadgetsRequest {
  key: string;
  limit?: Query<number>;
}

export interface RenameGadgetRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
  name: string;
}
