/**
 * Purpose: `electByBroadcastChannel(name, isLeader, heartbeatMs, openChannel)`, the fallback where Web Locks are
 *          missing: the leader posts a heartbeat on the election's BroadcastChannel every `heartbeatMs`; a participant
 *          that hears none for three beats takes over, and one that hears its leader resign takes over at once. When
 *          two lead at once (both took over in the same beat), the one with the higher random id steps down on hearing
 *          the other.
 * Boundary: best effort: two tabs can both lead for up to one beat, so the scanner delivers a scan only from the tab
 *           that leads when the scan ends. A newcomer waits three beats before it may lead. A message that is not a
 *           heartbeat or a resignation with a short string id is ignored (any same-origin page can post on the
 *           channel). Sets `isLeader` to `true` on taking over and to `false` on stepping down; the caller sets it to
 *           `false` after calling the returned leave function, which announces the resignation and closes the channel.
 * Runtime: browser and node (tests)
 * Governing contract: ACA-2792 wave h3 (Web Locks with a BroadcastChannel fallback); ADR 0052 (copied from Stackra
 *                     `@stackra/coordinator` `core/functions/elect-by-broadcast-channel.function.ts`; messages are
 *                     checked instead of trusted, the channel is a parameter, see NOTICE).
 */
import type { ElectionChannel, ElectionMessage, LeaderFlag } from "./coordinator.types";
import { ELECTION_PREFIX } from "./election-prefix.constant";

/** The longest participant id accepted from the channel. */
const MAX_ID_LENGTH = 64;

/** Whether `data`, posted by any same-origin page, is an election message. */
function isElectionMessage(data: unknown): data is ElectionMessage {
  if (typeof data !== "object" || data === null || !("type" in data) || !("id" in data))
    return false;
  return (
    (data.type === "heartbeat" || data.type === "resign") &&
    typeof data.id === "string" &&
    data.id.length > 0 &&
    data.id.length <= MAX_ID_LENGTH
  );
}

/**
 * Joins the election through a BroadcastChannel heartbeat; returns the function that leaves it.
 *
 * @example
 * const leave = electByBroadcastChannel("peripherals.devices", flag, 1000, (n) => new BroadcastChannel(n));
 */
export function electByBroadcastChannel(
  name: string,
  isLeader: LeaderFlag,
  heartbeatMs: number,
  openChannel: (name: string) => ElectionChannel,
): () => void {
  // Not crypto.randomUUID: it is missing outside a secure context, which is where this fallback mostly runs.
  const id = `${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const channel = openChannel(`${ELECTION_PREFIX}${name}`);
  let leaderId: string | undefined;
  let lastHeard = Date.now();

  const post = (type: ElectionMessage["type"]): void => {
    channel.postMessage({ type, id });
  };

  const tick = (): void => {
    if (isLeader.get()) return post("heartbeat");
    if (Date.now() - lastHeard < heartbeatMs * 3) return; // three missed beats
    leaderId = id;
    isLeader.set(true);
    post("heartbeat");
  };

  channel.addEventListener("message", (event) => {
    const message: unknown = event.data;
    if (!isElectionMessage(message)) return;
    if (message.type === "resign") {
      if (message.id !== leaderId) return;
      leaderId = undefined;
      lastHeard = Number.NEGATIVE_INFINITY;
      return tick();
    }
    if (isLeader.get()) {
      if (message.id > id) return; // the other leader steps down when it hears this one
      isLeader.set(false);
    }
    leaderId = message.id;
    lastHeard = Date.now();
  });

  const timer = setInterval(tick, heartbeatMs);
  return () => {
    clearInterval(timer);
    if (isLeader.get()) post("resign");
    channel.close();
  };
}
