import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  isApiError,
  OVERSIGHT_METHOD_DOMAINS,
  OVERSIGHT_WRITES,
  type MapAcademyRow,
} from "../index";

/*
 * "Ask for a location" (design canvas, board CcMapExplore), in the style of contract.test.ts:
 * written against `OversightApi`, run for both sample authorities. An academy with no branch
 * location is not on the map though it is in every count; an official who plans licences asks it
 * to add one. The demo records who asked and when.
 */

const AUTHORITIES = ["auth_nysa", "auth_cryso"] as const;
const key = (() => {
  let n = 0;
  return () => `locationask-test-${(n += 1)}`;
})();

async function make(authorityId: string, role = "head_of_licensing") {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId });
  const official = (await api.demo!.listDemoOfficials()).find((o) => o.role === role);
  if (!official) throw new Error(`no sample official with role ${role}`);
  await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
  return api;
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
};

/** Every named academy of the sample world, as the map's rows. */
async function rows(api: Awaited<ReturnType<typeof make>>): Promise<MapAcademyRow[]> {
  const view = await api.getMapAcademies();
  const out: MapAcademyRow[] = [];
  for (const area of view.areas) {
    const page = await api.listMapAreaAcademies({ areaId: area.areaId, limit: 100 });
    out.push(...page.items);
  }
  return out;
}

describe.each(AUTHORITIES)("ask for a location (%s)", (authorityId) => {
  it("lists its call in the registry", () => {
    expect(OVERSIGHT_METHOD_DOMAINS.askForLocation).toBe("map");
    expect(OVERSIGHT_WRITES).toContain("askForLocation");
  });

  it("offers it only for an academy that is not on the map", async () => {
    const api = await make(authorityId);
    const all = await rows(api);
    const off = all.filter((r) => !r.onMap);
    expect(off.length).toBeGreaterThan(0);
    for (const r of all) expect(r.canAskForLocation).toBe(!r.onMap);
    expect(off.every((r) => r.locationAsk === undefined)).toBe(true);
  });

  it("records who asked and when, once, and the row says so", async () => {
    const api = await make(authorityId);
    const target = (await rows(api)).find((r) => !r.onMap)!;
    const ask = await api.askForLocation({ academyId: target.academy.id, idempotencyKey: key() });
    expect(ask).toMatchObject({ academy: { id: target.academy.id }, on: "2026-11-14" });
    const after = (await rows(api)).find((r) => r.academy.id === target.academy.id)!;
    expect(after.locationAsk).toEqual({ on: "2026-11-14", by: ask.by });
    expect(after.canAskForLocation).toBe(false);
    const again = await failure(() =>
      api.askForLocation({ academyId: target.academy.id, idempotencyKey: key() }),
    );
    expect(isApiError(again, "failed_precondition")).toBe(true);
    expect((again as { reason?: string }).reason).toBe("already_asked");
  });

  it("replays the same key without a second ask", async () => {
    const api = await make(authorityId);
    const target = (await rows(api)).find((r) => !r.onMap)!;
    const k = key();
    const a = await api.askForLocation({ academyId: target.academy.id, idempotencyKey: k });
    const b = await api.askForLocation({ academyId: target.academy.id, idempotencyKey: k });
    expect(b).toEqual(a);
  });

  it("refuses an academy that is on the map, and one that does not exist", async () => {
    const api = await make(authorityId);
    const onMap = (await rows(api)).find((r) => r.onMap)!;
    const refused = await failure(() =>
      api.askForLocation({ academyId: onMap.academy.id, idempotencyKey: key() }),
    );
    expect(isApiError(refused, "failed_precondition")).toBe(true);
    expect((refused as { reason?: string }).reason).toBe("already_on_map");
    const missing = await failure(() =>
      api.askForLocation({ academyId: "aca_nope", idempotencyKey: key() }),
    );
    expect(isApiError(missing, "not_found")).toBe(true);
  });

  it("is for a role that plans licences", async () => {
    const api = await make(authorityId, "chairman");
    const all = await rows(api);
    expect(all.every((r) => !r.canAskForLocation)).toBe(true);
    const target = all.find((r) => !r.onMap)!;
    const error = await failure(() =>
      api.askForLocation({ academyId: target.academy.id, idempotencyKey: key() }),
    );
    expect(isApiError(error, "permission_denied")).toBe(true);
  });

  it("is cleared by the reset", async () => {
    const api = await make(authorityId);
    const target = (await rows(api)).find((r) => !r.onMap)!;
    await api.askForLocation({ academyId: target.academy.id, idempotencyKey: key() });
    await api.demo!.resetDemoData({ idempotencyKey: key() });
    const official = (await api.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    )!;
    await api.demo!.signInAs({ officialId: official.id, idempotencyKey: key() });
    const after = (await rows(api)).find((r) => r.academy.id === target.academy.id)!;
    expect(after.locationAsk).toBeUndefined();
    expect(after.canAskForLocation).toBe(true);
  });
});
