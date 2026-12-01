import { CREST_REACTION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { config, messaging, tenancy } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../../../platform/service-kit/auth-data";
import type { TenantThemeInputWire } from "../../../../../../platform/service-kit/contracts/tenancy";
import { authAs, idem } from "../../../../../../platform/service-kit/testing";
import { academyLogoForTests } from "../../../../../../platform/files/src/modules/files/actions/test-fixtures";

/*
 * The academy's crest as a reaction under a message (L4, ACA-1840), through the real endpoints and
 * the real files service: off by default (`comms.crestReaction`), the crest is the academy's own
 * uploaded brand logo signed from the private bucket, and it resolves only for the caller's own
 * academy (tenant from the session). Tenancy's theme read is the one stand-in: each academy's
 * saved theme names the logo the test uploaded for it.
 */

let W: CareWorld;
let B: CareWorld;
let messageId = "";
let messageB = "";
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
      key: "comms.crestReaction",
      value,
      reason: "crest reaction test",
    },
    { authData: operator },
  );

const theme = (light: string | null): TenantThemeInputWire => ({
  logo: { light, dark: null },
  favicon: null,
  primary: null,
  accent: null,
  radius: "md",
  fontId: null,
  defaultMode: "system",
  allowUserMode: true,
});

/** Each academy's saved theme names `logos[tenantId]` as its logo (tenancy's answer otherwise). */
function themes(logos: Record<string, string | null>) {
  const real = tenancy.tenantSummaries;
  return vi.spyOn(tenancy, "tenantSummaries").mockImplementation(async (req, opts) => {
    const out = await real(req, opts);
    return {
      tenants: out.tenants.map((t) =>
        t.id in logos ? { ...t, theme: theme(logos[t.id] ?? null) } : t,
      ),
    };
  });
}

const read = (who: AuthData) => messaging.messagingCrestReaction(as(who));
const react = (who: AuthData, id: string, emoji: string, on: boolean) =>
  messaging.reactToMessage({ idempotencyKey: idem(), messageId: id, emoji, on }, as(who));

async function firstMessage(w: CareWorld): Promise<string> {
  const t = await messaging.startThread(
    { idempotencyKey: idem(), subject: "Kit", userIds: [w.headCoach.userID], body: "Which size?" },
    as(w.guardian),
  );
  const first = t.messages[0];
  if (!first) throw new Error("the thread has no first message");
  return first.id;
}

let logoW = "";
let logoB = "";

beforeAll(async () => {
  W = await careWorld("msgcresta");
  B = await careWorld("msgcrestb");
  messageId = await firstMessage(W);
  messageB = await firstMessage(B);
  logoW = (await academyLogoForTests(W)).id;
  logoB = (await academyLogoForTests(B)).id;
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await academyFlag(W.tenantId, null);
  await academyFlag(B.tenantId, null);
});

describe("off by default", () => {
  it("the endpoint refuses and the crest can't be added, even with a crest set", async () => {
    themes({ [W.tenantId]: logoW });
    expect(await code(read(W.guardian))).toBe("failed_precondition");
    expect(await code(react(W.headCoach, messageId, CREST_REACTION, true))).toBe(
      "failed_precondition",
    );
    // Taking a crest back never needs the flag (nothing to remove here: a no-op).
    expect((await react(W.headCoach, messageId, CREST_REACTION, false)).reactions).toEqual([]);
  });
});

describe("with the flag on for the academy", () => {
  beforeAll(async () => {
    await academyFlag(W.tenantId, true);
    await academyFlag(B.tenantId, true);
  });

  it("a thread member reads the academy's crest: its own logo, signed, never public", async () => {
    const summaries = themes({ [W.tenantId]: logoW });
    for (const who of [W.guardian, W.headCoach]) {
      const v = await read(who);
      expect(v).toMatchObject({ surface: "messaging", token: CREST_REACTION, available: true });
      expect(v.crest?.fileId).toBe(logoW);
      expect(v.crest?.url).not.toContain("brand-assets");
    }
    for (const [req] of summaries.mock.calls) expect(req.ids).toEqual([W.tenantId]);
  });

  it("a member reacts with the crest next to an emoji, and takes it back", async () => {
    themes({ [W.tenantId]: logoW });
    await react(W.headCoach, messageId, "👍", true);
    const r = await react(W.headCoach, messageId, CREST_REACTION, true);
    expect(r.reactions.map((x) => [x.emoji, x.count, x.mine])).toEqual(
      expect.arrayContaining([
        ["👍", 1, true],
        [CREST_REACTION, 1, true],
      ]),
    );
    const off = await react(W.headCoach, messageId, CREST_REACTION, false);
    expect(off.reactions.map((x) => x.emoji)).toEqual(["👍"]);
    await react(W.headCoach, messageId, "👍", false);
  });

  it("an academy without an uploaded logo has no crest to react with", async () => {
    themes({ [W.tenantId]: null });
    expect(await read(W.guardian)).toMatchObject({ available: false, crest: null });
    expect(await code(react(W.guardian, messageId, CREST_REACTION, true))).toBe(
      "failed_precondition",
    );
  });

  it("each academy sees only its own crest; another academy's logo never resolves", async () => {
    themes({ [W.tenantId]: logoW, [B.tenantId]: logoB });
    expect((await read(W.guardian)).crest?.fileId).toBe(logoW);
    expect((await read(B.guardian)).crest?.fileId).toBe(logoB);
    vi.restoreAllMocks();
    // B's theme pointing at W's file: files signs only the caller's own academy's logo.
    themes({ [B.tenantId]: logoW });
    expect(await read(B.guardian)).toMatchObject({ available: false, crest: null });
    expect(await code(react(B.guardian, messageB, CREST_REACTION, true))).toBe(
      "failed_precondition",
    );
  });

  it("text dressed as a token is still refused as before", async () => {
    themes({ [W.tenantId]: logoW });
    for (const emoji of [":Crest:", ":crest", ":sponsor:"])
      expect(await code(react(W.guardian, messageId, emoji, true))).toBe("invalid_argument");
  });
});
