import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { community, config } from "~encore/clients";

import {
  careWorld,
  code,
  type CareWorld,
} from "../../../../../../care/safety/src/__tests__/test-world";
import { seedDslRota } from "../../../../../../care/safety/src/__tests__/dsl-rota-seed";
import type { AuthData } from "#lib/auth-data";
import { authAs, idem } from "#lib/testing";
import { resetGateCache } from "../services/gate.service";
import * as notify from "../../feed/services/notify.service";
import { resetReadinessCache } from "../actions/readiness.action";
import { acceptRules, makeReady, post, setSetting } from "../../../__tests__/test-world";

/*
 * The release gate in code (PR 874 gate item 2): an academy needs a named moderation contact and
 * at least one safeguarding lead before its community can be switched on; if either goes later,
 * posting, comments, clips and live stop with a plain reason and owners / admins are told.
 */

const operator = { ...authAs({ tenantID: null, operator: true }), secondFactor: "totp" as const };
const as = (authData: AuthData) => ({ authData });

const switchOn = (
  tenantId: string,
  layer: "tenant" | "global" = "tenant",
  value: boolean | null = true,
) =>
  config.setFlagOverride(
    {
      idempotencyKey: idem(),
      layer,
      ...(layer === "tenant" ? { tenantId } : {}),
      key: "community",
      value,
      reason: "readiness test",
    },
    { authData: operator },
  );

let C: CareWorld;

const rota = (members: { userId: string; name: string }[]) => seedDslRota(C.tenantId, members);

beforeAll(async () => {
  C = await careWorld("cmready");
  // Start with neither: no contact (the default) and nobody on the rota.
  await rota([]);
  for (const a of [C.owner, C.coach]) await acceptRules(a);
  resetReadinessCache();
  resetGateCache();
});

afterAll(async () => {
  await switchOn(C.tenantId, "tenant", null).catch(() => undefined);
});

describe("the community release gate", () => {
  it("an operator can't switch it on until the academy names both; never for every academy at once", async () => {
    await expect(switchOn(C.tenantId)).rejects.toThrow(
      /moderation contact and someone on the safeguarding lead rota/,
    );
    expect(await code(switchOn(C.tenantId, "global"))).toBe("failed_precondition");
    // Switching it off is always allowed.
    await switchOn(C.tenantId, "tenant", false);
    await switchOn(C.tenantId, "tenant", null);
  });

  it("the console sees what is missing, even while the community is off", async () => {
    await switchOn(C.tenantId, "tenant", false);
    resetGateCache();
    const r = await community.communityReadiness(as(C.owner));
    expect(r).toEqual({ ready: false, missing: ["moderationContact", "safeguardingLead"] });
    // Nothing else answers while it is off.
    expect(await code(community.communityHome(as(C.owner)))).toBe("failed_precondition");
    // A member without settings or moderation rights can't read it.
    expect(await code(community.communityReadiness(as(C.guardian)))).toBe("permission_denied");
    await switchOn(C.tenantId, "tenant", null);
    resetGateCache();
  });

  it("while either is missing, reading goes on and posting, comments and live stop with the reason", async () => {
    const home = await community.communityHome(as(C.coach));
    expect(home.paused).toEqual(["moderationContact", "safeguardingLead"]);
    expect(home.postPaths).toEqual([]);
    expect(home.canComment).toBe(false);
    await expect(post(C.coach, C.u10.path)).rejects.toThrow(/read-only until the academy names/);
    expect(
      await code(
        community.startLiveSession(
          {
            idempotencyKey: idem(),
            scopePath: C.u10.path,
            title: "Match",
            cameraExcludesConfirmed: true,
          },
          as(C.coach),
        ),
      ),
    ).toBe("failed_precondition");
    expect((await community.communityFeed({}, as(C.coach))).items).toBeDefined();
  });

  it("owners and admins are told once per academy for each gap, not each time someone opens it (S6)", async () => {
    resetReadinessCache();
    const sent = vi.spyOn(notify, "sendNotices");
    try {
      await community.communityHome(as(C.coach));
      await community.communityHome(as(C.owner));
      await community.communityHome(as(C.coach));
      const told = sent.mock.calls
        .flatMap(([n]) => n)
        .filter((n) => n.kind === "readiness_missing");
      expect(told).toHaveLength(1);
      expect(told[0]!.dedupe).toBe(`${C.tenantId}:moderationContact,safeguardingLead`);
      expect(told[0]!.data).toEqual({ missing: "moderationContact,safeguardingLead" });
    } finally {
      sent.mockRestore();
    }
  });

  it("with a contact but no lead it stays read-only; with both it opens and can be switched on", async () => {
    await setSetting(C, "community.moderationContact", "safeguarding@academy.example");
    resetReadinessCache();
    expect((await community.communityHome(as(C.coach))).paused).toEqual(["safeguardingLead"]);
    await makeReady(C);
    resetReadinessCache();
    const home = await community.communityHome(as(C.coach));
    expect(home.paused).toEqual([]);
    expect((await post(C.coach, C.u10.path, { body: "Open again" })).state).toBe("published");
    await switchOn(C.tenantId);
  });

  it("if the rota empties later, posting stops again", async () => {
    const mine = await post(C.coach, C.u10.path, { body: "Before the rota emptied" });
    await rota([]);
    resetReadinessCache();
    await expect(post(C.coach, C.u10.path)).rejects.toThrow(/safeguarding lead rota/);
    // S6: editing is posting too; deleting stays open.
    await expect(
      community.updatePost(
        { idempotencyKey: idem(), postId: mine.id, body: "Edited while paused" },
        as(C.coach),
      ),
    ).rejects.toThrow(/safeguarding lead rota/);
    await makeReady(C);
    expect((await post(C.coach, C.u10.path, { body: "Back" })).state).toBe("published");
  });

  it("a reaction waits too (S2): adding or changing one is refused, taking your own back is not", async () => {
    await acceptRules(C.guardian);
    const target = await post(C.coach, C.u10.path, { body: "React to me" });
    const react = (emoji: string | null) =>
      community.setReaction(
        { idempotencyKey: idem(), targetType: "post", targetId: target.id, emoji },
        as(C.guardian),
      );
    await react("👏"); // ready: allowed
    await rota([]);
    resetReadinessCache();
    await expect(react("👍")).rejects.toThrow(/safeguarding lead rota/);
    await expect(react(null)).resolves.toBeDefined(); // removing your own is always allowed
    await makeReady(C);
    resetReadinessCache();
    await expect(react("👏")).resolves.toBeDefined();
  });
});
