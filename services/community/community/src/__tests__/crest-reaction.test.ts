import { CREST_REACTION } from "@academorix/domain";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config, tenancy } from "~encore/clients";

import { code } from "../../../../care/safety/src/__tests__/test-world";
import type { AuthData } from "../../../../platform/service-kit/auth-data";
import type { TenantThemeInputWire } from "../../../../platform/service-kit/contracts/tenancy";
import { authAs, idem } from "../../../../platform/service-kit/testing";
import {
  academyLogoForTests,
  hideFileForTests,
} from "../../../../platform/files/src/modules/files/actions/test-fixtures";
import { communityWorld, post, type CommunityWorld } from "./test-world";

/*
 * The academy's crest as a reaction in the Community (L4, ACA-1840), through the real endpoints and
 * the real files service: off by default (`comms.crestReaction`: the endpoint refuses and `:crest:`
 * can't be added), the crest is the academy's own uploaded brand logo signed from the private
 * bucket, and it resolves only for the academy's own community — the tenant always comes from the
 * session, so another academy's member never gets this academy's crest, not even by naming its
 * file. Tenancy's theme read is the one stand-in: each academy's saved theme names the logo the
 * test uploaded for it (saving a theme needs the branding add-on, which is tenancy's own test).
 */

let W: CommunityWorld;
let B: CommunityWorld;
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

const read = (who: AuthData) => community.communityCrestReaction(as(who));
const react = (who: AuthData, postId: string, emoji: string | null) =>
  community.setReaction(
    { idempotencyKey: idem(), targetType: "post", targetId: postId, emoji },
    as(who),
  );

let logoW: { id: string; objectKey: string };
let logoB: { id: string; objectKey: string };

beforeAll(async () => {
  W = await communityWorld("cmcresta");
  B = await communityWorld("cmcrestb");
  logoW = await academyLogoForTests(W);
  logoB = await academyLogoForTests(B);
});

afterEach(() => vi.restoreAllMocks());

afterAll(async () => {
  await academyFlag(W.tenantId, null);
  await academyFlag(B.tenantId, null);
});

describe("off by default", () => {
  it("the endpoint refuses and the crest can't be added, even with a crest set", async () => {
    themes({ [W.tenantId]: logoW.id });
    expect(await code(read(W.owner))).toBe("failed_precondition");
    expect(await code(read(W.guardian))).toBe("failed_precondition");
    const p = await post(W.headCoach, W.u10.path);
    expect(await code(react(W.guardian, p.id, CREST_REACTION))).toBe("failed_precondition");
    // Emoji reactions work as before.
    expect((await react(W.guardian, p.id, "👏")).reactions).toEqual([
      { emoji: "👏", count: 1, mine: true },
    ]);
  });
});

describe("with the flag on for the academy", () => {
  beforeAll(async () => {
    await academyFlag(W.tenantId, true);
    await academyFlag(B.tenantId, true);
  });

  it("every member reads the academy's crest: its own logo, signed, never a public address", async () => {
    const summaries = themes({ [W.tenantId]: logoW.id });
    for (const who of [W.owner, W.guardian, W.teen, W.headCoach]) {
      const v = await read(who);
      expect(v).toMatchObject({ surface: "community", token: CREST_REACTION, available: true });
      expect(v.crest?.fileId).toBe(logoW.id);
      expect(v.crest?.url).toBeTruthy();
      expect(v.crest?.url).not.toContain("brand-assets");
      expect(Date.parse(v.crest?.expiresAt ?? "")).toBeGreaterThan(Date.now());
    }
    // Tenancy is only ever asked about the caller's own academy.
    for (const [req] of summaries.mock.calls) expect(req.ids).toEqual([W.tenantId]);
  });

  it("a member reacts with the crest; the summary carries the token, and it can be taken back", async () => {
    themes({ [W.tenantId]: logoW.id });
    const p = await post(W.headCoach, W.u10.path);
    expect((await react(W.guardian, p.id, CREST_REACTION)).reactions).toEqual([
      { emoji: CREST_REACTION, count: 1, mine: true },
    ]);
    const both = await react(W.teen, p.id, ` ${CREST_REACTION} `);
    expect(both.reactions).toEqual([{ emoji: CREST_REACTION, count: 2, mine: true }]);
    // A second reaction replaces the crest; null takes it away.
    const replaced = (await react(W.guardian, p.id, "🔥")).reactions;
    expect(replaced).toHaveLength(2);
    expect(replaced).toEqual(
      expect.arrayContaining([
        { emoji: CREST_REACTION, count: 1, mine: false },
        { emoji: "🔥", count: 1, mine: true },
      ]),
    );
    expect((await react(W.teen, p.id, null)).reactions).toEqual([
      { emoji: "🔥", count: 1, mine: false },
    ]);
  });

  it("an academy without an uploaded logo has no crest to react with", async () => {
    themes({ [W.tenantId]: null });
    expect(await read(W.guardian)).toEqual({
      surface: "community",
      token: CREST_REACTION,
      available: false,
      crest: null,
    });
    const p = await post(W.headCoach, W.u10.path);
    expect(await code(react(W.guardian, p.id, CREST_REACTION))).toBe("failed_precondition");
  });

  it("an outside (https) logo is never handed out as the crest", async () => {
    themes({ [W.tenantId]: "https://cdn.example.test/logo.png" });
    expect(await read(W.guardian)).toMatchObject({ available: false, crest: null });
  });

  it("a logo still scanning, without its small copy, or taken down is no crest", async () => {
    for (const f of [
      await academyLogoForTests(W, { status: "scanning" }),
      await academyLogoForTests(W, { variants: [] }),
    ]) {
      themes({ [W.tenantId]: f.id });
      expect((await read(W.guardian)).available).toBe(false);
      vi.restoreAllMocks();
    }
    const hidden = await academyLogoForTests(W);
    await hideFileForTests(W, hidden.id);
    themes({ [W.tenantId]: hidden.id });
    expect((await read(W.guardian)).available).toBe(false);
  });

  it("each community sees only its own academy's crest (tenant from the session)", async () => {
    themes({ [W.tenantId]: logoW.id, [B.tenantId]: logoB.id });
    expect((await read(W.guardian)).crest?.fileId).toBe(logoW.id);
    expect((await read(B.guardian)).crest?.fileId).toBe(logoB.id);
  });

  it("a theme naming another academy's logo never resolves: files signs only the caller's own", async () => {
    // B's theme pointing at W's file (a forged or stale ref): files refuses it for B's members.
    themes({ [B.tenantId]: logoW.id });
    expect(await read(B.guardian)).toMatchObject({ available: false, crest: null });
    const p = await post(B.headCoach, B.u10.path);
    expect(await code(react(B.guardian, p.id, CREST_REACTION))).toBe("failed_precondition");
  });

  it("the flag off again: no new crest reactions, but one can still be taken back", async () => {
    themes({ [W.tenantId]: logoW.id });
    const p = await post(W.headCoach, W.u10.path);
    await react(W.guardian, p.id, CREST_REACTION);
    await academyFlag(W.tenantId, false);
    try {
      expect(await code(read(W.guardian))).toBe("failed_precondition");
      expect(await code(react(W.teen, p.id, CREST_REACTION))).toBe("failed_precondition");
      expect((await react(W.guardian, p.id, null)).reactions).toEqual([]);
    } finally {
      await academyFlag(W.tenantId, true);
    }
  });

  it("text dressed as a token is still refused as before", async () => {
    themes({ [W.tenantId]: logoW.id });
    const p = await post(W.headCoach, W.u10.path);
    for (const emoji of [":Crest:", ":crest", "crest", ":sponsor:"])
      expect(await code(react(W.guardian, p.id, emoji))).toBe("invalid_argument");
  });
});
