#!/usr/bin/env node
/* Tests for production-approval.mjs: who may approve a production deploy, and how. */
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  MAX_TIMEOUT_MINUTES,
  clampTimeout,
  commandOf,
  decide,
  expiryText,
  isOwnComment,
  issueTitle,
  marker,
  parseApprovers,
  readMarker,
  safeLine,
  screenComment,
} from "../../src/core/scripts/ci/production-approval.script.mjs";

let nextId = 1;
const at = (minute) => new Date(Date.UTC(2026, 10, 13, 9, minute)).toISOString();
function comment(login, body, { minute = 0, type = "User", edited = false, app = null } = {}) {
  return {
    id: nextId++,
    body,
    user: { login, type },
    created_at: at(minute),
    updated_at: edited ? at(minute + 1) : at(minute),
    performed_via_github_app: app,
    html_url: `https://github.com/o/r/issues/1#issuecomment-${nextId}`,
  };
}
const owner = new Set(["owner"]);
const admins =
  (...logins) =>
  async (login) =>
    logins.includes(login) ? "admin" : "write";

test("parseApprovers: comma-separated logins, trimmed, case-folded, @ allowed", () => {
  assert.deepEqual([...parseApprovers(" Owner , @second-user,,")], ["owner", "second-user"]);
  assert.equal(parseApprovers("").size, 0);
  assert.equal(parseApprovers(undefined).size, 0);
});

test("parseApprovers: anything that is not a login fails closed", () => {
  assert.throws(() => parseApprovers("owner, not a login"), /not a GitHub login/);
  assert.throws(() => parseApprovers("owner;other"), /not a GitHub login/);
  assert.throws(() => parseApprovers("-owner"), /not a GitHub login/);
  assert.throws(() => parseApprovers("github-actions[bot]"), /not a GitHub login/);
});

test("commandOf: only the exact command counts", () => {
  assert.equal(commandOf("/approve"), "approve");
  assert.equal(commandOf("  /approve\n"), "approve");
  assert.equal(commandOf("/deny"), "deny");
  for (const body of [
    "/approve please",
    "/APPROVE",
    "approve",
    "LGTM /approve",
    "`/approve`",
    "/approved",
    "",
    null,
  ])
    assert.equal(commandOf(body), null, String(body));
});

test("screenComment: bots, github-actions and apps never count", () => {
  assert.match(
    screenComment(comment("github-actions[bot]", "/approve", { type: "Bot" }), owner).ignored,
    /bot/,
  );
  assert.match(screenComment(comment("github-actions", "/approve"), owner).ignored, /bot/);
  assert.match(
    screenComment(comment("dependabot[bot]", "/approve", { type: "Bot" }), owner).ignored,
    /bot/,
  );
  assert.match(
    screenComment(comment("owner", "/approve", { type: "Organization" }), owner).ignored,
    /bot/,
  );
  assert.match(
    screenComment(comment("owner", "/approve", { app: { slug: "x" } }), owner).ignored,
    /GitHub App/,
  );
});

test("screenComment: edited comments and people outside the list never count", () => {
  assert.match(
    screenComment(comment("owner", "/approve", { edited: true }), owner).ignored,
    /edited/,
  );
  assert.match(
    screenComment(comment("someone", "/approve"), owner).ignored,
    /not in PRODUCTION_APPROVERS/,
  );
  assert.deepEqual(screenComment(comment("Owner", "/approve"), owner), {
    command: "approve",
    login: "owner",
  });
  assert.deepEqual(screenComment(comment("owner", "looks good"), owner), { command: null });
});

test("decide: an allow-listed admin's /approve approves", async () => {
  const { decision } = await decide([comment("owner", "/approve")], owner, admins("owner"));
  assert.equal(decision.command, "approve");
  assert.equal(decision.login, "owner");
});

test("decide: an allow-listed login without admin permission is ignored", async () => {
  const { decision, ignored } = await decide([comment("owner", "/approve")], owner, admins());
  assert.equal(decision, null);
  assert.match(ignored[0].reason, /not a repository admin \(permission: write\)/);
});

test("decide: an admin outside the allow-list is ignored", async () => {
  const { decision } = await decide(
    [comment("other-admin", "/approve")],
    owner,
    admins("other-admin", "owner"),
  );
  assert.equal(decision, null);
});

test("decide: the first comment that counts wins, in time order", async () => {
  const comments = [
    comment("owner", "/approve", { minute: 5 }),
    comment("someone", "/approve", { minute: 1 }),
    comment("owner", "/deny", { minute: 3 }),
  ];
  const { decision, ignored } = await decide(comments, owner, admins("owner", "someone"));
  assert.equal(decision.command, "deny");
  assert.equal(ignored.length, 1);
});

test("decide: an edited /approve does not count, a fresh one after it does", async () => {
  const comments = [
    comment("owner", "/approve", { minute: 1, edited: true }),
    comment("owner", "/approve", { minute: 2 }),
  ];
  const { decision, ignored } = await decide(comments, owner, admins("owner"));
  assert.equal(decision.command, "approve");
  assert.equal(decision.comment.id, comments[1].id);
  assert.match(ignored[0].reason, /edited/);
});

test("decide: answers after the deadline never count", async () => {
  const deadline = Date.parse(at(10));
  const { decision } = await decide(
    [comment("owner", "/approve", { minute: 11 })],
    owner,
    admins("owner"),
    deadline,
  );
  assert.equal(decision, null);
});

test("decide: the permission is asked once per login", async () => {
  let asked = 0;
  const permissionOf = async () => {
    asked++;
    return "write";
  };
  await decide(
    [comment("owner", "/approve"), comment("owner", "/approve", { minute: 2 })],
    owner,
    permissionOf,
  );
  assert.equal(asked, 1);
});

test("decide: nobody approves when the allow-list is empty", async () => {
  const { decision } = await decide([comment("owner", "/approve")], new Set(), admins("owner"));
  assert.equal(decision, null);
});

test("clampTimeout: default and maximum 55 minutes (ACA-2115)", () => {
  assert.equal(clampTimeout(undefined), MAX_TIMEOUT_MINUTES);
  assert.equal(clampTimeout("abc"), MAX_TIMEOUT_MINUTES);
  assert.equal(clampTimeout(0), MAX_TIMEOUT_MINUTES);
  assert.equal(MAX_TIMEOUT_MINUTES, 55);
  assert.equal(clampTimeout(30), 30);
  assert.equal(clampTimeout(90), MAX_TIMEOUT_MINUTES);
  assert.equal(clampTimeout(1440), MAX_TIMEOUT_MINUTES);
  assert.equal(clampTimeout(99999), MAX_TIMEOUT_MINUTES);
});

test("expiryText: the window comes from clampTimeout, never a literal (ACA-2148)", () => {
  assert.match(expiryText(30), /^Expired after 30 minutes without \/approve;/);
  assert.match(expiryText(undefined), new RegExp(`^Expired after ${MAX_TIMEOUT_MINUTES} minutes `));
  assert.match(expiryText(1440), new RegExp(`^Expired after ${MAX_TIMEOUT_MINUTES} minutes `));
  assert.match(expiryText("abc"), /Nothing was deployed\.$/);
  assert.doesNotMatch(expiryText(undefined), /60 minutes/);
});

test("markers round-trip and are read only from the gate's own unedited comments", () => {
  const data = { workflow: "backend", track: "", sha: "a".repeat(40) };
  const body = `${marker("approved", data)}\nApproved by @owner`;
  assert.deepEqual(readMarker(body, "approved"), data);
  assert.equal(readMarker(body, "denied"), null);
  assert.equal(readMarker("<!-- production-approval:approved {not json} -->", "approved"), null);
  assert.equal(isOwnComment(comment("github-actions[bot]", body, { type: "Bot" })), true);
  assert.equal(
    isOwnComment(comment("github-actions[bot]", body, { type: "Bot", edited: true })),
    false,
  );
  assert.equal(isOwnComment(comment("owner", body)), false);
});

test("safeLine: no pings, no HTML, first line only", () => {
  assert.equal(
    safeLine("fix: thing @owner <b>x</b>\nbody"),
    "fix: thing @​owner &lt;b&gt;x&lt;/b&gt;",
  );
});

test("issueTitle: workflow, short sha, what", () => {
  assert.equal(
    issueTitle({
      workflow: "backend",
      sha: "0123456789abcdef0123456789abcdef01234567",
      what: "Encore prod",
    }),
    "Approve production: backend 0123456 Encore prod",
  );
});
