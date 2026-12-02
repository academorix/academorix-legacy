#!/usr/bin/env node
// Production approval gate, run by .github/workflows/approve-production.yml (runbook: apps/academorix/docs/src/internal/runbooks/ci.md
// "Production approval"). GitHub Environment required reviewers need GitHub Enterprise on a private
// repository, so the human yes is a comment on an issue instead:
//
//   node packages/academorix/cli/bin/academorix.mjs ci production-approval request  opens "Approve production: …" (label production-approval,
//                                                    assigned to the approvers); writes issue=, deadline=
//   node packages/academorix/cli/bin/academorix.mjs ci production-approval wait     polls ISSUE every POLL_SECONDS until an approver answers,
//                                                    this leg ends (LEG_MINUTES) or DEADLINE passes; writes
//                                                    state=approved|pending (exit 0) or denied|timeout (exit 1)
//   node packages/academorix/cli/bin/academorix.mjs ci production-approval abandon  closes ISSUE because the run was cancelled
//
// An answer counts only when ALL hold: the comment is exactly `/approve` or `/deny` (surrounding blank space
// allowed), it was never edited, it was posted by a person (not a bot, not github-actions, not through a
// GitHub App), the login is in APPROVERS (repository variable PRODUCTION_APPROVERS, comma-separated) and that
// login's repository permission is `admin` right now. The first answer that counts wins. No answer by the
// deadline is a no. Uses only fetch and the run's GITHUB_TOKEN (issues: write, contents: read).

import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

export const LABEL = "production-approval";
// ACA-2115 (CTO ruling, 23 Nov): one wait job of at most 60 minutes, whose poll stops at 55.
export const MAX_TIMEOUT_MINUTES = 55;
const MARK = "production-approval";
const GITHUB_LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

// ---------------------------------------------------------------------------------------------------------
// Pure logic (tested in production-approval.test.mjs)

/** PRODUCTION_APPROVERS → a set of lower-case logins. Throws on anything that is not a login (fail closed). */
export function parseApprovers(raw) {
  const approvers = new Set();
  for (const part of String(raw ?? "").split(",")) {
    const login = part.trim().replace(/^@/, "");
    if (!login) continue;
    if (!GITHUB_LOGIN.test(login))
      throw new Error(`PRODUCTION_APPROVERS: "${part.trim()}" is not a GitHub login`);
    approvers.add(login.toLowerCase());
  }
  return approvers;
}

/** "approve" | "deny" | null — the comment must be exactly the command. */
export function commandOf(body) {
  const text = String(body ?? "").trim();
  if (text === "/approve") return "approve";
  if (text === "/deny") return "deny";
  return null;
}

/**
 * Screens one issue comment. Returns { command: null } for ordinary chatter, { command, login } for a command
 * that may count (the admin check comes next), or { command, ignored } with the reason it does not count.
 */
export function screenComment(comment, approvers) {
  const command = commandOf(comment?.body);
  if (!command) return { command: null };
  const user = comment.user ?? {};
  const login = String(user.login ?? "").toLowerCase();
  if (user.type !== "User" || login.endsWith("[bot]") || login === "github-actions" || !login)
    return { command, ignored: "posted by a bot" };
  if (comment.performed_via_github_app) return { command, ignored: "posted through a GitHub App" };
  if (comment.updated_at && comment.created_at && comment.updated_at !== comment.created_at)
    return { command, ignored: "the comment was edited; post a new one" };
  if (!approvers.has(login))
    return { command, ignored: `\`${login}\` is not in PRODUCTION_APPROVERS` };
  return { command, login };
}

/**
 * The first comment (oldest first) that counts. `getPermission(login)` answers the repository permission
 * ("admin", "maintain", "write", …); it is asked once per login. Comments after `deadline` (ms) never count.
 * Returns { decision: { command, login, comment } | null, ignored: [{ comment, reason }] }.
 */
export async function decide(comments, approvers, getPermission, deadline = Infinity) {
  const ordered = [...comments].sort(
    (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || Number(a.id) - Number(b.id),
  );
  const permissions = new Map();
  const ignored = [];
  for (const comment of ordered) {
    if (Date.parse(comment.created_at) > deadline) break;
    const screened = screenComment(comment, approvers);
    if (!screened.command) continue;
    if (screened.ignored) {
      ignored.push({ comment, reason: screened.ignored });
      continue;
    }
    if (!permissions.has(screened.login))
      permissions.set(screened.login, await getPermission(screened.login));
    const permission = permissions.get(screened.login);
    if (permission !== "admin") {
      ignored.push({
        comment,
        reason: `\`${screened.login}\` is not a repository admin (permission: ${permission})`,
      });
      continue;
    }
    return { decision: { command: screened.command, login: screened.login, comment }, ignored };
  }
  return { decision: null, ignored };
}

/** Minutes to wait, clamped to 1…MAX_TIMEOUT_MINUTES; anything unreadable is the default (the maximum). */
export function clampTimeout(raw) {
  const minutes = Math.floor(Number(raw));
  if (!Number.isFinite(minutes) || minutes <= 0) return MAX_TIMEOUT_MINUTES;
  return Math.min(Math.max(minutes, 1), MAX_TIMEOUT_MINUTES);
}

/** The closing note when nobody answered: the window the request actually gave (TIMEOUT_MINUTES, clamped). */
export function expiryText(rawMinutes) {
  return `Expired after ${clampTimeout(rawMinutes)} minutes without /approve; start the deploy again. Nothing was deployed.`;
}

/** A hidden, machine-readable line the gate writes into its own comments. */
export function marker(kind, data) {
  return `<!-- ${MARK}:${kind} ${JSON.stringify(data)} -->`;
}

/** Reads marker(kind) back from a comment body, or null. */
export function readMarker(body, kind) {
  const match = String(body ?? "").match(new RegExp(`<!-- ${MARK}:${kind} (\\{.*?\\}) -->`));
  if (!match) return null;
  try {
    return JSON.parse(match[1]);
  } catch {
    return null;
  }
}

/** True for a comment this gate's own token wrote and nobody edited since. */
export function isOwnComment(comment) {
  return (
    comment?.user?.type === "Bot" &&
    comment.user.login === "github-actions[bot]" &&
    comment.created_at === comment.updated_at
  );
}

/** Commit message first line, safe to show: no @mentions (no pings), no raw HTML, bounded length. */
export function safeLine(message) {
  const line = String(message ?? "")
    .split("\n")[0]
    .trim();
  const short = line.length > 120 ? `${line.slice(0, 117)}…` : line;
  return short.replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("@", "@​");
}

export function issueTitle({ workflow, sha, what }) {
  return `Approve production: ${workflow} ${String(sha).slice(0, 7)} ${what}`.slice(0, 250);
}

// ---------------------------------------------------------------------------------------------------------
// GitHub API (fetch + GITHUB_TOKEN)

function env(name, fallback) {
  const value = process.env[name];
  if (value === undefined || value === "") {
    if (fallback !== undefined) return fallback;
    throw new Error(`${name} is not set`);
  }
  return value;
}

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${env("GITHUB_API_URL", "https://api.github.com")}${path}`, {
    method,
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${env("GITHUB_TOKEN")}`,
      "x-github-api-version": "2022-11-28",
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const error = new Error(`${method} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
    error.status = res.status;
    throw error;
  }
  return res.status === 204 ? null : res.json();
}

async function allComments(repo, issue) {
  const comments = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/repos/${repo}/issues/${issue}/comments?per_page=100&page=${page}`);
    comments.push(...batch);
    if (batch.length < 100) return comments;
  }
}

async function permissionOf(repo, login) {
  try {
    const res = await api(`/repos/${repo}/collaborators/${encodeURIComponent(login)}/permission`);
    return res?.permission ?? "none";
  } catch (error) {
    if (error.status === 404) return "none";
    throw error;
  }
}

function output(values) {
  const file = process.env.GITHUB_OUTPUT;
  const lines = Object.entries(values)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("");
  if (file) appendFileSync(file, lines);
  else process.stdout.write(lines);
}

function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

function context() {
  const server = env("GITHUB_SERVER_URL", "https://github.com");
  const repo = env("GITHUB_REPOSITORY");
  const sha = env("SHA", env("GITHUB_SHA"));
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`SHA must be a full commit SHA, got "${sha}"`);
  const runId = env("GITHUB_RUN_ID");
  return {
    server,
    repo,
    sha,
    workflow: env("GITHUB_WORKFLOW"),
    track: env("TRACK", ""),
    what: env("WHAT", "production deploy"),
    runUrl: `${server}/${repo}/actions/runs/${runId}/attempts/${env("GITHUB_RUN_ATTEMPT", "1")}`,
    runId,
  };
}

// The last production deploy this gate approved for the same workflow (and track): its own "approved"
// comment on a closed approval issue, unedited. Approved is not the same as deployed (a deploy can still
// fail afterwards); the compare link always names both ends.
async function lastApprovedSha(ctx) {
  const issues = await api(
    `/repos/${ctx.repo}/issues?labels=${LABEL}&state=closed&sort=created&direction=desc&per_page=30`,
  );
  for (const issue of issues) {
    if (issue.pull_request) continue;
    const comments = await allComments(ctx.repo, issue.number);
    for (const comment of comments.reverse()) {
      if (!isOwnComment(comment)) continue;
      const data = readMarker(comment.body, "approved");
      if (
        data &&
        data.workflow === ctx.workflow &&
        (data.track ?? "") === ctx.track &&
        /^[0-9a-f]{40}$/.test(data.sha)
      )
        return { sha: data.sha, issue: issue.number };
    }
  }
  return null;
}

function commitLines(ctx, commits, limit = 50) {
  const lines = commits
    .slice(-limit)
    .reverse()
    .map((c) => {
      const who = c.author?.login ?? c.commit?.author?.name ?? "unknown";
      return `- [\`${c.sha.slice(0, 7)}\`](${ctx.server}/${ctx.repo}/commit/${c.sha}) ${safeLine(c.commit?.message)} (${safeLine(who)})`;
    });
  if (commits.length > limit)
    lines.push(`- … and ${commits.length - limit} older commit(s): see the compare link`);
  return lines;
}

async function changesSection(ctx) {
  const lines = [];
  let base = null;
  try {
    base = await lastApprovedSha(ctx);
  } catch (error) {
    console.log(`::warning::could not read earlier approvals: ${error.message}`);
  }
  const scope = `\`${ctx.workflow}\`${ctx.track ? ` (${ctx.track})` : ""}`;
  if (!base) {
    lines.push(`No earlier approved production deploy of ${scope} on record (the gate is new).`);
    lines.push(`History up to this commit: ${ctx.server}/${ctx.repo}/commits/${ctx.sha}`);
    return lines;
  }
  const short = (sha) => `\`${sha.slice(0, 7)}\``;
  lines.push(`Last approved production deploy of ${scope}: ${short(base.sha)} (#${base.issue}).`);
  if (base.sha === ctx.sha) {
    lines.push("", "**Same commit as that deploy: this is a redeploy.**");
    return lines;
  }
  try {
    const cmp = await api(`/repos/${ctx.repo}/compare/${base.sha}...${ctx.sha}`);
    lines.push(`Diff: ${ctx.server}/${ctx.repo}/compare/${base.sha}...${ctx.sha}`, "");
    if (cmp.status === "behind") {
      const back = await api(`/repos/${ctx.repo}/compare/${ctx.sha}...${base.sha}`);
      lines.push(`**This goes BACK ${cmp.behind_by} commit(s) (a rollback).** Commits it removes:`);
      lines.push(...commitLines(ctx, back.commits ?? []));
    } else {
      if (cmp.status === "diverged")
        lines.push(
          `**Diverged:** ${cmp.behind_by} commit(s) in production are not in this commit.`,
        );
      lines.push(`${cmp.ahead_by} new commit(s), newest first:`);
      lines.push(...commitLines(ctx, cmp.commits ?? []));
    }
  } catch (error) {
    lines.push(
      `Could not compare (${error.status ?? "error"}). Commits: ${ctx.server}/${ctx.repo}/commits/${ctx.sha}`,
    );
  }
  return lines;
}

const UAE = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dubai",
  dateStyle: "medium",
  timeStyle: "short",
});

async function request() {
  const ctx = context();
  const approvers = parseApprovers(process.env.APPROVERS);
  if (approvers.size === 0)
    throw new Error(
      "repository variable PRODUCTION_APPROVERS is empty: nobody can approve, so production stays as it is (apps/academorix/docs/src/internal/runbooks/ci.md)",
    );
  const minutes = clampTimeout(process.env.TIMEOUT_MINUTES);
  const deadline = new Date(Date.now() + minutes * 60_000);
  const mentions = [...approvers].map((login) => `@${login}`).join(", ");
  const actor = process.env.GITHUB_TRIGGERING_ACTOR || process.env.GITHUB_ACTOR || "unknown";

  try {
    await api(`/repos/${ctx.repo}/labels`, {
      method: "POST",
      body: {
        name: LABEL,
        color: "B60205",
        description: "A production deploy waiting for the owner's /approve",
      },
    });
  } catch (error) {
    if (error.status !== 422) throw error; // 422: it exists
  }

  const body = [
    marker("request", { workflow: ctx.workflow, track: ctx.track, sha: ctx.sha, run: ctx.runId }),
    `**${safeLine(ctx.what)}** is waiting to change production.`,
    "",
    "| | |",
    "|---|---|",
    `| Workflow run | ${ctx.runUrl} |`,
    `| Workflow | \`${ctx.workflow}\` on \`${safeLine(process.env.GITHUB_REF_NAME ?? "")}\` |`,
    `| Commit | ${ctx.server}/${ctx.repo}/commit/${ctx.sha} |`,
    `| Started by | \`${safeLine(actor)}\` |`,
    `| Answer by | ${deadline.toISOString().replace(/:\d\d\.\d+Z$/, "Z")} (${UAE.format(deadline)} UAE) |`,
    "",
    "### What changes",
    "",
    ...(await changesSection(ctx)),
    "",
    "### To answer",
    "",
    "Comment exactly `/approve` or `/deny`, nothing else in the comment.",
    `Only ${mentions} can answer, and only while a repository admin. Edited comments, bots, GitHub Apps and`,
    "everyone else are ignored. No answer by the deadline means **no**: the deploy stops and nothing changes.",
    "Agents never answer this issue.",
  ].join("\n");

  const issue = await api(`/repos/${ctx.repo}/issues`, {
    method: "POST",
    body: { title: issueTitle(ctx), body, labels: [LABEL] },
  });
  try {
    await api(`/repos/${ctx.repo}/issues/${issue.number}/assignees`, {
      method: "POST",
      body: { assignees: [...approvers] },
    });
  } catch (error) {
    console.log(`::warning::could not assign the approvers: ${error.message}`);
  }
  console.log(`Approval requested: ${issue.html_url} (deadline ${deadline.toISOString()})`);
  summary(`### Production approval\n\nWaiting for ${mentions}: ${issue.html_url}`);
  output({ issue: issue.number, deadline: deadline.toISOString() });
}

async function close(ctx, issue, text, reason) {
  await api(`/repos/${ctx.repo}/issues/${issue}/comments`, {
    method: "POST",
    body: { body: text },
  });
  await api(`/repos/${ctx.repo}/issues/${issue}`, {
    method: "PATCH",
    body: { state: "closed", state_reason: reason },
  });
}

async function wait() {
  const ctx = context();
  const issue = Number(env("ISSUE"));
  const deadline = Date.parse(env("DEADLINE"));
  if (!Number.isInteger(issue) || issue <= 0 || Number.isNaN(deadline))
    throw new Error("ISSUE / DEADLINE missing");
  const approvers = parseApprovers(process.env.APPROVERS);
  const poll = Math.max(5, Number(env("POLL_SECONDS", "30"))) * 1000;
  const legEnd = Date.now() + Number(env("LEG_MINUTES", "295")) * 60_000;
  const stop = Math.min(deadline, legEnd);
  const issueUrl = `${ctx.server}/${ctx.repo}/issues/${issue}`;
  console.log(`Waiting for /approve or /deny on ${issueUrl} until ${new Date(stop).toISOString()}`);

  for (;;) {
    try {
      const comments = await allComments(ctx.repo, issue);
      const { decision, ignored } = await decide(
        comments,
        approvers,
        (login) => permissionOf(ctx.repo, login),
        deadline,
      );
      // Say once, on the issue, why a command did not count (an edited /approve looks like a yes otherwise).
      const answered = new Set(
        comments
          .filter(isOwnComment)
          .map((c) => readMarker(c.body, "ignored")?.comment)
          .filter(Boolean),
      );
      for (const { comment, reason } of ignored) {
        if (answered.has(comment.id) || reason === "posted by a bot") continue;
        console.log(`Ignored ${commandOf(comment.body)} from ${comment.user?.login}: ${reason}`);
        await api(`/repos/${ctx.repo}/issues/${issue}/comments`, {
          method: "POST",
          body: {
            body: `${marker("ignored", { comment: comment.id })}\n${comment.html_url} does not count: ${reason}.`,
          },
        });
      }
      if (decision?.command === "approve") {
        const data = {
          workflow: ctx.workflow,
          track: ctx.track,
          sha: ctx.sha,
          run: ctx.runId,
          by: decision.login,
        };
        await close(
          ctx,
          issue,
          `${marker("approved", data)}\nApproved by @${decision.login} (${decision.comment.html_url}). Deploying: ${ctx.runUrl}`,
          "completed",
        );
        console.log(`Approved by ${decision.login}`);
        summary(`Approved by @${decision.login}: ${issueUrl}`);
        output({ state: "approved", approver: decision.login });
        return 0;
      }
      if (decision?.command === "deny") {
        await close(
          ctx,
          issue,
          `${marker("denied", { sha: ctx.sha, run: ctx.runId, by: decision.login })}\nDenied by @${decision.login}. Nothing was deployed.`,
          "not_planned",
        );
        console.log(`::error::Production deploy denied by ${decision.login} (${issueUrl})`);
        output({ state: "denied", approver: decision.login });
        return 1;
      }
    } catch (error) {
      console.log(`::warning::poll failed, retrying: ${error.message}`);
    }
    const now = Date.now();
    if (now >= stop) break;
    await sleep(Math.min(poll, stop - now));
  }

  if (Date.now() >= deadline || process.env.LAST_LEG === "true") {
    await close(
      ctx,
      issue,
      `${marker("timeout", { sha: ctx.sha, run: ctx.runId })}\n${expiryText(process.env.TIMEOUT_MINUTES)}`,
      "not_planned",
    ).catch((error) => console.log(`::warning::could not close ${issueUrl}: ${error.message}`));
    console.log(`::error::No approval by the deadline (${issueUrl}); production was not changed.`);
    output({ state: "timeout", approver: "" });
    return 1;
  }
  console.log("Still waiting; the next leg takes over.");
  output({ state: "pending", approver: "" });
  return 0;
}

async function abandon() {
  const ctx = context();
  const issue = Number(env("ISSUE"));
  const current = await api(`/repos/${ctx.repo}/issues/${issue}`);
  if (current.state === "closed") return 0;
  await close(
    ctx,
    issue,
    `${marker("cancelled", { sha: ctx.sha, run: ctx.runId })}\nThe workflow run was cancelled; this request is closed and nothing was deployed.`,
    "not_planned",
  );
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const commands = { request, wait, abandon };
  const run = commands[process.argv[2]];
  if (!run) {
    console.error("usage: production-approval.mjs request|wait|abandon");
    process.exit(2);
  }
  run().then(
    (code) => process.exit(code ?? 0),
    (error) => {
      console.log(`::error::${error.message}`);
      process.exit(1);
    },
  );
}
