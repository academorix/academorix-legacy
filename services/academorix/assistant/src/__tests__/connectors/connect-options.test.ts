import { AI_NOTICE_VERSION, connectableMcpUrl } from "@academorix/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ai, assistant, config, people } from "~encore/clients";

import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../platform/service-kit/env-config";
import { authAs, idem } from "../../../../../platform/service-kit/testing";
import { draft } from "../../../../people/src/__tests__/testing";
import { oauthResources } from "../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { MCP_SERVER_FLAG } from "../../modules/ai_consent/functions/mcp/endpoint";
import { loopbackAllowed, resourceForHost } from "../../modules/ai_consent/functions/mcp/resource";
import { POLICY_FLAG } from "../../modules/ai_consent/functions/policy/rules";

/*
 * The connect buttons for outside assistants (ACA-2748), read on the server for the caller in the
 * session's academy (rule 10): every gate hides every button (`ai.oauth`, `ai.mcp.server`, the
 * academy's AI policy, the person's own scopes: a minor athlete, a role with no AI, a staff member
 * while the staff side is off), the buttons point only at the MCP address and never carry a key,
 * and one academy's flags or policy never change another academy's answer.
 */

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};

let A: CareWorld;
let B: CareWorld;

const flag = (w: CareWorld, key: string, value: boolean | null) =>
  config.setFlagOverride(
    { idempotencyKey: idem(), layer: "tenant", tenantId: w.tenantId, key, value, reason: "test" },
    { authData: operator },
  );

/** The same person, with a factor proved a minute ago. */
const stepped = (a: AuthData): AuthData => ({
  ...a,
  secondFactor: "totp",
  secondFactorAt: new Date(Date.now() - 60_000).toISOString(),
});

const options = (who: AuthData) => assistant.aiConnectOptions({ authData: who });

const savePolicy = async (
  w: CareWorld,
  policy: Parameters<typeof assistant.setAiPolicy>[0]["policy"],
) => {
  const owner = stepped(w.owner);
  const { version } = await assistant.aiPolicy({ authData: owner });
  await assistant.setAiPolicy({ idempotencyKey: idem(), version, policy }, { authData: owner });
};

/**
 * The address this environment's buttons must point at: the primary resource, read with the same
 * loopback rule as the server (connectFacts, since f6763f18b4), so a local or test run's
 * http://localhost address is the expected one, as it is the served one.
 */
const expectedUrl = () => {
  const env = envConfig();
  const loopback = loopbackAllowed(env);
  return connectableMcpUrl(resourceForHost(oauthResources(env), undefined, { loopback }), {
    loopback,
  });
};

/**
 * The minors rule reads the caller's own athlete record in people (DPIA C10, `selfAthleteAge`);
 * the care world's teen exists only in safety, so people would answer "no athlete record" (adult
 * rules). Give the teen's login a 16-year-old athlete record, as a real own login has.
 */
async function teenLogin(w: CareWorld) {
  const year = new Date().getUTCFullYear();
  const r = await people.createAthlete(
    draft(null, {
      athlete: {
        firstName: "Teen",
        lastName: "Connect",
        dateOfBirth: `${year - 16}-01-15`,
        gender: "male",
      },
    }) as never,
    { authData: w.owner },
  );
  await people.linkAthleteLogin(
    { athleteId: r.athlete.id, userId: w.teen.userID ?? "" },
    { authData: w.owner },
  );
}

async function openAcademy(w: CareWorld) {
  await ai.updateAiSettings(
    {
      idempotencyKey: idem(),
      acceptedNotice: AI_NOTICE_VERSION,
      enabled: true,
      provider: "anthropic",
      monthlyCap: null,
    },
    { authData: w.owner },
  );
  await giveFamilyConsent(w.guardian);
  await flag(w, "ai.connectors.consent", true);
  await flag(w, "ai.oauth", true);
  await flag(w, MCP_SERVER_FLAG, true);
}

beforeAll(async () => {
  A = await careWorld("connect-a");
  B = await careWorld("connect-b");
  await openAcademy(A);
  await openAcademy(B);
  await teenLogin(A);
});

afterAll(async () => {
  for (const w of [A, B])
    for (const key of [
      "ai.connectors.consent",
      "ai.connectors.staff",
      "ai.oauth",
      MCP_SERVER_FLAG,
      POLICY_FLAG,
    ])
      await flag(w, key, null);
});

describe("every gate open", () => {
  it("a guardian sees Claude, ChatGPT, Cursor and Codex pointing at the MCP address", async () => {
    const o = await options(A.guardian);
    expect(o.available).toBe(true);
    expect(o.hiddenReason).toBeNull();
    expect(o.mcpUrl).toBe(expectedUrl());
    expect(o.hosts.map((h) => h.host)).toEqual(["claude", "chatgpt", "cursor", "codex"]);
    for (const h of o.hosts)
      expect(h.actions.at(-1)).toEqual({ kind: "copy", value: o.mcpUrl, format: "url" });
  });

  it("no button carries a key, a token, the academy or the person", async () => {
    const o = await options(A.guardian);
    const text = JSON.stringify(o);
    expect(text).not.toMatch(/token|api[_-]?key|secret|bearer/i);
    expect(text).not.toContain(A.tenantId);
    expect(text).not.toContain(A.guardian.userID ?? "no-user");
  });
});

describe("hidden for whom it is not", () => {
  it("a staff member while the staff side is off has nothing to share", async () => {
    expect(await options(A.coach)).toEqual({
      available: false,
      hiddenReason: "nothing_to_share",
      mcpUrl: null,
      hosts: [],
      // 866b0435de: the WhatsApp / Telegram buttons, apart from the MCP gates (none here).
      chats: [],
    });
  });

  it("a minor athlete and a role with no AI see none", async () => {
    for (const who of [A.teen, A.medic, A.dsl]) {
      const o = await options(who);
      expect(o.available).toBe(false);
      expect(o.hosts).toEqual([]);
    }
  });
});

describe("the academy's flags", () => {
  it("ai.oauth off hides every button there, and only there", async () => {
    await flag(B, "ai.oauth", false);
    try {
      expect(await options(B.guardian)).toMatchObject({
        available: false,
        hiddenReason: "oauth_off",
        hosts: [],
      });
      expect((await options(A.guardian)).available).toBe(true);
    } finally {
      await flag(B, "ai.oauth", true);
    }
  });

  it("ai.mcp.server off hides every button there, and only there", async () => {
    await flag(B, MCP_SERVER_FLAG, false);
    try {
      expect(await options(B.guardian)).toMatchObject({
        available: false,
        hiddenReason: "mcp_off",
      });
      expect((await options(A.guardian)).available).toBe(true);
    } finally {
      await flag(B, MCP_SERVER_FLAG, true);
    }
  });
});

describe("the academy's AI policy (ACA-2744)", () => {
  beforeAll(async () => {
    await flag(A, POLICY_FLAG, true);
  });

  it("MCP off in the policy hides the buttons in that academy, not in another", async () => {
    await savePolicy(A, { channels: { mcp: false } });
    expect(await options(A.guardian)).toMatchObject({
      available: false,
      hiddenReason: "policy_channel_off",
      hosts: [],
    });
    expect((await options(B.guardian)).available).toBe(true);
  });

  it("a role that may not connect sees none; one that may still does", async () => {
    await savePolicy(A, { channels: { mcp: true }, connectRoles: ["owner"] });
    expect(await options(A.guardian)).toMatchObject({
      available: false,
      hiddenReason: "policy_role_cannot_connect",
    });
    expect((await options(B.guardian)).available).toBe(true);
  });

  it("put back, the buttons show again on the next read (nothing cached)", async () => {
    await savePolicy(A, {
      connectRoles: ["owner", "admin", "finance", "front_desk", "coach", "guardian", "athlete"],
    });
    expect((await options(A.guardian)).available).toBe(true);
  });
});
