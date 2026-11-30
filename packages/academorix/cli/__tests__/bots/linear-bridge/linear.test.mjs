// Linear client tests: recorded-shape responses through a fake fetch, never the real API.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { clearTokenCache } from "../../../src/core/bots/linear-bridge/functions/token.function.mjs";
import {
  createLinear,
  isClosingName,
} from "../../../src/core/bots/linear-bridge/functions/linear.function.mjs";
import { RefusedError } from "../../../src/core/bots/linear-bridge/functions/safety.function.mjs";
import {
  DUMMY,
  fakeEnv,
  fakeLinear,
  issueNode,
} from "../../fixtures/bots/linear-bridge/__tests__/fixtures.mjs";

beforeEach(() => clearTokenCache());

const make = (opts) => {
  const f = fakeLinear(opts);
  return { f, linear: createLinear({ bot: "salma", env: fakeEnv(), fetch: f.fetch }) };
};

test("delegatedIssues maps identifier, title, state, labels, url, priority and pages through", async () => {
  const { f, linear } = make({
    pages: [
      [issueNode(1), issueNode(2, { state: { id: "x", name: "Done", type: "completed" } })],
      [issueNode(3, { priority: 0, labels: { nodes: [{ name: "a" }, { name: "b" }] } })],
    ],
  });
  const issues = await linear.delegatedIssues();
  assert.deepEqual(
    issues.map((i) => i.identifier),
    ["ACA-1", "ACA-3"],
  ); // the completed one is dropped
  assert.deepEqual(issues[1].labels, ["a", "b"]);
  assert.equal(issues[0].state, "Todo");
  assert.equal(issues[0].priority, 2);
  assert.match(issues[0].url, /linear\.app/);
  const delegated = f.calls.filter((c) => c.op === "Delegated");
  assert.equal(delegated.length, 2);
  assert.equal(delegated[0].variables.me, "app-user-salma");
  assert.equal(delegated[1].variables.after, "cursor-1");
  assert.equal(f.ops().filter((o) => o === "viewer").length, 1);
  assert.equal(f.tokenCalls().length, 1);
  assert.match(f.calls.find((c) => c.op === "Delegated").headers.Authorization, /^Bearer /);
});

test("postProgress posts an agent activity when the issue has an open session", async () => {
  const { f, linear } = make({
    sessions: [
      { id: "s-old", status: "complete" },
      { id: "s-1", status: "active" },
    ],
  });
  const r = await linear.postProgress("ACA-42", "Started on the bridge tests.");
  assert.equal(r.via, "agentActivity");
  const act = f.calls.find((c) => c.op === "Activity");
  assert.deepEqual(act.variables.input, {
    agentSessionId: "s-1",
    content: { type: "thought", body: "Started on the bridge tests." },
  });
  assert.ok(!f.ops().includes("Comment"));
});

test("postProgress falls back to a comment with no session, and when the session query fails", async () => {
  for (const opts of [{ sessions: [] }, { failSessions: true }]) {
    clearTokenCache();
    const { f, linear } = make(opts);
    const r = await linear.postProgress("ACA-42", "Pushed the branch.");
    assert.equal(r.via, "comment");
    assert.equal(
      f.calls.find((c) => c.op === "Comment").variables.input.body,
      "Pushed the branch.",
    );
  }
});

test("postProgress refuses an email, a phone number or a token before any request", async () => {
  const { f, linear } = make();
  for (const text of ["ping a@b.com", "call +971 50 123 4567", `token ${DUMMY.token}`]) {
    await assert.rejects(linear.postProgress("ACA-42", text), RefusedError);
  }
  assert.equal(f.calls.length, 0);
});

test("moveState moves to an open state through issueUpdate with the state id", async () => {
  const { f, linear } = make();
  const r = await linear.moveState("ACA-42", "in progress");
  assert.deepEqual(r, { identifier: "ACA-42", from: "Todo", to: "In Progress" });
  assert.equal(f.calls.find((c) => c.op === "Move").variables.input.stateId, "st-progress");
});

test("moveState REFUSES Done, Completed and Canceled by name, with no request at all", async () => {
  for (const name of [
    "Done",
    "done",
    "Completed",
    "Canceled",
    "Cancelled",
    "Closed",
    "Duplicate",
    "Won't do",
  ]) {
    assert.equal(isClosingName(name), true, name);
    const { f, linear } = make();
    await assert.rejects(linear.moveState("ACA-42", name), RefusedError, name);
    assert.equal(f.calls.length, 0, name);
  }
  assert.equal(isClosingName("In Review"), false);
});

test("moveState REFUSES a custom state whose type is completed, and never sends issueUpdate", async () => {
  const { f, linear } = make();
  await assert.rejects(linear.moveState("ACA-42", "Shipped"), /completed state/);
  assert.ok(!f.ops().includes("Move"));
});

test("moveState names the team's states when the requested one does not exist", async () => {
  const { f, linear } = make();
  await assert.rejects(linear.moveState("ACA-42", "Parked"), /no state 'Parked'/);
  assert.ok(!f.ops().includes("Move"));
});

test("linkPr attaches the URL; http, credentials and token-like links are refused", async () => {
  const { f, linear } = make();
  await linear.linkPr(
    "ACA-42",
    "https://github.com/academorix-user/academorix/pull/12",
    "Bridge PR",
  );
  assert.deepEqual(f.calls.find((c) => c.op === "Attach").variables.input, {
    issueId: "00000000-0000-4000-8000-000000000042",
    url: "https://github.com/academorix-user/academorix/pull/12",
    title: "Bridge PR",
  });
  for (const url of [
    "http://github.com/o/r/pull/1",
    "https://u:p@github.com/o/r",
    "https://x.com/a?access_token=abc",
    "nope",
  ]) {
    await assert.rejects(linear.linkPr("ACA-42", url), RefusedError, url);
  }
  assert.equal(f.ops().filter((o) => o === "Attach").length, 1);
});

test("a 401 drops the cached token and retries once with a fresh one", async () => {
  const { f, linear } = make({
    unauthorizedOnce: true,
    tokens: [DUMMY.token, "lin_oauth_REFRESHEDREFRESHEDREFRESHED03"],
  });
  await linear.delegatedIssues();
  assert.equal(f.tokenCalls().length, 2);
});

test("a GraphQL error becomes a LinearError with Linear's message and no credential", async () => {
  const { linear } = make({ echo: "Field 'x' is wrong" });
  await assert.rejects(linear.delegatedIssues(), (e) => {
    assert.match(e.message, /Field 'x' is wrong/);
    assert.ok(!e.message.includes(DUMMY.secret));
    return true;
  });
});
