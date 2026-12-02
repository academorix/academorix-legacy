import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import { endpointKey, invalidationKeys } from "../../endpoint-registry";
import { endpointSpecs } from "../../generated/query-keys";
import { MEDIADAY_ROUTES } from "../../http/routes-mediaday";
import { mediadayKeys } from "../mediaday";

/*
 * ACA-867: the Media day portrait hooks are generated over the four portrait endpoints. Every key
 * sits under the "mediaday" root, a write adds its idempotency key and refreshes that root, and the
 * HTTP route of each contract method calls the matching Encore endpoint with what the screen sent.
 */

const E = endpointSpecs.mediaday;
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("generated mediaday hooks", () => {
  it("has exactly the four portrait endpoints, all under the mediaday root", () => {
    expect(Object.keys(E).sort()).toEqual([
      "cancelPortrait",
      "portrait",
      "portraits",
      "requestPortrait",
    ]);
    for (const spec of Object.values(E)) expect(endpointKey(spec, {})[0]).toBe("mediaday");
  });

  it("the list is paged by cursor and each read has its own key", () => {
    expect(E.portraits).toMatchObject({ method: "GET", paginated: "cursor" });
    expect(E.portraits.params).toEqual(["athleteId", "cursor", "limit", "status"]);
    expect(mediadayKeys.portrait("mdp_1")).toEqual(endpointKey(E.portrait, { id: "mdp_1" }));
    expect(JSON.stringify(mediadayKeys.portraits({}))).not.toBe(
      JSON.stringify(mediadayKeys.portrait("mdp_1")),
    );
    expect(mediadayKeys.portraits({})[0]).toBe(mediadayKeys.all[0]);
  });

  it("a request and a cancel carry an idempotency key and refresh the whole mediaday root", () => {
    for (const write of [E.requestPortrait, E.cancelPortrait]) {
      expect(write).toMatchObject({ method: "POST", idempotent: true });
      expect(invalidationKeys(write)).toEqual([["mediaday"]]);
    }
  });

  it("screens get the four hooks from the generated file, with no hand-written query or mutation", () => {
    const gen = read("../../generated/hooks/mediaday.ts");
    for (const name of [
      "usePortraits",
      "useInfinitePortraits",
      "usePortrait",
      "useRequestPortraitMutation",
      "useCancelPortraitMutation",
    ])
      expect(gen).toContain(`export const ${name} =`);
    const hand = read("../mediaday.tsx");
    expect(hand).not.toMatch(/useQuery\(|useMutation\(/);
    expect(hand).toContain("useRequestPortraitMutation as useRequestPortrait");
    expect(hand).toContain("useCancelPortraitMutation as useCancelPortrait");
  });
});

describe("mediaday HTTP routes", () => {
  const fake = () => {
    const mediaday = {
      listPortraits: vi.fn(async () => ({ items: [], nextCursor: null })),
      getPortrait: vi.fn(async () => ({ id: "mdp_1" })),
      requestPortrait: vi.fn(async (_input: { kitFileIds: string[] }) => ({ id: "mdp_1" })),
      cancelPortrait: vi.fn(async () => ({ id: "mdp_1" })),
    };
    // The routes only touch `enc.mediaday`; the rest of the context is not read.
    return { mediaday, ctx: { enc: { mediaday } } as never };
  };

  it("maps each contract method to its endpoint on the mediaday service", () => {
    expect(Object.keys(MEDIADAY_ROUTES).sort()).toEqual([
      "cancelPortrait",
      "portrait",
      "portraits",
      "requestPortrait",
    ]);
    for (const route of Object.values(MEDIADAY_ROUTES)) expect(route.service).toBe("mediaday");
  });

  it("list passes its filters and no tenant or scope", async () => {
    const { mediaday, ctx } = fake();
    await MEDIADAY_ROUTES.portraits!.impl(ctx)({ status: "queued", limit: 25 });
    expect(mediaday.listPortraits).toHaveBeenCalledWith({
      athleteId: undefined,
      status: "queued",
      cursor: undefined,
      limit: 25,
    });
    await MEDIADAY_ROUTES.portraits!.impl(ctx)();
    expect(mediaday.listPortraits).toHaveBeenLastCalledWith({
      athleteId: undefined,
      status: undefined,
      cursor: undefined,
      limit: undefined,
    });
  });

  it("one job is read by its id", async () => {
    const { mediaday, ctx } = fake();
    await MEDIADAY_ROUTES.portrait!.impl(ctx)("mdp_1" as never);
    expect(mediaday.getPortrait).toHaveBeenCalledWith("mdp_1");
  });

  it("a request sends the athlete, the reference photo, a copy of the kit list and the key", async () => {
    const { mediaday, ctx } = fake();
    const kit = ["fil_2", "fil_3"] as never[];
    await MEDIADAY_ROUTES.requestPortrait!.impl(ctx)({
      idempotencyKey: "key-1",
      athleteId: "ath_1" as never,
      referenceFileId: "fil_1" as never,
      kitFileIds: kit,
    });
    const sent = mediaday.requestPortrait.mock.calls[0]![0];
    expect(mediaday.requestPortrait).toHaveBeenCalledWith({
      idempotencyKey: "key-1",
      athleteId: "ath_1",
      referenceFileId: "fil_1",
      kitFileIds: ["fil_2", "fil_3"],
    });
    expect(sent.kitFileIds).not.toBe(kit);
  });

  it("a cancel names the job in the path and sends the key as the header", async () => {
    const { mediaday, ctx } = fake();
    await MEDIADAY_ROUTES.cancelPortrait!.impl(ctx)({
      id: "mdp_1" as never,
      idempotencyKey: "key-2",
    });
    expect(mediaday.cancelPortrait).toHaveBeenCalledWith("mdp_1", { idempotencyKey: "key-2" });
  });
});
