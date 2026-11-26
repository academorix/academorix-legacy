/*
 * Interface timing and list lengths of the phone, in ONE place (backlog MB-13, the lead's ruling:
 * these are constants, not settings). None is a policy an academy could tune: they are how long the
 * screen keeps asking, and how many rows a card shows. A policy choice is a setting with a default
 * (AGENTS.md); these are not, so a new one is added here, with its reason, and nowhere else.
 */

/** How often the pay receipt re-reads the invoice while the payment confirms (milliseconds). */
export const CONFIRM_POLL_MS = 5_000;

/** How many times it asks: 24 times 5 s is two minutes, then the receipt says it is not confirmed. */
export const CONFIRM_POLL_MAX = 24;

/** How many expense-claim rows the staff Me card shows; the rest wait in the console. */
export const ME_CLAIMS_SHOWN = 3;

/**
 * The most claims the server returns in one read (newest first): at this many, older ones may be
 * missing from the counts, so the card says so.
 */
export const CLAIMS_READ_CAP = 500;
