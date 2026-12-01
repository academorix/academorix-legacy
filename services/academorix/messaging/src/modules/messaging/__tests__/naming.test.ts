import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { config, messaging, tenancy } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";

/*
 * The academy's naming rules (L5, ACA-1841) on a new chat group or channel, through the real
 * endpoints: `startGroup` with `userIds` takes a chat-group prefix, `startGroup` with `teamId` and
 * `sendBroadcast` take a channel prefix. Off by default (`tenancy.namingRules`): a prefix is
 * refused and a subject without one is kept as typed. On: an offered prefix goes in front, never
 * twice; one the academy doesn't offer for that kind is refused; no prefix keeps the subject as
 * staff typed it (the override).
 */

let w: CareWorld;
const as = (authData: AuthData) => ({ authData });

const operator: AuthData = {
  ...authAs({ tenantID: null, name: "Platform Operator", operator: true }),
  secondFactor: "totp",
};
const academyFlag = (tenantId: string, value: boolean | null) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer: "tenant",
      tenantId,
      key: "tenancy.namingRules",
      value,
      reason: "naming rules test",
    },
    { authData: operator },
  );

const chatGroup = (subject: string, namePrefix?: string | null) =>
  messaging.startGroup(
    {
      idempotencyKey: idem(),
      subject,
      userIds: [w.headCoach.userID],
      body: "Hello",
      ...(namePrefix !== undefined ? { namePrefix } : {}),
    },
    as(w.owner),
  );

const teamChannel = (subject: string, namePrefix?: string | null) =>
  messaging.startGroup(
    {
      idempotencyKey: idem(),
      subject,
      teamId: w.u10.id,
      body: "Hello",
      ...(namePrefix !== undefined ? { namePrefix } : {}),
    },
    as(w.owner),
  );

const announcement = (subject: string, namePrefix?: string | null) =>
  messaging.sendBroadcast(
    {
      idempotencyKey: idem(),
      subject,
      teamId: w.u10.id,
      body: "Hello",
      ...(namePrefix !== undefined ? { namePrefix } : {}),
    },
    as(w.owner),
  );

beforeAll(async () => {
  w = await careWorld("msgnaming");
});

afterAll(async () => {
  await academyFlag(w.tenantId, null);
});

describe("off by default", () => {
  it("a prefix is refused on every create", async () => {
    expect(await code(chatGroup("Kit", "Parents-"))).toBe("failed_precondition");
    expect(await code(teamChannel("Training", "News-"))).toBe("failed_precondition");
    expect(await code(announcement("Fixtures", "News-"))).toBe("failed_precondition");
  });

  it("a caller who may not create learns nothing of the rules: refused for the permission, not as 'off'", async () => {
    expect(
      await code(
        messaging.sendBroadcast(
          {
            idempotencyKey: idem(),
            subject: "Fixtures",
            teamId: w.u10.id,
            body: "Hello",
            namePrefix: "News-",
          },
          as(w.guardian),
        ),
      ),
    ).toBe("permission_denied");
    expect(
      await code(
        messaging.startGroup(
          {
            idempotencyKey: idem(),
            subject: "Kit",
            userIds: [w.headCoach.userID],
            body: "Hello",
            namePrefix: "Parents-",
          },
          as(w.guardian),
        ),
      ),
    ).toBe("permission_denied");
  });

  it("without a prefix the subject is kept as typed", async () => {
    expect((await chatGroup("Kit")).subject).toBe("Kit");
    expect((await teamChannel("Training", null)).subject).toBe("Training");
    expect((await announcement("Fixtures", "")).subject).toBe("Fixtures");
  });
});

describe("with the flag on and the academy's rules set", () => {
  beforeAll(async () => {
    await academyFlag(w.tenantId, true);
    await tenancy.updateNamingRules(
      { idempotencyKey: idem(), team: [], group: ["Parents-"], channel: ["News-", "Team "] },
      as(w.owner),
    );
  });

  it("a chat group takes an offered chat-group prefix", async () => {
    expect((await chatGroup("Kit day", "Parents-")).subject).toBe("Parents-Kit day");
  });

  it("a team conversation and an announcement take an offered channel prefix", async () => {
    expect((await teamChannel("Training", "News-")).subject).toBe("News-Training");
    expect((await announcement("Fixtures", "Team ")).subject).toBe("Team Fixtures");
  });

  it("never twice: a subject that already carries the prefix is kept", async () => {
    expect((await chatGroup("Parents-Kit", "Parents-")).subject).toBe("Parents-Kit");
    expect((await announcement("news-Fixtures", "News-")).subject).toBe("news-Fixtures");
  });

  it("the staff override is kept: no prefix keeps the subject exactly as typed", async () => {
    expect((await chatGroup("Coaches only")).subject).toBe("Coaches only");
    expect((await announcement("Weekend")).subject).toBe("Weekend");
  });

  it("a prefix the academy doesn't offer for that kind is refused", async () => {
    expect(await code(chatGroup("Kit", "News-"))).toBe("invalid_argument");
    expect(await code(teamChannel("Training", "Parents-"))).toBe("invalid_argument");
    expect(await code(announcement("Fixtures", "GK-"))).toBe("invalid_argument");
  });
});
