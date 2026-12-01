import { limitNetworkOf } from "../../../../../../platform/service-kit/ip-network";
import { assertFakesAllowed } from "../../../../../../platform/service-kit/provider-mode";
import { rateLimitKey } from "../../../../../../platform/service-kit/rate-limit";
import { recorderLimits } from "./recorder-limit";
import { PAIR_PER_NETWORK } from "./recorder-rules";

/*
 * Test helpers for the facilities camera files (the venue recorder, cameras that stream themselves, the coach live
 * view). Tests only; never imported by a handler.
 */

/**
 * The network every `encore test` call pairs from. Test calls carry no client address, so `clientIp()` answers
 * "unknown" for each of them (lib/rate-limit.ts `skipIp`), and `pairRecorder` / `pairPhone` count every pairing of
 * the run under this one network in `PAIR_PER_NETWORK`.
 */
const TEST_NETWORK = limitNetworkOf("unknown");

/**
 * Start this file's pairing allowance from zero, so a camera file pairs on its own budget.
 *
 * `PAIR_PER_NETWORK` admits 10 pairings (recorder or phone, right or wrong code) per sliding 10 minutes, and test
 * files share one cache: the files that ran before may have spent the "unknown" network's allowance (ACA-2830: the
 * coach live view's setup was refused "too many attempts" after the recorder and camera files had paired 14 times
 * within the window). This deletes that one counter, in the window now and the one before it (the sliding rule reads
 * both). The rule, its limit and the platform-wide `PAIR_GLOBAL` stay exactly as they ship, and every pairing is
 * still counted; refused outside tests and previews.
 *
 * @param now - the time the windows are taken at (the real clock by default, as the pairing endpoints count).
 */
export async function freshPairingAllowance(now = Date.now()): Promise<void> {
  assertFakesAllowed("freshPairingAllowance");
  await recorderLimits.delete(
    rateLimitKey(PAIR_PER_NETWORK, TEST_NETWORK, now),
    rateLimitKey(PAIR_PER_NETWORK, TEST_NETWORK, now - PAIR_PER_NETWORK.windowMs),
  );
}
