#!/usr/bin/env node
// linear-bridge cli: the Linear bot bridge (apps/academorix/docs/src/internal/runbooks/bots.md "Linear bridge").
//
//   cli.mjs poll [--bot <name>] [--dry] [--per-lane <n>]   hand new delegated issues to lanes of the role
//   cli.mjs progress [--dry] <bot> <ACA-id> <text>          post progress as the bot
//   cli.mjs state [--dry] <bot> <ACA-id> <state>            move status (Done, Completed, Canceled refused)
//   cli.mjs link [--dry] <bot> <ACA-id> <url> [title]       attach the PR to the issue
//
// Run under the run-injection wrapper (box-secrets -- <cmd>): LINEAR_BOT_<NAME>_CLIENT_ID and _SECRET come
// from process.env only. DRY (calls nothing) when --dry is given or a targeted bot's pair is missing.
// Exit: 0 ok, 1 error, 2 usage, 3 refused. Tokens live in memory and never reach a log line.
import { pathToFileURL } from "node:url";
import { BOTS } from "../../../bots/linear-bridge/functions/roles.function.mjs";
import {
  createLinear,
  isClosingName,
} from "../../../bots/linear-bridge/functions/linear.function.mjs";
import {
  hasCredentials,
  knownSecrets,
  envNames,
  MissingCredentialsError,
} from "../../../bots/linear-bridge/functions/token.function.mjs";
import {
  poll,
  createSeenStore,
  DEFAULT_STATE_DIR,
} from "../../../bots/linear-bridge/functions/bridge.function.mjs";
import { createLaneDispatcher } from "../../../bots/linear-bridge/functions/dispatcher.function.mjs";
import {
  RefusedError,
  createLogger,
  assertSendable,
  assertSendableUrl,
} from "../../../bots/linear-bridge/functions/safety.function.mjs";

const USAGE = `usage:
  poll [--bot <name>] [--dry] [--per-lane <n>]
  progress [--dry] <bot> <ACA-id> <text>
  state [--dry] <bot> <ACA-id> <state>
  link [--dry] <bot> <ACA-id> <url> [title]
bots: ${Object.keys(BOTS).join(", ")}`;
const ISSUE_REF = /^[A-Z]{2,6}-\d{1,6}$/;

class UsageError extends Error {}

/** Every credential-like value this process knows (env pairs, cached tokens), for the redacting logger. */
function allSecrets(env) {
  const out = new Set();
  for (const bot of Object.keys(BOTS)) for (const v of knownSecrets(bot, env)) out.add(v);
  for (const [k, v] of Object.entries(env)) if (k.startsWith("LINEAR_BOT_") && v) out.add(v);
  return [...out];
}

/** Run one command. All I/O is injectable: { env, fetch, dispatcher, stateDir, out, err, now }. */
export async function run(argv, io = {}) {
  const env = io.env ?? process.env;
  const log = createLogger({
    out: io.out ?? ((s) => process.stdout.write(s)),
    err: io.err ?? ((s) => process.stderr.write(s)),
    secrets: () => allSecrets(env),
  });
  try {
    await dispatch(argv, { ...io, env, log });
    return 0;
  } catch (e) {
    if (e instanceof UsageError) {
      log.error(`${e.message}\n${USAGE}`);
      return 2;
    }
    if (e instanceof RefusedError) {
      log.error(`refused: ${e.message}`);
      return 3;
    }
    log.error(
      `error: ${e instanceof MissingCredentialsError ? e.message : (e?.message ?? "failed")}`,
    );
    return 1;
  }
}

async function dispatch(argv, { env, fetch, dispatcher, stateDir, now, log }) {
  const [cmd, ...rest] = argv;
  if (!["poll", "progress", "state", "link"].includes(cmd))
    throw new UsageError("unknown or missing command");
  const linearFor = (bot) => createLinear({ bot, env, fetch, now });

  if (cmd === "poll") {
    let bot = null;
    let dry = false;
    let perLane = 1;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === "--dry") dry = true;
      else if (rest[i] === "--bot") bot = rest[++i];
      else if (rest[i] === "--per-lane") perLane = Number(rest[++i]);
      else throw new UsageError(`unknown argument '${rest[i]}'`);
    }
    if (bot && !BOTS[bot]) throw new UsageError(`unknown bot '${bot}'`);
    if (!Number.isInteger(perLane) || perLane < 1)
      throw new UsageError("--per-lane needs a whole number >= 1");
    // targeted bots: the one named, else every bot a box lane works (lead and designer have no lane)
    const bots = bot ? [bot] : Object.keys(BOTS).filter((b) => BOTS[b].lanes.length);
    const missing = bots.filter((b) => BOTS[b].lanes.length && !hasCredentials(b, env));
    if (missing.length && !dry) {
      log.info(
        `no credentials in the environment for: ${missing.join(", ")} (${envNames(missing[0]).id} ...): DRY`,
      );
      dry = true;
    }
    const rows = await poll({
      bots,
      linearFor,
      dispatcher: dispatcher ?? createLaneDispatcher(),
      store: createSeenStore(stateDir ?? env.LINEAR_BRIDGE_STATE_DIR ?? DEFAULT_STATE_DIR, now),
      dry,
      log,
      perLane,
    });
    if (rows.some((r) => r.error)) throw new Error("some bots failed (see above)");
    return;
  }

  let dry = false;
  if (rest[0] === "--dry") {
    dry = true;
    rest.shift();
  }
  const [bot, ref, ...tail] = rest;
  if (!bot || !BOTS[bot]) throw new UsageError(`unknown bot '${bot ?? ""}'`);
  if (!ISSUE_REF.test(ref ?? "")) throw new UsageError("the issue must look like ACA-123");
  if (!dry && !hasCredentials(bot, env)) {
    log.info(`no credentials in the environment for ${bot}: DRY`);
    dry = true;
  }
  const linear = linearFor(bot);

  if (cmd === "progress") {
    const text = tail.join(" ");
    if (!text) throw new UsageError("progress needs a text");
    assertSendable(text);
    if (dry)
      return log.info(`dry: would post progress on ${ref} as ${bot} (${text.length} characters)`);
    const r = await linear.postProgress(ref, text);
    log.info(`${r.identifier}: progress posted as ${bot} (${r.via})`);
  } else if (cmd === "state") {
    const name = tail.join(" ");
    if (!name) throw new UsageError("state needs a state name");
    if (dry) {
      // the Done refusal holds in dry mode too, by name; the state's type is checked on the live path
      if (isClosingName(name))
        throw new RefusedError(
          `the bridge never moves an issue to '${name}': Done follows the train landing`,
        );
      return log.info(`dry: would move ${ref} to '${name}' as ${bot}`);
    }
    const r = await linear.moveState(ref, name);
    log.info(`${r.identifier}: ${r.from} -> ${r.to} as ${bot}`);
  } else {
    const [url, ...title] = tail;
    if (!url) throw new UsageError("link needs a url");
    assertSendableUrl(url);
    if (title.length) assertSendable(title.join(" "));
    if (dry) return log.info(`dry: would attach a link to ${ref} as ${bot}`);
    const r = await linear.linkPr(ref, url, title.join(" ") || undefined);
    log.info(`${r.identifier}: link attached as ${bot}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await run(process.argv.slice(2));
}
