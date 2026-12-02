/**
 * Purpose: `ConnectionTokenRequest`, the event the `DeskCardTerminal` module sends when the Stripe SDK asks for a
 *          connection token; the answer goes back under the same `requestId`.
 * Boundary: a type only; carries no secret.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 wave h5; ADR 0052 (copied from Stackra native-card-terminal
 *                     `src/contracts/types/connection-token-request.type.ts`, see NOTICE).
 */

/** One token request from the SDK. */
export interface ConnectionTokenRequest {
  /** The module's id for this request. */
  readonly requestId: string;
}
