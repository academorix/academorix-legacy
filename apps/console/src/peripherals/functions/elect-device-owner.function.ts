/**
 * Purpose: `electDeviceOwner(target, options)`, this tab's place in the election for the desk devices: the one tab
 *          that leads owns them (only it acts on a scan). It resigns when the page is closed or navigated away
 *          (`pagehide`), so the next tab takes over at once even on the BroadcastChannel fallback.
 * Boundary: a page put in the back-forward cache (`persisted`) keeps its place. `resign` also stops listening for
 *           `pagehide`. Web Locks are freed by the browser anyway when a tab closes or crashes.
 * Runtime: browser (node in tests, over an `EventTarget`)
 * Governing contract: ACA-2792 wave h3 (tab leader election; the lock passes on when the leader closes).
 */
import { DEVICE_OWNER_ELECTION } from "../constants/peripherals.constant";
import { electLeader, type ElectLeaderOptions, type LeaderElection } from "../coordinator";

/**
 * Joins the device owner election for the page behind `target`.
 *
 * @example
 * const election = electDeviceOwner(window);
 * election.isLeader.get(); // true in the tab that owns the desk devices
 */
export function electDeviceOwner(
  target: EventTarget,
  options?: ElectLeaderOptions,
): LeaderElection {
  const election = electLeader(DEVICE_OWNER_ELECTION, options);
  const onPageHide = (event: Event): void => {
    if ("persisted" in event && event.persisted === true) return;
    resign();
  };
  const resign = (): void => {
    target.removeEventListener("pagehide", onPageHide);
    election.resign();
  };
  target.addEventListener("pagehide", onPageHide);
  return Object.freeze({
    name: election.name,
    method: election.method,
    isLeader: election.isLeader,
    whenLeader: election.whenLeader,
    resign,
  });
}
