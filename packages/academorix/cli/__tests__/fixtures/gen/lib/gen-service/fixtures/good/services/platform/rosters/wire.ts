import type { Header } from "encore.dev/api";

export interface RosterWire {
  id: string;
  note: string | null;
}

export interface RegisterRosterRequest {
  idempotencyKey?: Header<"Idempotency-Key">;
  name: string;
}
