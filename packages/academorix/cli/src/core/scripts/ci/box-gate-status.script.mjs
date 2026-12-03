#!/usr/bin/env node
/**
 * box-gate-status: the deploy guard of every deploy and release workflow (CI trim t5, owner 1 Dec 2026: "GitHub is
 * for deploying and distribution; all testing is done on our servers"; FIG-88).
 *
 * A deploy never re-tests on GitHub. It trusts the box gate for the EXACT commit it ships: the commit status
 * `box-gate/green` on that SHA, state `success`. The box writes its verdict per SHA
 * (packages/academorix/cli/src/core/scripts/box/box-gate-verdict) and the relay posts it as that status (the same
 * relay that posts `box-green` today; apps/academorix/docs/src/internal/runbooks/ci.md §0). No status, a pending
 * one, or a failure or error as the newest: the deploy does not start.
 *
 * Used by .github/workflows/box-gate.yml (a reusable workflow every deploy job needs). Reads the statuses with the
 * run's GITHUB_TOKEN (`statuses: read`); never writes. Standalone on purpose: no import outside Node itself, so the
 * guard checks out this one file.
 *
 *   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo node box-gate-status.script.mjs <40-hex sha>
 *
 * BOX_GATE_POSTERS (the repository variable): logins allowed to post the status, comma or space separated. Set,
 * the newest `box-gate/green` must come from one of them. BOX_GATE_TARGET (box-gate.yml's required input `target`)
 * says where the caller ships: `production` refuses while BOX_GATE_POSTERS is empty (fail closed: without it anyone
 * who can post a commit status could open production; k1-release r4, 3 Dec); `staging` or `dev` let any poster count
 * (a notice says so, the behaviour before r4); any other or no target refuses with an empty list (the guard cannot
 * tell, so it treats the run as production). No workflow in this repository may hold `statuses: write`
 * (packages/academorix/cli/__tests__/ci/github-deploy-only.test.mjs), so a run cannot post its own pass.
 *
 * A refusal is fixed by a NEW run once the box has posted its verdict (a production release refuses a re-run, so
 * an earlier approval is never reused).
 */
import process from "node:process";
import { pathToFileURL } from "node:url";

/** The commit status context the box gate posts on every SHA it judged. */
export const BOX_GATE_CONTEXT = "box-gate/green";

/**
 * The guard's decision for one commit, from GitHub's list of its statuses (GET /repos/{repo}/commits/{sha}/statuses,
 * newest first: the first match per context is the current one).
 * @param {Array<{context?: string, state?: string, description?: string | null, creator?: {login?: string} | null}>} statuses
 * @param {{ context?: string, posters?: string[] }} [options]
 * @returns {{ ok: boolean, reason: string }}
 */
export function boxGateVerdict(statuses, { context = BOX_GATE_CONTEXT, posters = [] } = {}) {
  if (!Array.isArray(statuses))
    return { ok: false, reason: "GitHub did not answer a list of statuses" };
  const newest = statuses.find((s) => s && s.context === context);
  if (!newest)
    return {
      ok: false,
      reason: `no ${context} status on this commit: the box gate has not judged it`,
    };
  const who = newest.creator?.login ?? "";
  if (posters.length > 0 && !posters.includes(who))
    return {
      ok: false,
      reason: `the newest ${context} was posted by '${who || "unknown"}', not by ${posters.join(", ")}`,
    };
  if (newest.state !== "success")
    return {
      ok: false,
      reason: `the newest ${context} is '${newest.state}'${newest.description ? `: ${newest.description}` : ""}`,
    };
  return {
    ok: true,
    reason: `${context} success by ${who || "unknown"}${newest.description ? `: ${newest.description}` : ""}`,
  };
}

/** The targets that may run with an empty BOX_GATE_POSTERS (any poster counts there, with a notice). */
export const OPEN_POSTER_TARGETS = Object.freeze(["staging", "dev"]);

/**
 * May the guard go on with this poster list for this target? Production, and any target it cannot tell, needs a
 * non-empty BOX_GATE_POSTERS (fail closed); staging and dev keep the pre-r4 rule (any poster, with a notice).
 * @param {string[]} posters
 * @param {string | undefined} target
 * @returns {{ ok: boolean, reason: string }}
 */
export function postersRule(posters, target) {
  if (posters.length > 0) return { ok: true, reason: `posters: ${posters.join(", ")}` };
  const t = String(target ?? "");
  if (OPEN_POSTER_TARGETS.includes(t))
    return {
      ok: true,
      reason: `BOX_GATE_POSTERS is not set, so a ${BOX_GATE_CONTEXT} from any poster counts for ${t} (runbooks/ci.md §0)`,
    };
  return {
    ok: false,
    reason:
      t === "production"
        ? `BOX_GATE_POSTERS is not set: production needs the list of logins allowed to post ${BOX_GATE_CONTEXT} (the relay's login; runbooks/ci.md §0)`
        : `the target '${t || "unset"}' is not production, staging or dev, and BOX_GATE_POSTERS is not set: the guard cannot tell, so it refuses as for production`,
  };
}

/** BOX_GATE_POSTERS → a list of logins (commas or spaces). @param {string | undefined} value */
export const parsePosters = (value) =>
  String(value ?? "")
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);

async function main() {
  const sha = process.argv[2] ?? "";
  const { GITHUB_TOKEN, GITHUB_REPOSITORY } = process.env;
  const api = process.env.GITHUB_API_URL || "https://api.github.com";
  if (!/^[0-9a-f]{40}$/.test(sha)) {
    console.log(`::error::box gate: need the full 40-hex commit SHA (got '${sha}')`);
    return 1;
  }
  if (!GITHUB_TOKEN || !GITHUB_REPOSITORY) {
    console.log("::error::box gate: GITHUB_TOKEN and GITHUB_REPOSITORY are required");
    return 1;
  }
  const posters = parsePosters(process.env.BOX_GATE_POSTERS);
  const rule = postersRule(posters, process.env.BOX_GATE_TARGET);
  if (!rule.ok) {
    console.log(`::error::box gate refused ${sha}: ${rule.reason}`);
    return 1;
  }
  if (posters.length === 0) console.log(`::notice::box gate: ${rule.reason}`);
  const res = await fetch(
    `${api}/repos/${GITHUB_REPOSITORY}/commits/${sha}/statuses?per_page=100`,
    {
      headers: {
        Authorization: `Bearer ${GITHUB_TOKEN}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  );
  if (!res.ok) {
    console.log(`::error::box gate: GitHub answered HTTP ${res.status} for the statuses of ${sha}`);
    return 1;
  }
  const verdict = boxGateVerdict(await res.json(), { posters });
  if (!verdict.ok) {
    console.log(
      `::error::box gate refused ${sha}: ${verdict.reason}. Nothing deploys without the box's verdict on this exact commit. ` +
        "Once the box posts it, start a new run (a production release refuses a re-run, so it never reuses an earlier approval).",
    );
    return 1;
  }
  console.log(`box gate: ${sha}: ${verdict.reason}`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exitCode = await main();
