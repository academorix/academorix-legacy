/**
 * Purpose: `ELECTION_PREFIX`, put in front of an election's name to make its Web Lock name and its BroadcastChannel
 *          name, so a console election never collides with a lock or channel the console opens for something else.
 * Boundary: a constant only.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3; ADR 0052 (copied from Stackra `@stackra/coordinator`
 *                     `core/constants/election-prefix.constant.ts`, the prefix renamed, see NOTICE).
 */

/** The prefix of every lock and channel name the coordinator opens. */
export const ELECTION_PREFIX = "academorix.coordinator:";
