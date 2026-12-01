/**
 * Purpose: the `./testing` entry of @academorix/peripherals: the shared port test (`portContractCases`) and its harness
 *          type, for the package's own test and for the desktop and native drivers' tests (waves h2 and h4).
 * Boundary: names each re-export and declares nothing. Test files only (the import check refuses it elsewhere).
 * Runtime: isomorphic
 * Governing contract: ACA-2792 (one shared test runs every port).
 */
export { portContractCases } from "./port-contract-cases.function";
export type { PortContractCase } from "./port-contract-case.type";
export type { PortContractHarness } from "./port-contract-harness.type";
