/**
 * Purpose: `terminalPairingSchema`, what a screen hands the card terminal to pair one: the terminal id (1 to 64 id
 *          characters), the provider key and an optional LAN address (`host` or `host:port`).
 * Boundary: a zod schema; strict, so no card number, PIN, key or token can be sent along a pairing.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 threat model (card data only inside Stripe Terminal).
 */
import { z } from "zod";

import { INPUT_LIMITS } from "../constants/input-limits.constant";

/** A LAN address: a host name, IPv4 or bracketed IPv6, with an optional port. */
const LAN_ADDRESS =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

/** A terminal to pair. */
export const terminalPairingSchema = z.strictObject({
  terminalId: z
    .string()
    .min(1)
    .max(INPUT_LIMITS.terminalId)
    .regex(/^[A-Za-z0-9_-]+$/),
  provider: z.string().regex(/^[a-z][a-z0-9_]{0,31}$/),
  address: z.string().max(INPUT_LIMITS.address).regex(LAN_ADDRESS).nullable(),
});
