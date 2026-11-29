/**
 * Purpose: `PortContractCase`, one check of the shared port test: a name and a run that throws when the driver breaks
 *          the port's contract.
 * Boundary: a type only; framework-free, so vitest (this package, the apps) and node:test (the desktop app) run the same
 *           cases with their own `it`.
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one shared test runs every port).
 */

/** One contract check. */
export interface PortContractCase {
  /** `<port>: <what it checks>`. */
  readonly name: string;
  /** Resolves when the driver keeps the contract; rejects with what it broke. */
  readonly run: () => Promise<void>;
}
