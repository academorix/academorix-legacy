/*
 * Dual publish for an event whose version is changing (ADR 0026). While `athlete-registered` (v1)
 * and `athlete-registered-v2` are both live, the owner publishes one fact on both topics: the same
 * `dedupeKey`, one message per version, built from the same source data. Consumers move to v2 one
 * by one and never need to know the old topic exists; a consumer that is briefly subscribed to
 * both still processes the fact once, because it dedupes on `dedupeKey`.
 *
 *   await publishVersions([
 *     versioned(athleteRegisteredV2, toV2(fact)),
 *     versioned(athleteRegistered, toV1(fact)),
 *   ]);
 *
 * Delete the v1 leg (and the v1 builder) on the sunset date; the call then becomes a plain
 * `athleteRegisteredV2.publish(...)`.
 */
import type { Publishable, PublishLeg, VersionedMessage } from "#contracts";

/** Thrown when a dual publish is wired wrongly (a programming error, not a runtime fault). */
export class EventVersionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EventVersionError";
  }
}

/** One topic + message of a dual publish. `label` is only for error messages. */
export function versioned<T extends VersionedMessage>(
  topic: Publishable<T>,
  message: T,
  label = `v${message.version}`,
): PublishLeg {
  return {
    label,
    version: message.version,
    dedupeKey: message.dedupeKey,
    publish: () => topic.publish(message),
  };
}

/**
 * Publish every version of one fact. Every leg is attempted even when one fails, so a broken old
 * topic never blocks the new one (or the other way round); if any leg failed this throws, naming
 * the versions, and the caller (the outbox / the workflow step) retries the whole call — safe
 * because every leg carries the same `dedupeKey`. Returns the message ids, newest version first.
 */
export async function publishVersions(legs: readonly PublishLeg[]): Promise<string[]> {
  if (legs.length === 0) throw new EventVersionError("publishVersions needs at least one leg");
  const first = legs[0] as PublishLeg;
  const versions = new Set<number>();
  for (const leg of legs) {
    if (leg.dedupeKey !== first.dedupeKey) {
      throw new EventVersionError(
        `every version of one fact shares its dedupeKey; ${first.label} has "${first.dedupeKey}", ${leg.label} has "${leg.dedupeKey}"`,
      );
    }
    if (versions.has(leg.version)) {
      throw new EventVersionError(`version ${leg.version} is published twice (${leg.label})`);
    }
    versions.add(leg.version);
  }

  const ordered = [...legs].sort((a, b) => b.version - a.version);
  const settled = await Promise.allSettled(ordered.map((leg) => leg.publish()));
  const failed = settled.flatMap((r, i) =>
    r.status === "rejected" ? [{ leg: ordered[i] as PublishLeg, reason: r.reason as unknown }] : [],
  );
  if (failed.length > 0) {
    throw new AggregateError(
      failed.map((f) => f.reason),
      `publishing failed for ${failed.map((f) => f.leg.label).join(", ")} of ${ordered
        .map((l) => l.label)
        .join(", ")}`,
    );
  }
  return settled.map((r) => (r as PromiseFulfilledResult<string>).value);
}
