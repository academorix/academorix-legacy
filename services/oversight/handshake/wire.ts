/*
 * The handshake's wire types (Encore needs them as plain interfaces). They follow the Oversight
 * contract's handshake (`@academorix/oversight-api` contracts/handshake.ts) to the CTO ruling of 26 Nov:
 * the phone gets the server's codes per five-minute window instead of a seed it derives codes from.
 */

export type WirePhase = "start" | "close" | "reveal";
export type WireRepresentativeRole =
  | "owner"
  | "manager"
  | "coach"
  | "reception"
  | "security"
  | "other";
export type WireLanguage = "en" | "ar" | "ru";

export interface WireRepresentative {
  role: WireRepresentativeRole;
  displayName: string;
}

/** `device`: the confirming person's bound phone signed a challenge after its own Face ID or fingerprint check.
 * `manual`: a manager recorded the person's presence for the visit (never a yes). */
export type WirePresenceMethod = "device" | "manual";

/**
 * The confirming person's presence proof (ACA-1975): a yes / no and the server's time. Nothing biometric, no
 * signature and no device id crosses to the inspector.
 */
export interface WirePresence {
  method: WirePresenceMethod;
  /** True only for a bound phone's signature that verified. */
  verified: boolean;
  /** When the workforce service recorded the proof (ISO). */
  at: string;
}

export interface BeginHandshakeRequest {
  inspectionId: string;
  phase: WirePhase;
  /** The academy as the authority's licence register names it. */
  academyRef: string;
  /** The academy's Academorix id (`ten_…`) when it is on Academorix; omitted for an academy off it. */
  academyId?: string;
}

export interface WireHandshakeCode {
  code: string;
  validFrom: string;
  validUntil: string;
}

/** A secret answer: shown on the inspector's phone, never cached or logged. */
export interface BeginHandshakeResponse {
  handshakeId: string;
  phase: WirePhase;
  codes: WireHandshakeCode[];
  rotateSeconds: number;
  expiresAt: string;
  publicToken: string;
}

export interface HandshakeStatusResponse {
  handshakeId: string;
  inspectionId: string;
  phase: WirePhase;
  state: "open" | "confirmed" | "locked" | "cancelled" | "expired";
  expiresAt: string;
  attemptsLeft: number;
  confirmedAt?: string;
  confirmedVia?: "academy_app" | "licence_contact";
  representative?: WireRepresentative;
  /** The confirming person's presence proof, when the confirmation carried one. */
  presence?: WirePresence;
}

export interface ConfirmHandshakeRequest {
  code: string;
  representative: WireRepresentative;
  /**
   * The presence proof (`wpp_…`) the person's bound phone just made for this visit (purpose `inspection_visit`,
   * no subject; ACA-1975), or a manager's manual entry for them. Spent once by this confirmation; omitted, the
   * visit is confirmed without one and the inspector sees none.
   */
  presenceProofId?: string;
}

export interface HandshakeConfirmationResponse {
  handshakeId: string;
  phase: WirePhase;
  confirmedAt: string;
  representative: WireRepresentative;
  presence?: WirePresence;
}

export interface RequestContactCodeRequest {
  token: string;
}

/** The same answer for every token, known or not. */
export interface ContactCodeRequestedResponse {
  sent: true;
  retryAfterSeconds: number;
}

export interface CompletePublicHandshakeRequest {
  token: string;
  code: string;
  representative: WireRepresentative;
}

export interface SaveLicenceContactRequest {
  academyRef: string;
  email: string;
  language: WireLanguage;
}

export interface LicenceContactResponse {
  academyRef: string;
  /** Masked (`a•••@example.org`). */
  email: string;
  language: WireLanguage;
  updatedAt: string;
}
