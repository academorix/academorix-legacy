// linear-bridge linear: a tiny Linear GraphQL client for one bot (fetch injected, token from token.mjs).
// It lists what is delegated to the bot, posts progress, moves status and links a PR. It never closes an
// issue: moveState refuses Done, Completed and Canceled (by name and by the state's type); Done follows
// the train landing, set by a human or the lead. Nothing here prints a token.
import { getAppToken, forgetToken } from "./token.function.mjs";
import { RefusedError, assertSendable, assertSendableUrl } from "./safety.function.mjs";

export const GRAPHQL_URL = "https://api.linear.app/graphql";

/** State types the bridge never moves an issue into (Linear: completed, canceled; duplicates are canceled). */
export const CLOSING_TYPES = new Set(["completed", "canceled"]);
const CLOSING_NAME =
  /\b(done|complete|completed|cancel|canceled|cancelled|closed|duplicate|won'?t)\b/i;
const OPEN_SESSION = new Set(["active", "pending", "awaitingInput"]);

export class LinearError extends Error {}

const ISSUE_FIELDS = `id identifier title url priority
  state { id name type }
  project { name }
  labels { nodes { name } }`;

const DELEGATED = `query Delegated($me: ID!, $after: String) {
  issues(first: 50, after: $after, filter: {
    or: [ { delegate: { id: { eq: $me } } }, { assignee: { id: { eq: $me } } } ]
    state: { type: { nin: ["completed", "canceled"] } }
  }) {
    nodes { ${ISSUE_FIELDS} }
    pageInfo { hasNextPage endCursor }
  }
}`;

const RESOLVE = `query Issue($id: String!) {
  issue(id: $id) {
    id identifier title url
    state { id name type }
    team { id key states { nodes { id name type } } }
  }
}`;

const SESSIONS = `query Sessions($id: String!) {
  issue(id: $id) { agentSessions(first: 10) { nodes { id status } } }
}`;

const AGENT_ACTIVITY = `mutation Activity($input: AgentActivityCreateInput!) {
  agentActivityCreate(input: $input) { success }
}`;
const COMMENT = `mutation Comment($input: CommentCreateInput!) {
  commentCreate(input: $input) { success comment { id } }
}`;
const UPDATE = `mutation Move($id: String!, $input: IssueUpdateInput!) {
  issueUpdate(id: $id, input: $input) { success issue { identifier state { name type } } }
}`;
const ATTACH = `mutation Attach($input: AttachmentCreateInput!) {
  attachmentCreate(input: $input) { success attachment { id } }
}`;

/** The issue shape the bridge works with (identifier, title, state, labels, url, priority, project). */
export function toIssue(n) {
  return {
    id: n.id,
    identifier: n.identifier,
    title: n.title,
    url: n.url,
    priority: n.priority,
    state: n.state?.name ?? null,
    stateType: n.state?.type ?? null,
    labels: (n.labels?.nodes ?? []).map((l) => l.name),
    project: n.project?.name ?? null,
  };
}

/** Whether `stateName` names a closing state, before any network call. */
export function isClosingName(stateName) {
  return CLOSING_NAME.test(String(stateName));
}

export function createLinear({
  bot,
  env = process.env,
  fetch: doFetch = globalThis.fetch,
  now = Date.now,
}) {
  let me = null;

  async function gql(query, variables, retried = false) {
    const token = await getAppToken(bot, { env, fetch: doFetch, now });
    const res = await doFetch(GRAPHQL_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401 && !retried) {
      forgetToken(bot, env); // expired or revoked: one fresh token, once
      return gql(query, variables, true);
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || json.errors?.length) {
      const msgs = (json.errors ?? []).map((e) => e.message).join("; ");
      throw new LinearError(`Linear ${bot}: HTTP ${res.status}${msgs ? ` ${msgs}` : ""}`);
    }
    return json.data;
  }

  async function viewerId() {
    if (!me) me = (await gql("query { viewer { id } }", {})).viewer.id;
    return me;
  }

  async function delegatedIssues() {
    const id = await viewerId();
    const issues = [];
    let after = null;
    for (let page = 0; page < 10; page++) {
      const { issues: r } = await gql(DELEGATED, { me: id, after });
      for (const n of r.nodes) {
        const issue = toIssue(n);
        if (!CLOSING_TYPES.has(issue.stateType)) issues.push(issue); // belt and braces with the filter
      }
      if (!r.pageInfo?.hasNextPage) break;
      after = r.pageInfo.endCursor;
    }
    return issues;
  }

  async function resolveIssue(ref) {
    const { issue } = await gql(RESOLVE, { id: ref });
    if (!issue) throw new LinearError(`Linear ${bot}: issue ${ref} not found`);
    return issue;
  }

  async function agentSessionId(ref) {
    try {
      const { issue } = await gql(SESSIONS, { id: ref });
      const open = (issue?.agentSessions?.nodes ?? []).find((s) => OPEN_SESSION.has(s.status));
      return open?.id ?? null;
    } catch {
      return null; // no session shape to read: fall back to a comment
    }
  }

  async function postProgress(ref, text) {
    assertSendable(text);
    const issue = await resolveIssue(ref);
    const sessionId = await agentSessionId(issue.id);
    if (sessionId) {
      const d = await gql(AGENT_ACTIVITY, {
        input: { agentSessionId: sessionId, content: { type: "thought", body: text } },
      });
      if (!d.agentActivityCreate?.success)
        throw new LinearError(`Linear ${bot}: the activity was not created`);
      return { via: "agentActivity", identifier: issue.identifier };
    }
    const d = await gql(COMMENT, { input: { issueId: issue.id, body: text } });
    if (!d.commentCreate?.success)
      throw new LinearError(`Linear ${bot}: the comment was not created`);
    return { via: "comment", identifier: issue.identifier };
  }

  async function moveState(ref, stateName) {
    if (typeof stateName !== "string" || !stateName.trim())
      throw new RefusedError("the state name is empty");
    if (isClosingName(stateName))
      throw new RefusedError(
        `the bridge never moves an issue to '${stateName}': Done follows the train landing`,
      );
    const issue = await resolveIssue(ref);
    const target = issue.team.states.nodes.find(
      (s) => s.name.toLowerCase() === stateName.trim().toLowerCase(),
    );
    if (!target) {
      const names = issue.team.states.nodes.map((s) => s.name).join(", ");
      throw new LinearError(
        `Linear ${bot}: team ${issue.team.key} has no state '${stateName}' (has: ${names})`,
      );
    }
    if (CLOSING_TYPES.has(target.type))
      throw new RefusedError(
        `the bridge never moves an issue to a ${target.type} state ('${target.name}')`,
      );
    const d = await gql(UPDATE, { id: issue.id, input: { stateId: target.id } });
    if (!d.issueUpdate?.success) throw new LinearError(`Linear ${bot}: the state was not changed`);
    return { identifier: issue.identifier, from: issue.state?.name ?? null, to: target.name };
  }

  async function linkPr(ref, url, title) {
    assertSendableUrl(url);
    const label = title ? assertSendable(title) : "Pull request";
    const issue = await resolveIssue(ref);
    const d = await gql(ATTACH, { input: { issueId: issue.id, url, title: label } });
    if (!d.attachmentCreate?.success)
      throw new LinearError(`Linear ${bot}: the link was not created`);
    return { identifier: issue.identifier };
  }

  return { delegatedIssues, postProgress, moveState, linkPr, resolveIssue };
}
