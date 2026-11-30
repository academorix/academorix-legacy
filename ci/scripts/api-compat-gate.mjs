#!/usr/bin/env node
/**
 * API-compatibility gate (deploy split w2, ACA-2928; CTO ~20:45Z 30 Nov 2026, FIG-88): may a front end (or an app
 * build) go out against the backend an environment ALREADY serves, without a backend deploy?
 *
 *   node ci/scripts/api-compat-gate.mjs check --client <academorix-client.ts> --client-inventory <inventory.json>
 *        --deployed <inventory.json> [--label <text>]
 *   node ci/scripts/api-compat-gate.mjs inventory <inventory.json>
 *   node ci/scripts/api-compat-gate.mjs live --env <staging|production> --release <sha> [--base <https origin>]
 *        [--git-dir <dir>] [--fetch <yes|no>]
 *
 * What the front end calls: every endpoint named in the `encore` lists of CONTRACT_METHODS in the generated client
 * (packages/academorix/api/src/generated/academorix-client.ts), the one table every app reaches the API through.
 * What it expects of each call (method, path, request fields, response shape): that endpoint's entry in the SAME
 * commit's tests/e2e/api/inventory.json. Both files are generated from the same services at that commit and CI keeps
 * them current (`gen:client:check`, `gen:contract:check`, `api:inventory --check`; the box quick check runs the
 * inventory check), so the inventory entry is the shape the generated client was built against.
 * What the environment serves: the inventory of the backend deployed there (`check --deployed`: the copy the box deploy
 * tool stored at that backend's rollout; `live`: the commit the environment's GET /health names, read from git).
 *
 * The verdict, per call (fail closed: anything unreadable refuses):
 *   - the route (method + path, path parameter names ignored) must be served, with the same kind (typed, raw, stream)
 *     and no sign-in the app does not expect;
 *   - request: every field the API requires is one the app always sends; every field the app sends is one the API
 *     takes, in the same place (path, query, body, header), with values the API accepts (its enums, its validation);
 *   - response: every field the app reads is served (required where the app requires it), with values the app can
 *     read (no new enum value, no null it does not expect, no other type).
 * Pure additions are compatible: a new endpoint the app does not call, a new optional request field, a new response
 * field. Anything else that differs refuses, naming the call (method + path + service.endpoint) and what differs.
 *
 * Exit codes: 0 compatible; 1 refused (each difference on stdout, one line per call); 2 cannot decide (a missing or
 * unreadable input, a wrong command line): also a refusal. `inventory` prints `endpoints=<n> sha256=<hex>` for a valid
 * inventory and exits 2 otherwise. `live` makes ONE GET of <base>/health (no credential) and, when git lacks the
 * revision it names, one `git fetch --depth=1 origin <revision>` (`--fetch no`: never, a missing revision refuses;
 * box 1 runs it so against the shared hub, which no tool writes); it never writes anything else.
 *
 * Installed on box 1 as /usr/local/lib/academorix-deploy/api-compat-gate.mjs, a fixed copy next to the deploy tool
 * (never the release's own): tools/box/academorix-deploy and tools/box/academorix-mobile-build call it there.
 * No dependency, no secret.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The API origin of each environment `live` may ask (an https origin; --base overrides it). */
export const LIVE_BASES = Object.freeze({
  production: "https://api.academorix.com",
  staging: "https://staging.api.academorix.com",
});

/** The two files a release carries, read at the release's own commit. */
export const CLIENT_PATH = "packages/academorix/api/src/generated/academorix-client.ts";
/** The release's (and every deployed backend's) API inventory. */
export const INVENTORY_PATH = "tests/e2e/api/inventory.json";

const FULL_SHA = /^[0-9a-f]{40}$/;

/** An input the gate cannot read: the CLI exits 2 (a refusal). */
export class GateInputError extends Error {}

/**
 * The calls a generated client makes: one `{ method, encore }` per CONTRACT_METHODS entry, `encore` being the
 * `service.function` names it calls (empty for the adapter's own session methods).
 * @param {string} text the generated academorix-client.ts
 * @returns {{ method: string, encore: string[] }[]}
 * @throws {GateInputError} when the table is missing, empty or has a line this reader does not understand
 */
export function contractCalls(text) {
  if (typeof text !== "string") throw new GateInputError("the generated client is not text");
  const start = text.indexOf("\nexport const CONTRACT_METHODS = {\n");
  if (start < 0) throw new GateInputError("the generated client has no CONTRACT_METHODS table");
  const end = text.indexOf("\n} as const", start);
  if (end < 0) throw new GateInputError("the generated client's CONTRACT_METHODS table has no end");
  const lines = text.slice(start + "\nexport const CONTRACT_METHODS = {\n".length, end).split("\n");
  const out = [];
  for (const line of lines) {
    if (line.trim() === "") continue;
    const m = /^ {2}([A-Za-z_$][\w$]*): \{ part: .*?, encore: \[([^\]]*)\], /.exec(line);
    if (!m)
      throw new GateInputError(`unreadable CONTRACT_METHODS line: ${line.trim().slice(0, 80)}`);
    const encore = [];
    for (const raw of m[2].split(",")) {
      const t = raw.trim();
      if (t === "") continue;
      const q = /^"([A-Za-z0-9_]+\.[A-Za-z0-9_$]+)"$/.exec(t);
      if (!q) throw new GateInputError(`unreadable encore name ${t.slice(0, 60)} in ${m[1]}`);
      encore.push(q[1]);
    }
    out.push({ method: m[1], encore });
  }
  if (!out.length)
    throw new GateInputError("the generated client's CONTRACT_METHODS table is empty");
  return out;
}

/**
 * The key a generated client uses for an endpoint: `service.function`, the service name with `-` as `_`
 * (the inventory says `video-analysis`, the client `video_analysis`).
 * @param {string} service @param {string} endpoint
 */
export const keyOf = (service, endpoint) => `${String(service).replace(/-/g, "_")}.${endpoint}`;

/**
 * A route with its path parameter names dropped (`/a/:id/b` → `/a/:/b`, `/f/*path` → `/f/*`): the wire is the same.
 * @param {string} method @param {string} path
 */
export const routeOf = (method, path) =>
  `${method} ${String(path)
    .replace(/\/:[^/]+/g, "/:")
    .replace(/\/\*[^/]+/g, "/*")}`;

/**
 * Check an inventory's shape and index it by client key and by route.
 * @param {unknown} inv a parsed tests/e2e/api/inventory.json
 * @returns {{ byKey: Map<string, object>, byRoute: Map<string, object>, total: number }}
 * @throws {GateInputError} when it is not an inventory, or two endpoints share a key
 */
export function indexInventory(inv) {
  if (!inv || typeof inv !== "object" || !Array.isArray(inv.endpoints) || !inv.endpoints.length)
    throw new GateInputError("not an API inventory (no endpoints)");
  const byKey = new Map();
  const byRoute = new Map();
  for (const e of inv.endpoints) {
    if (
      !e ||
      typeof e.service !== "string" ||
      typeof e.endpoint !== "string" ||
      typeof e.path !== "string" ||
      !Array.isArray(e.methods) ||
      !e.methods.length ||
      !Array.isArray(e.fields ?? [])
    )
      throw new GateInputError(
        "not an API inventory (an endpoint without service, endpoint, path or methods)",
      );
    const k = keyOf(e.service, e.endpoint);
    if (byKey.has(k)) throw new GateInputError(`the inventory lists ${k} twice`);
    byKey.set(k, e);
    for (const m of e.methods) {
      const r = routeOf(m, e.path);
      if (!byRoute.has(r)) byRoute.set(r, e);
    }
  }
  return { byKey, byRoute, total: inv.endpoints.length };
}

const KIND = (s) => (s && typeof s === "object" ? s : { type: "any" });
const typeName = (s) =>
  s.anyOf ? "a union" : s.type === "array" ? "an array" : `${s.type ?? "any"}`;
const canon = (v) =>
  JSON.stringify(v, (k, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((key) => [key, x[key]]),
        )
      : x,
  );
const strip = (s) => {
  if (!s || typeof s !== "object") return s;
  const { name: _n, in: _i, wireName: _w, ...rest } = s;
  return rest;
};
const show = (values) => values.map((v) => JSON.stringify(v)).join(", ");

/**
 * Whether every value a WRITER may produce fits what a READER takes, collecting each difference. The request goes
 * app → API (writer = the app's field, reader = the API's); the response API → app (writer = the API, reader = the
 * app). `dir` decides what an extra or a missing object field means.
 * @param {object} writer @param {object} reader
 * @param {"request"|"response"} dir
 * @param {string} at where in the message (e.g. `response.items[]`)
 * @param {string[]} out the differences found
 */
export function fits(writer, reader, dir, at, out) {
  const w = KIND(writer);
  const r = KIND(reader);
  if (r.type === "any" && !r.anyOf) return;
  if (w.truncated || r.truncated) {
    if (canon(strip(w)) !== canon(strip(r)))
      out.push(`${at}: changed (a deep type, compared whole)`);
    return;
  }
  if (w.nullable && !r.nullable)
    out.push(
      `${at}: may be null, ${dir === "response" ? "the app" : "the API"} does not take null`,
    );
  if (w.anyOf || r.anyOf) {
    const rs = (r.anyOf ?? [r]).map((x) => canon(strip({ ...x, nullable: undefined })));
    for (const m of w.anyOf ?? [w]) {
      if (!rs.includes(canon(strip({ ...m, nullable: undefined })))) {
        out.push(`${at}: the union changed (${typeName(w)} → ${typeName(r)})`);
        return;
      }
    }
    return;
  }
  if ((w.type ?? "any") !== (r.type ?? "any")) {
    out.push(
      `${at}: type ${typeName(w)}, ${dir === "response" ? "the app expects" : "the API takes"} ${typeName(r)}`,
    );
    return;
  }
  if ((w.format ?? null) !== (r.format ?? null))
    out.push(`${at}: format ${w.format ?? "none"} → ${r.format ?? "none"}`);
  if (Array.isArray(r.enum)) {
    if (!Array.isArray(w.enum))
      out.push(
        `${at}: any ${w.type} where only ${show(r.enum)} ${dir === "response" ? "are read" : "are taken"}`,
      );
    else {
      const extra = w.enum.filter((v) => !r.enum.some((x) => x === v));
      if (extra.length)
        out.push(
          `${at}: ${show(extra)} ${dir === "response" ? "can be served but the app does not know it" : "is sent but the API does not take it"}`,
        );
    }
  }
  if (dir === "request" && canon(r.constraints ?? null) !== canon(w.constraints ?? null))
    out.push(
      `${at}: the API's validation changed (${canon(w.constraints ?? {})} → ${canon(r.constraints ?? {})})`,
    );
  if (w.type === "array") {
    fits(w.items, r.items, dir, `${at}[]`, out);
    return;
  }
  if (w.type !== "object") return;
  if (r.additionalProperties || w.additionalProperties) {
    if (!r.additionalProperties || !w.additionalProperties) {
      out.push(`${at}: a map on one side, an object on the other`);
      return;
    }
    fits(w.additionalProperties, r.additionalProperties, dir, `${at}{}`, out);
    return;
  }
  const wp = w.properties ?? {};
  const rp = r.properties ?? {};
  const wReq = new Set(w.required ?? []);
  const rReq = new Set(r.required ?? []);
  for (const name of Object.keys(rp)) {
    const here = `${at}.${name}`;
    if (!(name in wp)) {
      if (dir === "response") out.push(`${here}: missing (the app reads it)`);
      else if (rReq.has(name)) out.push(`${here}: the API needs it, the app does not send it`);
      continue;
    }
    if (rReq.has(name) && !wReq.has(name))
      out.push(
        dir === "response"
          ? `${here}: may be missing, the app requires it`
          : `${here}: the API requires it, the app may leave it out`,
      );
    fits(wp[name], rp[name], dir, here, out);
  }
  if (dir === "request")
    for (const name of Object.keys(wp))
      if (!(name in rp)) out.push(`${at}.${name}: sent by the app, the API does not take it`);
}

/**
 * Compare one call the app makes (its inventory entry at the app's commit) with what the deployed API serves.
 * @param {object} want the app's endpoint entry @param {{ byKey: Map, byRoute: Map }} deployed indexed
 * @returns {string[]} the differences (empty when the call is served unchanged)
 */
export function compareCall(want, deployed) {
  const out = [];
  for (const m of want.methods) {
    const have = deployed.byRoute.get(routeOf(m, want.path));
    if (!have) {
      const moved = deployed.byKey.get(keyOf(want.service, want.endpoint));
      out.push(
        moved
          ? `missing: the deployed API has no ${m} ${want.path} (it serves ${keyOf(want.service, want.endpoint)} as ${moved.methods.join("|")} ${moved.path})`
          : `missing: the deployed API has no ${m} ${want.path}`,
      );
      continue;
    }
    if (have.kind !== want.kind) out.push(`kind ${want.kind} → ${have.kind}`);
    if (have.auth && !want.auth) out.push("the deployed API now needs sign-in");
    if (want.kind !== "typed" || have.kind !== "typed") continue;
    // Request fields by place + wire name; path parameters are part of the route.
    const fieldsOf = (e) =>
      new Map(
        (e.fields ?? [])
          .filter((f) => f.in !== "path")
          .map((f) => [`${f.in}:${f.wireName ?? f.name}`, f]),
      );
    const wf = fieldsOf(want);
    const hf = fieldsOf(have);
    for (const [k, f] of hf) {
      const label = `request ${f.in} ${f.wireName ?? f.name}`;
      const mine = wf.get(k);
      if (!mine) {
        if (f.required) out.push(`${label}: the API needs it, the app does not send it`);
        continue;
      }
      if (f.required && !mine.required)
        out.push(`${label}: the API requires it, the app may leave it out`);
      fits(mine.schema, f.schema, "request", label, out);
    }
    for (const [k, f] of wf)
      if (!hf.has(k))
        out.push(
          `request ${f.in} ${f.wireName ?? f.name}: sent by the app, the API does not take it`,
        );
    fits(
      have.response ?? { type: "void" },
      want.response ?? { type: "void" },
      "response",
      "response",
      out,
    );
  }
  return [...new Set(out)];
}

/**
 * The gate: every call the client at a release makes, compared with the deployed backend's inventory.
 * @param {{ clientText: string, clientInventory: unknown, deployedInventory: unknown }} p
 * @returns {{ ok: boolean, calls: number, deployed: number, problems: { route: string, name: string, what: string[] }[] }}
 * @throws {GateInputError} when an input is unreadable or the release's client names an endpoint its own inventory lacks
 */
export function gate({ clientText, clientInventory, deployedInventory }) {
  const calls = contractCalls(clientText);
  const mine = indexInventory(clientInventory);
  const deployed = indexInventory(deployedInventory);
  const names = [...new Set(calls.flatMap((c) => c.encore))].sort();
  const problems = [];
  for (const name of names) {
    const want = mine.byKey.get(name);
    if (!want)
      throw new GateInputError(
        `the release's client calls ${name}, which the release's own inventory lacks (regenerate: the release is inconsistent)`,
      );
    const what = compareCall(want, deployed);
    if (what.length) problems.push({ route: `${want.methods.join("|")} ${want.path}`, name, what });
  }
  return { ok: problems.length === 0, calls: names.length, deployed: deployed.total, problems };
}

/**
 * The gate's verdict as printed lines (stdout of `check` and `live`).
 * @param {ReturnType<typeof gate>} result @param {string} label what was compared, for the first line
 * @returns {string[]}
 */
export function report(result, label) {
  if (result.ok)
    return [
      `OK: all ${result.calls} API calls of ${label} are served unchanged by the deployed API (${result.deployed} endpoints)`,
    ];
  return [
    `REFUSED: ${result.problems.length} of the ${result.calls} API calls of ${label} are missing or changed in the deployed API`,
    ...result.problems.map((p) => `  ${p.route} (${p.name}): ${p.what.join("; ")}`),
  ];
}

function readJson(path, what) {
  let text;
  try {
    text = readFileSync(path, "utf8");
  } catch (e) {
    throw new GateInputError(`cannot read ${what} ${path} (${e.code ?? e.message})`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new GateInputError(`${what} ${path} is not JSON`);
  }
}
function readText(path, what) {
  try {
    const t = readFileSync(path, "utf8");
    if (!t) throw new GateInputError(`${what} ${path} is empty`);
    return t;
  } catch (e) {
    if (e instanceof GateInputError) throw e;
    throw new GateInputError(`cannot read ${what} ${path} (${e.code ?? e.message})`);
  }
}

/**
 * GET <base>/health and return the commit it serves ("revision"). One request, no credential, no redirect.
 * @param {string} base an https origin @param {typeof fetch} [fetchImpl]
 * @returns {Promise<string>} the full 40-hex revision
 */
export async function liveRevision(base, fetchImpl = globalThis.fetch) {
  let u;
  try {
    u = new URL(base);
  } catch {
    throw new GateInputError(`--base ${base} is not a URL`);
  }
  if (
    u.protocol !== "https:" ||
    u.pathname !== "/" ||
    u.search ||
    u.hash ||
    u.username ||
    u.password
  )
    throw new GateInputError(`--base ${base} must be an https origin`);
  const url = `${u.origin}/health`;
  let res;
  try {
    res = await fetchImpl(url, {
      method: "GET",
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new GateInputError(
      `cannot reach ${url} (${e instanceof Error ? e.message : String(e)}); the deployed API is unknown`,
    );
  }
  if (!res.ok)
    throw new GateInputError(`${url} answered HTTP ${res.status}; the deployed API is unknown`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new GateInputError(`${url} did not answer JSON`);
  }
  const rev = body && typeof body === "object" ? body.revision : undefined;
  if (typeof rev !== "string" || !FULL_SHA.test(rev))
    throw new GateInputError(`${url} names no full commit sha in "revision"`);
  return rev;
}

/**
 * A file at a commit, from git (`git show <sha>:<path>`), fetching the commit once when the clone lacks it.
 * @param {string} gitDir a work tree or git dir @param {string} sha @param {string} path
 * @param {(args: string[]) => string} [runGit]
 * @param {{ fetch?: boolean }} [opts] fetch: false never fetches (a commit git lacks refuses)
 */
export function fileAt(gitDir, sha, path, runGit = defaultGit(gitDir), { fetch = true } = {}) {
  if (!FULL_SHA.test(sha)) throw new GateInputError(`${sha} is not a full 40-hex sha`);
  try {
    runGit(["cat-file", "-e", `${sha}^{commit}`]);
  } catch {
    if (!fetch) throw new GateInputError(`git has no commit ${sha} (and this run never fetches)`);
    try {
      runGit(["fetch", "--quiet", "--no-tags", "--depth=1", "origin", sha]);
    } catch {
      throw new GateInputError(`git has no commit ${sha} and cannot fetch it from origin`);
    }
  }
  try {
    return runGit(["show", `${sha}:${path}`]);
  } catch {
    throw new GateInputError(`${path} is not in ${sha}`);
  }
}
function defaultGit(gitDir) {
  return (args) =>
    execFileSync("git", ["-C", gitDir, ...args], {
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
}

const USAGE =
  "usage: api-compat-gate.mjs check --client <file> --client-inventory <file> --deployed <file> [--label <text>]\n" +
  "       api-compat-gate.mjs inventory <file>\n" +
  "       api-compat-gate.mjs live --env <staging|production> --release <sha> [--base <https origin>] [--git-dir <dir>]\n" +
  "                                [--fetch <yes|no>]";

function flags(argv, allowed) {
  const o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (
      !k?.startsWith("--") ||
      !allowed.includes(k.slice(2)) ||
      argv[i + 1] === undefined ||
      k.slice(2) in o
    )
      throw new GateInputError(USAGE);
    o[k.slice(2)] = argv[i + 1];
  }
  return o;
}

/**
 * The command line. Returns the exit code; writes the verdict to `out` and problems that stop it to `err`.
 * @param {string[]} argv @param {{ out?: (s: string) => void, err?: (s: string) => void, fetchImpl?: typeof fetch,
 *   runGit?: (args: string[]) => string }} [io]
 * @returns {Promise<number>}
 */
export async function main(argv, io = {}) {
  const out = io.out ?? ((s) => process.stdout.write(`${s}\n`));
  const err = io.err ?? ((s) => process.stderr.write(`${s}\n`));
  try {
    const [cmd, ...rest] = argv;
    if (cmd === "inventory") {
      if (rest.length !== 1) throw new GateInputError(USAGE);
      const text = readText(rest[0], "the inventory");
      let inv;
      try {
        inv = JSON.parse(text);
      } catch {
        throw new GateInputError(`the inventory ${rest[0]} is not JSON`);
      }
      const { total } = indexInventory(inv);
      out(`endpoints=${total} sha256=${createHash("sha256").update(text).digest("hex")}`);
      return 0;
    }
    if (cmd === "check") {
      const o = flags(rest, ["client", "client-inventory", "deployed", "label"]);
      if (!o.client || !o["client-inventory"] || !o.deployed) throw new GateInputError(USAGE);
      const result = gate({
        clientText: readText(o.client, "the generated client"),
        clientInventory: readJson(o["client-inventory"], "the release's inventory"),
        deployedInventory: readJson(o.deployed, "the deployed inventory"),
      });
      for (const l of report(result, o.label ?? "the front end")) out(l);
      return result.ok ? 0 : 1;
    }
    if (cmd === "live") {
      const o = flags(rest, ["env", "release", "base", "git-dir", "fetch"]);
      if (!o.env || !o.release) throw new GateInputError(USAGE);
      if (o.fetch !== undefined && o.fetch !== "yes" && o.fetch !== "no")
        throw new GateInputError(USAGE);
      const fetchOpt = { fetch: o.fetch !== "no" };
      if (!Object.hasOwn(LIVE_BASES, o.env))
        throw new GateInputError(`--env must be staging or production (got ${o.env})`);
      const base = o.base ?? LIVE_BASES[o.env];
      const gitDir = o["git-dir"] ?? ".";
      const runGit = io.runGit ?? defaultGit(gitDir);
      let release = o.release;
      if (!FULL_SHA.test(release) && !/^(HEAD|[0-9a-f]{7,39})$/.test(release))
        throw new GateInputError(`--release ${o.release} is not a commit sha or HEAD`);
      if (!FULL_SHA.test(release)) {
        try {
          release = runGit(["rev-parse", "--verify", `${o.release}^{commit}`]).trim();
        } catch {
          throw new GateInputError(`--release ${o.release} is not a commit`);
        }
      }
      const revision = await liveRevision(base, io.fetchImpl);
      const parse = (text, what) => {
        try {
          return JSON.parse(text);
        } catch {
          throw new GateInputError(`${what} is not JSON`);
        }
      };
      const result = gate({
        clientText: fileAt(gitDir, release, CLIENT_PATH, runGit, fetchOpt),
        clientInventory: parse(
          fileAt(gitDir, release, INVENTORY_PATH, runGit, fetchOpt),
          `${INVENTORY_PATH} at ${release}`,
        ),
        deployedInventory: parse(
          fileAt(gitDir, revision, INVENTORY_PATH, runGit, fetchOpt),
          `${INVENTORY_PATH} at ${revision}`,
        ),
      });
      for (const l of report(
        result,
        `${release.slice(0, 10)} against ${o.env} (serving ${revision.slice(0, 10)})`,
      ))
        out(l);
      return result.ok ? 0 : 1;
    }
    throw new GateInputError(USAGE);
  } catch (e) {
    if (e instanceof GateInputError) {
      err(`REFUSED (cannot decide): ${e.message}`);
      return 2;
    }
    err(`REFUSED (gate error): ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main(process.argv.slice(2));
}
