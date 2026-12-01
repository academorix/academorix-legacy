/*
 * Wallet passes (row 2.21, services/academorix/money/wallet): an Apple / Google Wallet membership pass for
 * the caller or one of their children. The QR is an opaque, revocable token returned once, at
 * issue; the server keeps only its hash. Issuing again revokes the previous pass. Not "wallet
 * credit" (commerce): this is the card in the phone's Wallet app.
 */

import type { Idempotent } from "../idempotency";

export type WalletPassKind = "membership";
export type WalletPassStatus = "active" | "revoked";
/** The pass-face language. */
export type WalletPassLocale = "en" | "ar" | "ru";

export interface WalletPass {
  id: string;
  kind: WalletPassKind;
  /** The athlete the pass stands for (ath_…). */
  subjectId: string;
  status: WalletPassStatus;
  createdAt: string;
  revokedAt: string | null;
}

export interface IssuedWalletPass {
  pass: WalletPass;
  /** The QR payload. Shown once; never store or log it. */
  token: string;
  /** The signed .pkpass (base64), or null when Apple Wallet is not set up on this server. */
  applePkpassBase64: string | null;
  /** The "Add to Google Wallet" link, or null when Google Wallet is not set up on this server. */
  googleSaveUrl: string | null;
}

export interface WalletPassesApi {
  /** `GET /wallet/passes` — the caller's passes, newest first (no token). */
  walletPasses(): Promise<{ items: WalletPass[] }>;
  /** `POST /wallet/passes` — a membership pass for me or my child; revokes the previous one. */
  issueWalletPass(
    input: Idempotent & { athleteId: string; locale: WalletPassLocale },
  ): Promise<IssuedWalletPass>;
  /** `PUT /wallet/passes/:id/revoke` — the holder, or owner / admin; a second call is a no-op. */
  revokeWalletPass(input: Idempotent & { id: string }): Promise<WalletPass>;
}
