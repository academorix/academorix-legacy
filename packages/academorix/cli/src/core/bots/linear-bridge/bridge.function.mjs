// linear-bridge bridge: poll each bot's delegated issues and hand every NEW one to a lane of its role.
// The dispatcher is injected (dispatcher.mjs wraps `lane list` / `lane nudge`; tests pass a fake).
// State: seen.json holds issue ids, identifiers and timestamps only: no token, no issue text.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { BOTS, lanesFor } from "./roles.function.mjs";
import { refusal } from "./safety.function.mjs";

export const DEFAULT_STATE_DIR = "/work/state/linear-bridge";
const KEEP_MS = 120 * 24 * 3600 * 1000; // forget an issue 120 days after it was handed over
const IDENTIFIER = /^[A-Z]{2,6}-\d{1,6}$/;
const USAGE_LIMIT = 90; // rule 6: at 90% of its window a lane checkpoints, so it gets no new row

/** seen.json: { version: 1, bots: { <bot>: { <issueId>: { identifier, at } } } }. */
export function createSeenStore(dir = DEFAULT_STATE_DIR, now = Date.now) {
  const file = join(dir, "seen.json");
  let data = { version: 1, bots: {} };
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    if (raw?.version === 1 && raw.bots) data = raw;
  } catch {
    /* first run, or unreadable: start empty */
  }
  return {
    file,
    has: (bot, id) => Boolean(data.bots[bot]?.[id]),
    add(bot, issue) {
      (data.bots[bot] ??= {})[issue.id] = {
        identifier: issue.identifier,
        at: new Date(now()).toISOString(),
      };
    },
    save() {
      for (const rows of Object.values(data.bots))
        for (const [id, r] of Object.entries(rows))
          if (now() - Date.parse(r.at) > KEEP_MS) delete rows[id];
      mkdirSync(dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
      renameSync(tmp, file);
    },
  };
}

/** Parse `lane list` text into { name: { state, used } } (header and blank lines skipped). */
export function parseLaneList(text) {
  const out = {};
  for (const line of String(text ?? "").split("\n")) {
    const [name, state, , used] = line.trim().split(/\s+/);
    if (!name || name === "LANE" || !state) continue;
    out[name] = { state, used: Number.isFinite(Number(used)) ? Number(used) : null };
  }
  return out;
}

/**
 * The lead's rule: the first idle lane of the role per `lane list`, else the first lane of the role.
 * "Idle" is read as: state `idle`, or `running` with under 90% of its 5-hour window used (the list has no
 * busy flag). Lanes already given `perLane` rows in this poll are skipped. Returns { lane, why } or
 * { lane: null, why } when every lane of the role already has its row for this poll.
 */
export function pickLane(candidates, listText, taken = new Map(), perLane = 1) {
  const free = candidates.filter((l) => (taken.get(l) ?? 0) < perLane);
  if (!free.length)
    return { lane: null, why: "every lane of the role already has a row this poll" };
  const list = parseLaneList(listText);
  if (!Object.keys(list).length)
    return { lane: free[0], why: "lane list unreadable: first lane of the role" };
  const qualifies = (l) => {
    const s = list[l];
    return (
      Boolean(s) && (s.state === "idle" || (s.state === "running" && (s.used ?? 0) < USAGE_LIMIT))
    );
  };
  if (candidates.some(qualifies)) {
    const idle = free.find(qualifies);
    return idle
      ? { lane: idle, why: "first idle lane of the role" }
      : { lane: null, why: "every idle lane of the role already has a row this poll" };
  }
  return { lane: free[0], why: "no lane of the role is idle: first lane of the role" };
}

/** `<ACA-id>: <title> <url>`, the title as one short line of data (control characters out, PII refused). */
export function nudgeText(issue) {
  let title = String(issue.title ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140);
  if (!title || refusal(title)) title = "(title withheld)";
  return `${issue.identifier}: ${title} ${issue.url}`;
}

const priorityRank = (p) => (p >= 1 && p <= 4 ? p : 5); // Linear: 1 urgent .. 4 low, 0 none
const idNumber = (i) => Number(String(i.identifier).split("-")[1]) || 0;

/**
 * poll({ bots, linearFor, dispatcher, store, dry, log, perLane })
 *   linearFor(bot) -> { delegatedIssues() }; dispatcher -> { list(): string|null, nudge(lane, text) }.
 * `dry` calls nothing (no token, no API, no dispatch, no state written). Returns one row per decision.
 */
export async function poll({ bots, linearFor, dispatcher, store, dry = false, log, perLane = 1 }) {
  const rows = [];
  const taken = new Map();
  for (const bot of bots) {
    const info = BOTS[bot];
    if (!info) throw new Error(`unknown bot '${bot}'`);
    if (!info.lanes.length) {
      log.info(`${bot}: no box lane takes the ${info.role} role; nothing to poll`);
      continue;
    }
    if (dry) {
      log.info(
        `dry: ${bot} (${info.role}): would list its delegated issues and nudge: ${info.lanes.join(", ")}`,
      );
      rows.push({ bot, dry: true });
      continue;
    }
    let issues;
    try {
      issues = await linearFor(bot).delegatedIssues();
    } catch (e) {
      log.error(`${bot}: ${e.message}`);
      rows.push({ bot, error: e.message });
      continue;
    }
    const fresh = issues
      .filter((i) => !store.has(bot, i.id))
      .sort(
        (a, b) => priorityRank(a.priority) - priorityRank(b.priority) || idNumber(a) - idNumber(b),
      );
    log.info(`${bot}: ${issues.length} delegated, ${fresh.length} new`);
    const listText = fresh.length
      ? await Promise.resolve(dispatcher.list()).catch(() => null)
      : null;
    for (const issue of fresh) {
      if (!IDENTIFIER.test(issue.identifier)) {
        log.error(`${bot}: skipped an issue with an unexpected identifier`);
        continue;
      }
      const { lane, why } = pickLane(lanesFor(bot, issue), listText, taken, perLane);
      if (!lane) {
        log.info(`${bot}: ${issue.identifier} waits for the next poll (${why})`);
        rows.push({ bot, identifier: issue.identifier, held: true });
        continue;
      }
      try {
        await dispatcher.nudge(lane, nudgeText(issue));
      } catch (e) {
        log.error(`${bot}: ${issue.identifier} not handed to ${lane}: ${e.message}`);
        rows.push({ bot, identifier: issue.identifier, lane, error: e.message });
        continue;
      }
      taken.set(lane, (taken.get(lane) ?? 0) + 1);
      store.add(bot, issue);
      store.save(); // after each hand-over: a crash never repeats one
      log.info(`${bot}: ${issue.identifier} -> ${lane} (${why})`);
      rows.push({ bot, identifier: issue.identifier, lane, why });
    }
  }
  return rows;
}
