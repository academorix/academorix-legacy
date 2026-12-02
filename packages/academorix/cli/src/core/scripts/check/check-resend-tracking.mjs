#!/usr/bin/env node
// Resend open and click tracking stay OFF on our sending domains (ACA-2990 F19, ACA-2952 verify v1).
//
//   node packages/academorix/cli/src/core/scripts/check/check-resend-tracking.mjs [--domains-file <json>] [--domain <name>]...
//
// Why: with click tracking on, Resend rewrites every link in an email into a tracking URL that carries the
// original address, query and all, so a credential link (an older `?code=` or `?token=` one) would sit in
// that URL, in Resend's logs and in the recipient's click history. Open tracking adds a pixel and tells
// nobody useful. Tracking is a DOMAIN setting in Resend (`open_tracking`, `click_tracking`; the send call
// has no per-email switch), so the only proof is the domain itself. The CTO read both off on 1 Dec 2026
// for mail.academorix.com and academorix.com; this check keeps them off.
//
// Two ways to run it:
//   - Live: set RESEND_API_KEY in the environment of whoever runs it (a full-access key: the sending key may
//     be sending-only and answer 401, which this check reports as "cannot prove", exit 2). Nothing is read
//     from the repository, no secret is declared, and the key is only sent to api.resend.com as a bearer
//     header; it is never printed. GET requests only.
//   - Offline: `--domains-file <json>`, the JSON of Resend's `GET /domains` (a `{ data: [...] }` list or an
//     array) where each wanted domain carries `open_tracking` and `click_tracking`. Tests use it.
//
// A domain is a violation when its `open_tracking` or `click_tracking` is not exactly `false`, when it is
// missing from the list, or when Resend does not report the field (unknown is not off). Exit 0 when every
// wanted domain has both off, 1 on a violation, 2 when the state could not be read.
//
// To run in the box gate (never a GitHub workflow job; GitHub is for deploy and distribution only):
//   node packages/academorix/cli/src/core/scripts/check/check-resend-tracking.mjs
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";

/** The domains our mail leaves from (the CTO read both on 1 Dec 2026). */
export const SENDING_DOMAINS = ["mail.academorix.com", "academorix.com"];

const API = "https://api.resend.com";

/** The two settings a domain must have off. */
const SETTINGS = ["open_tracking", "click_tracking"];

/** Resend answers `{ data: [...] }` for a list; a bare array is accepted too. */
function listOf(json) {
  if (Array.isArray(json)) return json;
  if (json && Array.isArray(json.data)) return json.data;
  return [];
}

/**
 * Pure: the problems with these domains. `[]` means every wanted domain was found with both settings
 * reported as exactly `false`.
 *
 * @param {unknown[]} domains Resend domain objects (`name`, `open_tracking`, `click_tracking`).
 * @param {string[]} [wanted] The domain names that must be off.
 * @returns {{ domain: string, setting: string | null, problem: "missing" | "on" | "unknown" }[]}
 */
export function trackingViolations(domains, wanted = SENDING_DOMAINS) {
  const out = [];
  for (const name of wanted) {
    const domain = domains.find((d) => d && String(d.name).toLowerCase() === name.toLowerCase());
    if (!domain) {
      out.push({ domain: name, setting: null, problem: "missing" });
      continue;
    }
    for (const setting of SETTINGS) {
      const value = domain[setting];
      if (value === false) continue;
      out.push({ domain: name, setting, problem: value === true ? "on" : "unknown" });
    }
  }
  return out;
}

/**
 * Reads the wanted domains from Resend with GET requests only (the list, then each wanted domain, since
 * the list may not carry the tracking fields). `fetchFn` is injectable for tests.
 *
 * @returns {Promise<unknown[]>}
 */
export async function fetchDomains(apiKey, wanted = SENDING_DOMAINS, fetchFn = fetch) {
  const get = async (path) => {
    const res = await fetchFn(`${API}${path}`, {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
    });
    if (!res.ok) throw new Error(`Resend answered ${res.status} for GET ${path}`);
    return res.json();
  };
  const listed = listOf(await get("/domains"));
  const out = [];
  for (const name of wanted) {
    const found = listed.find((d) => d && String(d.name).toLowerCase() === name.toLowerCase());
    if (!found) continue;
    // The domain's own record is the one that carries the tracking settings.
    out.push(found.id ? await get(`/domains/${encodeURIComponent(found.id)}`) : found);
  }
  return out;
}

/** The text of a result, one line per violation. */
export function describe(violations) {
  return violations.map((v) =>
    v.problem === "missing"
      ? `${v.domain}: not in the Resend account`
      : v.problem === "on"
        ? `${v.domain}: ${v.setting} is ON`
        : `${v.domain}: ${v.setting} is not reported (unknown is not off)`,
  );
}

export async function main(argv = process.argv.slice(2), env = process.env, fetchFn = fetch) {
  const { values } = parseArgs({
    args: argv,
    options: {
      "domains-file": { type: "string" },
      domain: { type: "string", multiple: true },
    },
  });
  const wanted = values.domain?.length ? values.domain : SENDING_DOMAINS;
  let domains;
  try {
    if (values["domains-file"]) {
      domains = listOf(JSON.parse(readFileSync(values["domains-file"], "utf8")));
    } else {
      const key = env.RESEND_API_KEY;
      if (!key) {
        console.error(
          "check-resend-tracking: cannot prove it: set RESEND_API_KEY (a full-access key) or pass --domains-file.",
        );
        return 2;
      }
      domains = await fetchDomains(key, wanted, fetchFn);
    }
  } catch (e) {
    console.error(
      `check-resend-tracking: cannot prove it: ${e instanceof Error ? e.message : "unreadable"}`,
    );
    return 2;
  }
  const violations = trackingViolations(domains, wanted);
  if (violations.length) {
    console.error("check-resend-tracking: tracking must stay off (ACA-2990 F19):");
    for (const line of describe(violations)) console.error(`  ${line}`);
    return 1;
  }
  console.log(`check-resend-tracking: open and click tracking are off on ${wanted.join(", ")}.`);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main();
}
