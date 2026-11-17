// Academorix file contract:
// Purpose: wire, part of this unit.
// Boundary: what wire declares and nothing the rest of this unit owns.
// Runtime: node
// Governing contract: docs/plans/member-standard-2026-11.md

import type { Header } from "encore.dev/api";

import type { PassKind, PassStatus } from "./domain";

/*
 * The shapes the wallet endpoints answer with, and the one named request type the generator
 * cannot write (the typed client names it, so it keeps its name: `RevokeRequest`).
 */

export interface WalletPassWire {
  id: string;
  kind: PassKind;
  subjectId: string;
  status: PassStatus;
  createdAt: string;
  revokedAt: string | null;
}

export interface IssuedPassWire {
  pass: WalletPassWire;
  /** The QR payload. Returned once; only its hash is kept. */
  token: string;
  /** The signed .pkpass (base64), or null when Apple Wallet is not configured here. */
  applePkpassBase64: string | null;
  /** "Add to Google Wallet" link, or null when Google Wallet is not configured here. */
  googleSaveUrl: string | null;
}

export interface RevokeRequest {
  id: string;
  idempotencyKey: Header<"Idempotency-Key">;
}

export interface ResolvedPassWire {
  passId: string;
  kind: PassKind;
  subjectId: string;
  holderUserId: string;
}
