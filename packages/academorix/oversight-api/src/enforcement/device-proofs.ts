import type {
  AssuranceLevel,
  BoundDevice,
  DeviceKind,
  StampFlag,
  StampSignals,
} from "../contracts/presence";

/*
 * Self-reported device proofs (IN-8): what a phone says about itself in `StampSignals` is its own word. Anyone who
 * controls the phone can write it, so the server reads it one way only: a signal may ADD a flag for review, it never
 * takes one away and never raises the assurance. The one signal a phone may not give at all is the attestation: the
 * server replaces it with the verdict it verified when the device was bound (`storedAttestationOf`), so a phone that
 * says "ok" about itself is worth nothing more than one that says nothing.
 */

/** The signals the server takes from the phone as they are (each can only add a flag). */
export const SELF_REPORTED_SIGNALS = [
  "mockLocation",
  "passcodeFallback",
  "fromGallery",
  "offline",
  "clockOffsetSeconds",
  "biometricsChanged",
] as const satisfies readonly (keyof StampSignals)[];

/**
 * The signals a stamp is judged with: the phone's own, kept only where they can make the stamp weaker, and the
 * attestation from the bound device record. A boolean that is not `true` is dropped (it proves nothing); a clock
 * offset that is not a finite number is dropped (the server's own clock comparison still runs). `offline` is kept
 * as said: it flags the stamp `offline` itself, which is the review the skipped clock check would have asked for.
 */
export function serverSignalsOf(
  phone: StampSignals | undefined | null,
  device: { kind: DeviceKind; attestation: BoundDevice["attestation"] },
): StampSignals {
  const p = phone && typeof phone === "object" ? phone : {};
  const out: StampSignals = {};
  if (p.mockLocation === true) out.mockLocation = true;
  if (p.passcodeFallback === true) out.passcodeFallback = true;
  if (p.fromGallery === true) out.fromGallery = true;
  if (p.offline === true) out.offline = true;
  if (p.biometricsChanged === true) out.biometricsChanged = true;
  if (typeof p.clockOffsetSeconds === "number" && Number.isFinite(p.clockOffsetSeconds))
    out.clockOffsetSeconds = p.clockOffsetSeconds;
  if (device.kind === "native")
    out.attestation = device.attestation === "not_applicable" ? "unavailable" : device.attestation;
  return out;
}

/**
 * The assurance a stamp may claim, capped by what the server verified. A phone is `native_attested` only when its
 * bound attestation was verified `ok` and Face ID was not replaced by the passcode; any other phone is `passcode`,
 * the weakest level a phone's own key gives. A browser is `web_passkey`. Never higher than `judged`.
 */
export function cappedAssuranceOf(
  judged: AssuranceLevel,
  device: { kind: DeviceKind; attestation: BoundDevice["attestation"] },
): AssuranceLevel {
  const ORDER: readonly AssuranceLevel[] = [
    "native_attested",
    "web_passkey",
    "passcode",
    "hand_phone",
  ];
  const cap: AssuranceLevel =
    device.kind === "web"
      ? "web_passkey"
      : device.attestation === "ok"
        ? "native_attested"
        : "passcode";
  return ORDER.indexOf(judged) >= ORDER.indexOf(cap) ? judged : cap;
}

/**
 * The flags a server-judged stamp carries beyond `judgeStamp`'s: a phone whose attestation could not be had at
 * binding is flagged as one whose attestation failed would be (the reviewer sees an unverified phone), so a missing
 * attestation is never quieter than a failed one.
 */
export function deviceProofFlagsOf(device: {
  kind: DeviceKind;
  attestation: BoundDevice["attestation"];
}): readonly StampFlag[] {
  return device.kind === "native" && device.attestation !== "ok" ? ["attestation_failed"] : [];
}
