import { newPublicId } from "@academorix/db";
import { AI_NOTICE_VERSION, connectableMcpUrl } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ai, assistant, config, people } from "~encore/clients";

import {
  careWorld,
  giveFamilyConsent,
  type CareWorld,
} from "../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../platform/service-kit/auth-data";
import { envConfig } from "../../../../../platform/service-kit/env-config";
import { authAs, grant, idem, outcomeOf } from "../../../../../platform/service-kit/testing";
import { draft, letters } from "../../../../people/src/__tests__/testing";
import { oauthResources } from "../../../../../id/identity/src/modules/identity/actions/oauth/config";
import { linkReads } from "../../modules/ai_consent/functions/channels/link";
import { consentReads } from "../../modules/ai_consent/functions/consent-channels";
import { MCP_SERVER_FLAG } from "../../modules/ai_consent/functions/mcp/endpoint";
import { loopbackAllowed, resourceForHost } from "../../modules/ai_consent/functions/mcp/resource";
import { POLICY_FLAG } from "../../modules/ai_consent/functions/policy/rules";

/*
 * The connect buttons for outside assistants (ACA-2748), read on the server for the caller in the
 * session's academy (rule 10): every gate hides every button (`ai.oauth`, `ai.mcp.server`, the
 * academy's AI policy, the person's own scopes: a minor athlete, a role with no AI, a staff member
 * while the staff side is off), the buttons point only at the MCP address and never carry a key,
 * and one academy's flags or policy never change another academy's answer.
 *
 * ACA-3103 (child data, release gate): one `it` per person, so a failure names who was offered
 * what. A minor athlete, an athlete whose age the session's academy can't tell (fail closed,
 * ACA-4051's rule), medical staff and the DSL get `available: false` and `hosts: []`, no chat
 * button either; an adult athlete gets the buttons; staff only while the staff side is on. The
 * consent screen, the grant, the scopes identity's OAuth server asks for and the chat link start
 * refuse the same people when called directly. Another member's grant is not_found, and one
 * academy's people never change another academy's answer. Encore test: run by the assistant
 * suite on a fresh database, not by the builder.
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
});

// --- ACA-3103: who is offered nothing, one person per test ---------------------------------------

/** What a person who may not connect gets: no button, no chat, the one neutral reason. */
const NONE = {
  available: false,
  hiddenReason: "nothing_to_share",
  mcpUrl: null,
  hosts: [],
  chats: [],
} as const;

/**
 * An athlete with their own login in one academy, on the server's own record (people): under 18
 * they keep the draft's guardian, an adult has none. The login holds the athlete role, as iam
 * gives an athlete's own login.
 */
async function athleteLogin(w: CareWorld, age: number): Promise<AuthData> {
  const minor = age < 18;
  const made = await people.createAthlete(
    draft(null, {
      athlete: {
        firstName: minor ? "Teen" : "Grown",
        lastName: `Connect${letters()}`,
        dateOfBirth: `${new Date().getUTCFullYear() - age}-01-01`,
        gender: "male",
      },
      ...(minor ? {} : { guardians: [] }),
    }) as never,
    { authData: w.owner },
  );
  const userID = newPublicId("user");
  await people.linkAthleteLogin(
    { athleteId: made.athlete.id, userId: userID },
    { authData: w.owner },
  );
  return authAs({ tenantID: w.tenantId, userID, grants: [grant("athlete", w.rootPath)] });
}

/**
 * An athlete-role login with no athlete record linked in the session's academy: its age can't be
 * read there, so the minors rule must fail closed (minor), never "no record, so an adult".
 */
const unknownAgeLogin = (w: CareWorld): AuthData =>
  authAs({
    tenantID: w.tenantId,
    userID: newPublicId("user"),
    grants: [grant("athlete", w.rootPath)],
  });

/** The academy owner's staff switch (the owner's own call). */
const setStaffSwitch = (w: CareWorld, on: boolean) =>
  assistant.setConnectorStaffSwitch({ idempotencyKey: idem(), on }, { authData: w.owner });

/** Give this environment a bot and a number and open the academy's chat ceiling (in-process). */
const openChats = () => {
  vi.spyOn(consentReads, "aiOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "flagOn").mockResolvedValue(true);
  vi.spyOn(consentReads, "stillMember").mockResolvedValue(true);
  vi.spyOn(linkReads, "chatStartConfig").mockReturnValue({
    telegramBot: "AcademorixTestBot",
    whatsappNumber: "971500000001",
  });
};

/** The area scopes identity's OAuth server would be told are in force for this person now. */
const inForceNow = async (who: AuthData) =>
  (await assistant.connectorScopesNow({ authData: who })).scopes;

/** A direct Allow on the consent screen (an area grant), its refusal code or the grant. */
const allowDirectly = (who: AuthData, clientId = "aca3103-app") =>
  assistant.createConnectorGrant(
    {
      idempotencyKey: idem(),
      clientId,
      clientName: "Claude",
      scopes: ["family.read"],
      catalogue: "area",
    },
    { authData: who },
  );

/** The consent screen itself (what the OAuth consent screen offers). */
const consentScreen = (who: AuthData) =>
  assistant.connectorConsent({ client: "claude", catalogue: "area" }, { authData: who });

describe("ACA-3103: no connect button for whom AI is not", () => {
  let minorA: AuthData;
  let adultA: AuthData;
  let unknownA: AuthData;

  beforeAll(async () => {
    minorA = await athleteLogin(A, 16);
    adultA = await athleteLogin(A, 30);
    unknownA = unknownAgeLogin(A);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("an athlete under 18 on their record sees none", async () => {
    expect(await options(minorA)).toEqual(NONE);
  });

  it("the care world's teen (16 on their record) sees none", async () => {
    expect(await options(A.teen)).toEqual(NONE);
  });

  it("an athlete whose age the academy can't tell sees none (fail closed)", async () => {
    expect(await options(unknownA)).toEqual(NONE);
  });

  it("medical staff see none", async () => {
    expect(await options(A.medic)).toEqual(NONE);
  });

  it("the DSL sees none", async () => {
    expect(await options(A.dsl)).toEqual(NONE);
  });

  it("an adult athlete sees the buttons", async () => {
    const o = await options(adultA);
    expect(o.available).toBe(true);
    expect(o.hiddenReason).toBeNull();
    expect(o.hosts.map((h) => h.host)).toEqual(["claude", "chatgpt", "cursor", "codex"]);
  });

  it("a minor, an unknown age, medical staff and the DSL get no chat button either", async () => {
    openChats();
    for (const who of [minorA, unknownA, A.teen, A.medic, A.dsl])
      expect((await options(who)).chats).toEqual([]);
    // The same open ceiling shows the guardian a chat button, so the check above is not vacuous.
    expect((await options(A.guardian)).chats.length).toBeGreaterThan(0);
  });

  it("staff with AI see the buttons only while the staff side is on", async () => {
    await flag(A, "ai.connectors.staff", true);
    try {
      expect(await options(A.coach)).toEqual(NONE);
      await setStaffSwitch(A, true);
      expect(await options(A.coach)).toMatchObject({ available: true, hiddenReason: null });
      // The staff side never opens it for the roles with no AI.
      expect(await options(A.medic)).toEqual(NONE);
      expect(await options(A.dsl)).toEqual(NONE);
      await setStaffSwitch(A, false);
      expect(await options(A.coach)).toEqual(NONE);
    } finally {
      await flag(A, "ai.connectors.staff", null);
    }
    expect(await options(A.coach)).toEqual(NONE);
  });
});

describe("ACA-3103: the grant refuses them when called directly", () => {
  let minorA: AuthData;
  let unknownA: AuthData;

  beforeAll(async () => {
    minorA = await athleteLogin(A, 15);
    unknownA = unknownAgeLogin(A);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("an athlete under 18: consent screen and Allow are not_found, nothing is in force", async () => {
    expect(await outcomeOf(consentScreen(minorA))).toBe("assistant_not_found");
    expect(await outcomeOf(allowDirectly(minorA))).toBe("assistant_not_found");
    expect(await inForceNow(minorA)).toEqual([]);
  });

  it("an athlete whose age the academy can't tell: refused the same way", async () => {
    expect(await outcomeOf(consentScreen(unknownA))).toBe("assistant_not_found");
    expect(await outcomeOf(allowDirectly(unknownA))).toBe("assistant_not_found");
    expect(await inForceNow(unknownA)).toEqual([]);
  });

  it("medical staff: refused the same way", async () => {
    expect(await outcomeOf(consentScreen(A.medic))).toBe("assistant_not_found");
    expect(await outcomeOf(allowDirectly(A.medic))).toBe("assistant_not_found");
    expect(await inForceNow(A.medic)).toEqual([]);
  });

  it("the DSL: refused the same way", async () => {
    expect(await outcomeOf(consentScreen(A.dsl))).toBe("assistant_not_found");
    expect(await outcomeOf(allowDirectly(A.dsl))).toBe("assistant_not_found");
    expect(await inForceNow(A.dsl)).toEqual([]);
  });

  it("an athlete under 18 or of unknown age can't start a chat link, even with the chat open", async () => {
    openChats();
    for (const who of [minorA, unknownA])
      expect(
        await outcomeOf(assistant.startChannelLink({ channel: "telegram" }, { authData: who })),
      ).toBe("assistant_channel_person_ai_off");
  });
});

describe("ACA-3103: another member, another academy", () => {
  it("another member's grant is not_found to them; another academy never sees it", async () => {
    // Where OAuth is on the pasted token is retired, so the grant is made with it off here only.
    await flag(A, "ai.oauth", false);
    try {
      const g = await allowDirectly(A.guardian, "aca3103-isolated");
      const id = g.grant.id;
      for (const who of [A.otherGuardian, B.guardian, A.teen])
        expect(await outcomeOf(assistant.revokeConnectorGrant({ id }, { authData: who }))).toBe(
          "assistant_not_found",
        );
      for (const who of [A.otherGuardian, B.guardian])
        expect(
          (await assistant.connectorGrants({ authData: who })).grants.map((x) => x.id),
        ).not.toContain(id);
      // The member's own revoke still works (cleanup, and proof the id was real).
      expect(
        (await assistant.revokeConnectorGrant({ id }, { authData: A.guardian })).grant.id,
      ).toBe(id);
    } finally {
      await flag(A, "ai.oauth", true);
    }
  });

  it("an athlete's age is read in the session's academy only: A's adult in B is unknown there", async () => {
    const adultA = await athleteLogin(A, 31);
    expect((await options(adultA)).available).toBe(true);
    // Same login, academy B in the session: B has no record of them, so the rule fails closed.
    const inB = authAs({
      tenantID: B.tenantId,
      userID: adultA.userID ?? newPublicId("user"),
      grants: [grant("athlete", B.rootPath)],
    });
    expect(await options(inB)).toEqual(NONE);
    expect(await inForceNow(inB)).toEqual([]);
  });

  it("academy B's answer never depends on academy A's people", async () => {
    // B's teen has no record linked in B (only A's teen was given one): unknown age there.
    expect(await options(B.teen)).toEqual(NONE);
    expect(await options(B.medic)).toEqual(NONE);
    expect(await options(B.dsl)).toEqual(NONE);
    expect((await options(B.guardian)).available).toBe(true);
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
