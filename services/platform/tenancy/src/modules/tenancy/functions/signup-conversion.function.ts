import { createHash } from "node:crypto";

import type { AcademySignedUpV1 } from "../../../infra/topics";

/*
 * The server-side ad conversion for a self-serve academy sign-up (row 20.16). The sign-up form
 * forwards the visitor's own Advertising answer and the ad click cookies; without an explicit
 * yes nothing is built, hashed or published. The founder's email leaves tenancy only as a
 * SHA-256 of the normalised address (what Meta CAPI / GA4 / Google Ads user data expect) — the
 * plain address never reaches the topic. Malformed cookies are dropped, never echoed.
 */

/** What the sign-up client may send. Every field is untrusted input. */
export interface SignupAttribution {
  /** The visitor's Advertising consent answer on the sign-up page. Only `true` counts. */
  advertising?: boolean;
  /** Meta browser id cookie `_fbp` (`fb.1.<ms>.<random>`). */
  fbp?: string;
  /** Meta click id cookie `_fbc` (`fb.1.<ms>.<fbclid>`). */
  fbc?: string;
  /** GA4 client id from the `_ga` cookie (`<random>.<seconds>`). */
  gaClientId?: string;
  /** Google Ads click id (`gclid`), kept by the landing after the Advertising yes. */
  gclid?: string;
}

const FBP = /^fb\.\d\.\d{10,13}\.\d{1,20}$/;
const FBC = /^fb\.\d\.\d{10,13}\.[A-Za-z0-9_-]{1,500}$/;
const GA_CLIENT_ID = /^\d{1,20}\.\d{1,20}$/;
const GCLID = /^[A-Za-z0-9_-]{10,200}$/;
const MAX_USER_AGENT = 512;

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
const valid = (re: RegExp, v: unknown) => (typeof v === "string" && re.test(v) ? v : null);

/**
 * The dedupe id shared by every provider and the client pixel for one academy's sign-up: a hash
 * of the tenant id, so the ad platforms never receive our own id.
 */
export function signupConversionEventId(tenantId: string): string {
  return sha256Hex(`academy_signup:${tenantId}`).slice(0, 32);
}

/** The event to publish, or null when the visitor did not say yes to advertising. */
export function signupConversion(p: {
  tenantId: string;
  email: string;
  occurredAt: string;
  attribution?: SignupAttribution | null;
  userAgent?: string | null;
}): AcademySignedUpV1 | null {
  const a = p.attribution;
  if (a?.advertising !== true) return null;
  const email = p.email.trim().toLowerCase();
  return {
    version: 1,
    eventId: signupConversionEventId(p.tenantId),
    occurredAt: p.occurredAt,
    advertising: true,
    emailSha256: email.includes("@") ? sha256Hex(email) : null,
    fbp: valid(FBP, a.fbp),
    fbc: valid(FBC, a.fbc),
    gaClientId: valid(GA_CLIENT_ID, a.gaClientId),
    gclid: valid(GCLID, a.gclid),
    userAgent: p.userAgent ? p.userAgent.slice(0, MAX_USER_AGENT) : null,
  };
}
