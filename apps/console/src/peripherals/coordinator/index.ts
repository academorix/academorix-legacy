/**
 * Purpose: the coordinator copy's barrel inside the console's desk hardware home: `electLeader`, `withTabLock`,
 *          `ElectionMethod` and their types.
 * Boundary: names each re-export and declares nothing. The three methods, their detection and the memory queues stay
 *           internal: callers reach them through `electLeader` and `LeaderElection.method`. Only this home imports it.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (a copy of Stackra `@stackra/coordinator` core at a652bc60, see
 *                     NOTICE).
 */
export type {
  ElectionChannel,
  ElectLeaderOptions,
  LeaderElection,
  TabLocks,
} from "./coordinator.types";
export { electLeader } from "./elect-leader.function";
export { ElectionMethod } from "./election-method.constant";
export { withTabLock } from "./with-tab-lock.function";
