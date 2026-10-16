/*
 * The event versioning policy as a check (ADR 0026, REMAINING-TASKS 14.20). Reads the source of
 * every service's Pub/Sub topics — Encore needs literal `new Topic(...)` declarations, so the
 * policy is enforced on the text, not on the runtime objects — and reports what breaks it.
 *
 * What a topic declares:
 *   - its name carries its version: `athlete-registered` is v1, `athlete-registered-v2` is v2;
 *   - its message type carries `version: N` with the same N (a private single-service queue says
 *     `@internal-queue` in the type's doc comment instead);
 *   - a topic from v2 on says `@supersedes <previous topic>` in the message type's doc comment;
 *   - while two versions are both published, the old type says `@deprecated`, `@successor <new
 *     topic>` and `@sunset YYYY-MM-DD`;
 *   - after the sunset the old topic is gone (publisher, type, subscriptions); the new type keeps
 *     its `@supersedes` line as history.
 *
 * Pure: no filesystem, no Encore. `figentra encore compose` runs the same rules (14.22); until it
 * ships, `services/scripts/events-check.ts` feeds this function and runs with `pnpm lint`.
 */
import type {
  EventDeclaration,
  EventProblem,
  EventProblemCode,
  EventReport,
  EventSourceFile,
  EventWarning,
} from "#contracts";

const TOPIC_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const VERSION_SUFFIX = /-v(\d+)$/;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The topic name the policy expects for version `n` of the event whose first topic is `base`. */
export function topicNameForVersion(base: string, n: number): string {
  return n <= 1 ? base : `${base}-v${n}`;
}

/** Split a topic name into its base and the version its suffix implies. */
export function splitTopicName(topic: string): { base: string; version: number } {
  const m = VERSION_SUFFIX.exec(topic);
  if (!m) return { base: topic, version: 1 };
  return { base: topic.slice(0, m.index), version: Number(m[1]) };
}

/** Replace comments with spaces (same length) so brace matching ignores them. */
function blankComments(s: string): string {
  return s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (c) => c.replace(/[^\n]/g, " "));
}

interface TypeInfo {
  doc: string;
  body: string | null;
}

/** Find `interface NAME` / `type NAME =` in the files: its doc comment and its top-level body text. */
function findType(name: string, files: readonly EventSourceFile[]): TypeInfo | null {
  const decl = new RegExp(`(?:export\\s+)?(?:interface|type)\\s+${name}\\b`);
  for (const f of files) {
    const m = decl.exec(f.text);
    if (!m) continue;
    const before = f.text.slice(0, m.index).trimEnd();
    let doc = "";
    if (before.endsWith("*/")) {
      const start = before.lastIndexOf("/*");
      if (start >= 0 && before.startsWith("/**", start)) doc = before.slice(start);
    }
    const open = blankComments(f.text).indexOf("{", m.index + m[0].length);
    if (open < 0) return { doc, body: null };
    // `type X = A | { … }`: only a body that opens right after `=` / the heading counts.
    const heading = f.text.slice(m.index + m[0].length, open);
    if (/[;]|\bfunction\b/.test(heading)) return { doc, body: null };
    const clean = blankComments(f.text);
    let depth = 0;
    let top = "";
    for (let i = open; i < clean.length; i++) {
      const ch = clean[i] as string;
      if (ch === "{") {
        depth++;
        if (depth === 1) continue;
      } else if (ch === "}") {
        depth--;
        if (depth === 0) return { doc, body: top };
      }
      if (depth === 1) top += ch;
    }
    return { doc, body: null };
  }
  return null;
}

function messageVersionOf(body: string | null): number | null {
  if (body === null) return null;
  const m = /(?:^|[\s;,{])(?:readonly\s+)?version\s*:\s*(\d+)\s*(?:[;,\n]|$)/.exec(body);
  return m ? Number(m[1]) : null;
}

function tagOf(doc: string, tag: string): string | null {
  const m = new RegExp(`@${tag}(?:[ \\t]+([^\\s*]+))?`).exec(doc);
  if (!m) return null;
  return m[1] ?? "";
}

/** The `new Topic<Type>("name", …)` declarations of one file. */
function topicsOf(file: EventSourceFile, all: readonly EventSourceFile[]): EventDeclaration[] {
  const out: EventDeclaration[] = [];
  const re = /const\s+(\w+)\s*=\s*new\s+Topic<\s*(\w+)\s*>\(\s*"([^"]+)"/g;
  for (let m = re.exec(file.text); m; m = re.exec(file.text)) {
    const [, exportName, messageType, topic] = m as unknown as [string, string, string, string];
    // The type declared in the same file wins (two services may both have a `RecordChangedV1`).
    const info = findType(messageType, [file, ...all.filter((f) => f !== file)]);
    const split = splitTopicName(topic);
    const doc = info?.doc ?? "";
    out.push({
      file: file.path,
      exportName,
      topic,
      base: split.base,
      topicVersion: split.version,
      messageType,
      messageTypeFound: info !== null,
      messageVersion: messageVersionOf(info?.body ?? null),
      internalQueue: tagOf(doc, "internal-queue") !== null,
      supersedes: tagOf(doc, "supersedes") || null,
      deprecated: tagOf(doc, "deprecated") !== null,
      successor: tagOf(doc, "successor") || null,
      sunset: tagOf(doc, "sunset") || null,
    });
  }
  return out;
}

function parseDay(s: string): Date | null {
  const m = ISO_DAY.exec(s);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toISOString().slice(0, 10) === s ? d : null;
}

export interface ValidateOptions {
  /** "Today" for the sunset rule; defaults to now. Compared as a UTC day. */
  today?: Date;
}

/**
 * Check every topic declared in `files` against the event versioning policy. `files` should hold
 * every non-test service source file: topics are found by their declaration, message types and
 * subscriptions anywhere in the set.
 */
export function validateEventVersions(
  files: readonly EventSourceFile[],
  options: ValidateOptions = {},
): EventReport {
  const today = options.today ?? new Date();
  const todayDay = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const topics = files.flatMap((f) => topicsOf(f, files));
  const byName = new Map<string, EventDeclaration[]>();
  for (const t of topics) byName.set(t.topic, [...(byName.get(t.topic) ?? []), t]);

  const problems: EventProblem[] = [];
  const warnings: EventWarning[] = [];
  const add = (code: EventProblemCode, t: EventDeclaration, message: string) =>
    problems.push({ code, topic: t.topic, file: t.file, message });

  // Subscribers by the topic constant they subscribe to.
  const subscribers = new Map<string, string[]>();
  const sub = /new\s+Subscription\(\s*(\w+)\s*,\s*"([^"]+)"/g;
  for (const f of files) {
    for (let m = sub.exec(f.text); m; m = sub.exec(f.text)) {
      const key = m[1] as string;
      subscribers.set(key, [...(subscribers.get(key) ?? []), `${m[2]} (${f.path})`]);
    }
  }

  for (const t of topics) {
    if ((byName.get(t.topic)?.length ?? 0) > 1) {
      add(
        "duplicate-topic",
        t,
        `topic "${t.topic}" is declared more than once; Encore topic names are unique per app`,
      );
    }
    if (!TOPIC_NAME.test(t.topic) || /-v[01]$/.test(t.topic)) {
      add(
        "bad-topic-name",
        t,
        `"${t.topic}" must be kebab-case; v1 has no suffix and later versions end in -v2, -v3, …`,
      );
      continue;
    }

    // The message type and its `version` literal.
    if (!t.internalQueue) {
      if (t.messageVersion === null) {
        add(
          t.messageTypeFound ? "missing-version" : "message-type-not-found",
          t,
          t.messageTypeFound
            ? `${t.messageType} has no \`version: ${t.topicVersion};\` field. Every event message carries its version (a private single-service queue is marked \`@internal-queue\`).`
            : `cannot find the declaration of ${t.messageType}; declare it as an interface so the policy can read it`,
        );
      } else if (t.messageVersion !== t.topicVersion) {
        add(
          "version-mismatch",
          t,
          `topic "${t.topic}" is v${t.topicVersion} but ${t.messageType} says \`version: ${t.messageVersion}\``,
        );
      }
    }

    // v2 and later name the topic they replace.
    if (t.topicVersion >= 2) {
      const expected = topicNameForVersion(t.base, t.topicVersion - 1);
      if (!t.supersedes) {
        add(
          "missing-supersedes",
          t,
          `v${t.topicVersion} of "${t.base}" must declare its predecessor: add \`@supersedes ${expected}\` to the doc comment of ${t.messageType}`,
        );
      } else if (t.supersedes !== expected) {
        add(
          "wrong-predecessor",
          t,
          `${t.messageType} supersedes "${t.supersedes}" but the predecessor of v${t.topicVersion} is "${expected}"`,
        );
      } else {
        const prev = byName.get(expected)?.[0];
        // The predecessor is still published: it must be on its way out, and point back here.
        if (prev && !prev.deprecated) {
          add(
            "predecessor-not-deprecated",
            prev,
            `"${expected}" is still declared next to "${t.topic}": mark ${prev.messageType} \`@deprecated\` with \`@successor ${t.topic}\` and \`@sunset YYYY-MM-DD\`, or remove it`,
          );
        }
      }
    }

    // A deprecated topic names its successor and the day it stops.
    if (t.deprecated) {
      const next = topicNameForVersion(t.base, t.topicVersion + 1);
      if (!t.successor) {
        add("missing-successor", t, `deprecated "${t.topic}" must say \`@successor ${next}\``);
      } else if (t.successor !== next) {
        add(
          "wrong-successor",
          t,
          `successor of "${t.topic}" must be "${next}" (one version up), not "${t.successor}"`,
        );
      } else {
        if (!byName.has(next)) {
          add(
            "successor-not-found",
            t,
            `"${t.topic}" is deprecated in favour of "${next}", which is not declared; add the new topic before deprecating the old one`,
          );
        }
        // The successor's own `@supersedes` line is checked when its topic is visited.
      }
      const subs = subscribers.get(t.exportName) ?? [];
      if (!t.sunset) {
        add("missing-sunset", t, `deprecated "${t.topic}" must say \`@sunset YYYY-MM-DD\``);
      } else {
        const day = parseDay(t.sunset);
        if (!day) {
          add("bad-sunset", t, `@sunset "${t.sunset}" is not a real YYYY-MM-DD date`);
        } else if (todayDay > day.getTime()) {
          add(
            "past-sunset",
            t,
            subs.length
              ? `"${t.topic}" passed its sunset (${t.sunset}) with consumers still subscribed (${subs.join(", ")}): cut them over to "${t.successor ?? next}", then remove the topic`
              : `"${t.topic}" passed its sunset (${t.sunset}) with no consumer left: remove the topic, its type and the dual publish`,
          );
        }
      }
      for (const s of subs) {
        warnings.push({
          topic: t.topic,
          file: t.file,
          message: `${s} still consumes deprecated "${t.topic}"; cut it over to "${t.successor ?? next}"`,
        });
      }
    }
  }

  return { topics, problems, warnings };
}
