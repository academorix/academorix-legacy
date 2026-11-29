// Recorded-shape Linear responses for the bridge tests, written from Linear's documented GraphQL shapes
// (OAuth client credentials, viewer, issues, issue, agentSessions, the create/update mutations).
// Every value is invented. The tests never call the real API: they use fakeLinear() below.
export const DUMMY = {
  clientId: "dummy-client-id-salma-0001",
  secret: "dummy-client-secret-8f3a91c4d27b",
  token: "lin_oauth_FAKEFAKEFAKEFAKEFAKEFAKEFAKE0001",
};

export const tokenResponse = (token = DUMMY.token) => ({
  access_token: token,
  token_type: "Bearer",
  expires_in: 2592000,
  scope: "read write issues:create comments:create",
});

export const issueNode = (n, extra = {}) => ({
  id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
  identifier: `ACA-${n}`,
  title: `Invented task number ${n}`,
  url: `https://linear.app/academorix/issue/ACA-${n}/invented-task-${n}`,
  priority: 2,
  state: { id: "st-todo", name: "Todo", type: "unstarted" },
  project: { name: "Platform" },
  labels: { nodes: [{ name: "service-builder" }] },
  ...extra,
});

export const teamStates = [
  { id: "st-backlog", name: "Backlog", type: "backlog" },
  { id: "st-todo", name: "Todo", type: "unstarted" },
  { id: "st-progress", name: "In Progress", type: "started" },
  { id: "st-review", name: "In Review", type: "started" },
  { id: "st-shipped", name: "Shipped", type: "completed" }, // a custom name of a completed type
  { id: "st-done", name: "Done", type: "completed" },
  { id: "st-canceled", name: "Canceled", type: "canceled" },
];

/**
 * A fake fetch that answers the token endpoint and the GraphQL operations the bridge sends.
 * Options: pages (array of arrays of issue nodes), sessions (agent sessions nodes), failSessions,
 * graphqlErrorEcho (an error message the fake returns on the viewer query), unauthorizedOnce.
 */
export function fakeLinear({
  pages = [[issueNode(1), issueNode(2)]],
  sessions = [],
  failSessions = false,
  echo = null,
  unauthorizedOnce = false,
  tokens = [DUMMY.token],
} = {}) {
  const calls = [];
  let tokenN = 0;
  let pageN = 0;
  let unauthorized = unauthorizedOnce;
  const res = (status, body) => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  });
  const fetch = async (url, init = {}) => {
    const call = { url, method: init.method, headers: init.headers, body: init.body };
    calls.push(call);
    if (url === "https://api.linear.app/oauth/token")
      return res(200, tokenResponse(tokens[Math.min(tokenN++, tokens.length - 1)]));
    if (url !== "https://api.linear.app/graphql") return res(404, {});
    if (unauthorized) {
      unauthorized = false;
      return res(401, { errors: [{ message: "authentication required" }] });
    }
    const { query, variables } = JSON.parse(init.body);
    call.op = /^\s*(?:query|mutation)\s+(\w+)/.exec(query)?.[1] ?? "viewer";
    call.variables = variables;
    if (call.op === "viewer") {
      if (echo) return res(200, { errors: [{ message: echo }] });
      return res(200, { data: { viewer: { id: "app-user-salma" } } });
    }
    if (call.op === "Delegated") {
      const nodes = pages[Math.min(pageN, pages.length - 1)];
      const more = pageN < pages.length - 1;
      pageN++;
      return res(200, {
        data: {
          issues: {
            nodes,
            pageInfo: { hasNextPage: more, endCursor: more ? `cursor-${pageN}` : null },
          },
        },
      });
    }
    if (call.op === "Issue")
      return res(200, {
        data: {
          issue: {
            id: "00000000-0000-4000-8000-000000000042",
            identifier: variables.id,
            title: "Invented task",
            url: "https://linear.app/academorix/issue/ACA-42/invented",
            state: { id: "st-todo", name: "Todo", type: "unstarted" },
            team: { id: "team-1", key: "ACA", states: { nodes: teamStates } },
          },
        },
      });
    if (call.op === "Sessions") {
      if (failSessions)
        return res(200, { errors: [{ message: "Cannot query field agentSessions" }] });
      return res(200, { data: { issue: { agentSessions: { nodes: sessions } } } });
    }
    if (call.op === "Activity")
      return res(200, { data: { agentActivityCreate: { success: true } } });
    if (call.op === "Comment")
      return res(200, { data: { commentCreate: { success: true, comment: { id: "c1" } } } });
    if (call.op === "Move")
      return res(200, {
        data: {
          issueUpdate: {
            success: true,
            issue: { identifier: "ACA-42", state: { name: "In Progress", type: "started" } },
          },
        },
      });
    if (call.op === "Attach")
      return res(200, { data: { attachmentCreate: { success: true, attachment: { id: "a1" } } } });
    return res(400, { errors: [{ message: `unexpected operation ${call.op}` }] });
  };
  return {
    fetch,
    calls,
    ops: () => calls.filter((c) => c.op).map((c) => c.op),
    tokenCalls: () => calls.filter((c) => c.url.endsWith("/oauth/token")),
  };
}

/** A fake env with dummy values for the named bots (default: salma only). */
export function fakeEnv(bots = ["salma"]) {
  const env = {};
  for (const b of bots) {
    const k = b.toUpperCase();
    env[`LINEAR_BOT_${k}_CLIENT_ID`] = DUMMY.clientId;
    env[`LINEAR_BOT_${k}_SECRET`] = DUMMY.secret;
  }
  return env;
}

/** A fake lane dispatcher: records nudges; `list` is the text `lane list` would print (or null). */
export function fakeDispatcher({ list = null, failFor = null } = {}) {
  const nudges = [];
  return {
    nudges,
    listCalls: 0,
    list() {
      this.listCalls++;
      return list;
    },
    async nudge(lane, text) {
      if (failFor === lane) throw new Error("lane nudge failed (1)");
      nudges.push({ lane, text });
    },
  };
}

export const LANE_LIST = `LANE                   STATE    MEM      5H-USED   PERSON     PORT
ai-day1                running  0G       100       default    4290
encore-gen             stopped  -        29        default    4020
green-base             running  0G       45        default    4140
member-standard        running  0G       40        default    4030
platform-foundations   running  0G       50        default    4070
oversight              running  0G       51        default    4100
`;
