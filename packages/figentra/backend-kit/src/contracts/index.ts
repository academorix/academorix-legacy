/** Types, interfaces and constants of @academorix/backend-kit: no runtime behaviour beyond constants. */

// --- event versioning (ADR 0026) ---------------------------------------------------------------

/** What every published event message carries (see the event versioning policy). */
export interface VersionedMessage {
  /** The schema version of this message; equals the version of the topic it is published on. */
  version: number;
  /** Stable per fact: the same value on every version of one fact, so redelivery is safe. */
  dedupeKey: string;
}

/** The part of an Encore `Topic` the publishing helpers need (no Encore import in this package). */
export interface Publishable<T> {
  publish(message: T): Promise<string>;
}

/** One topic + message pair of a dual publish; build it with `versioned()`. */
export interface PublishLeg {
  /** Topic label for error messages. */
  label: string;
  version: number;
  dedupeKey: string;
  publish: () => Promise<string>;
}

/** A source file handed to the event-version validator. */
export interface EventSourceFile {
  path: string;
  text: string;
}

/** One `new Topic<…>("name", …)` found in the source, with the facts the policy checks. */
export interface EventDeclaration {
  /** Source file of the declaration. */
  file: string;
  /** The exported constant, e.g. `athleteRegistered`. */
  exportName: string;
  /** The topic name, e.g. `athlete-registered` or `athlete-registered-v2`. */
  topic: string;
  /** The topic name without a `-vN` suffix. */
  base: string;
  /** Version implied by the name: no suffix = 1, `-v2` = 2. */
  topicVersion: number;
  /** The message type name given to `Topic<…>`. */
  messageType: string;
  /** The declaration of the message type was found in the source. */
  messageTypeFound: boolean;
  /** The `version: N` literal of the message type, or null when the type has none. */
  messageVersion: number | null;
  /** The type is a private single-service queue and carries no `version`. */
  internalQueue: boolean;
  /** `@supersedes <topic>`: the previous version of this event. */
  supersedes: string | null;
  deprecated: boolean;
  /** `@successor <topic>` on a deprecated topic. */
  successor: string | null;
  /** `@sunset YYYY-MM-DD` on a deprecated topic: the last day the old topic may be published. */
  sunset: string | null;
}

export type EventProblemCode =
  | "duplicate-topic"
  | "bad-topic-name"
  | "message-type-not-found"
  | "missing-version"
  | "version-mismatch"
  | "missing-supersedes"
  | "wrong-predecessor"
  | "predecessor-not-deprecated"
  | "missing-successor"
  | "wrong-successor"
  | "successor-not-found"
  | "missing-sunset"
  | "bad-sunset"
  | "past-sunset";

export interface EventProblem {
  code: EventProblemCode;
  topic: string;
  file: string;
  message: string;
}

/** A deprecated topic that still has a subscriber: that consumer has not cut over yet. */
export interface EventWarning {
  topic: string;
  file: string;
  message: string;
}

export interface EventReport {
  topics: EventDeclaration[];
  problems: EventProblem[];
  warnings: EventWarning[];
}
