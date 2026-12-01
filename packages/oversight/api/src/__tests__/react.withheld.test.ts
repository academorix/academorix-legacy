import { dehydrate, MutationObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import type { OversightCalls } from "../contracts/api";
import {
  createWithheld,
  deliverWithheld,
  isWithheldCall,
  settleWithheld,
  WITHHELD_CALLS,
} from "../core/withheld";
import { createFixtureOversightApi } from "../core/fixture/index";
import {
  oversightWithheldWriteOptions,
  oversightWriteOptions,
  withWriteExtras,
} from "../core/react/hooks";

/*
 * A write whose answer holds a named record, a secret or a signed link never sits in the mutation
 * cache (AGENTS.md rule 7b). The helper is pure and the hook options run without React, so the
 * cache is inspected the way a devtools panel or a dehydrate would see it.
 */

const SECRET = "ak_live_s3cr3t_value_shown_once";
const NAME = "Named Record Holder";

/** A stand-in api: the two answers a screen must show once and then lose. */
const api = {
  createApiKey: async () => ({ key: { id: "key_1", prefix: "ak_7f3a" }, secret: SECRET }),
  openRequestView: async () => ({ requestId: "req_1", subject: NAME }),
  failing: async () => {
    throw new Error("nope");
  },
} as unknown as OversightCalls;

const input = (extra: object = {}) => withWriteExtras({ idempotencyKey: "k", ...extra });

describe("which calls withhold their answer", () => {
  it("lists only calls that exist on the contract", () => {
    const real = createFixtureOversightApi({ latencyMs: 0 }) as unknown as Record<string, unknown>;
    for (const name of WITHHELD_CALLS) expect(typeof real[name], name).toBe("function");
  });

  it("covers the named record, the secrets, the signed links and the sign-in handles", () => {
    for (const name of [
      "openRequestView",
      "openEvidenceDocument",
      "createApiKey",
      "rotateApiKey",
      "createUpload",
      "createDownload",
      "createPreview",
      "createExportDownload",
      "acceptInvitation",
      "beginPasskeyRegistration",
      "beginPasskeyAuthentication",
      "beginStepUp",
      "beginSignIn",
    ])
      expect(isWithheldCall(name), name).toBe(true);
  });

  it("leaves ordinary writes alone", () => {
    for (const name of ["createRequest", "decideEvidence", "revokeApiKey", "signOut"])
      expect(isWithheldCall(name), name).toBe(false);
  });
});

describe("the park", () => {
  it("holds an answer under its input and gives the caller nothing back to cache", async () => {
    const parked = createWithheld<{ secret: string }>();
    const call = input();
    const seen: string[] = [];
    const run = parked.withhold(
      async () => ({ secret: SECRET }),
      (a) => seen.push(a.secret),
    );
    expect(await run(call)).toBeUndefined();
    expect(parked.peek(call)?.secret).toBe(SECRET);
    expect(seen).toEqual([SECRET]);
    parked.release(call);
    expect(parked.peek(call)).toBeUndefined();
  });

  it("parks nothing when the call fails", async () => {
    const parked = createWithheld<string>();
    const call = input();
    await expect(
      parked.withhold(async () => {
        throw new Error("no");
      })(call),
    ).rejects.toThrow("no");
    expect(parked.peek(call)).toBeUndefined();
  });

  it("keeps two quick calls apart even when they share one input", async () => {
    const parked = createWithheld<number>();
    let n = 0;
    const run = parked.withhold(async () => ++n);
    const shared = { idempotencyKey: "k" };
    const a = withWriteExtras(shared);
    const b = withWriteExtras(shared);
    await Promise.all([run(a), run(b)]);
    expect([parked.peek(a), parked.peek(b)].sort()).toEqual([1, 2]);
  });
});

describe("the mutation cache", () => {
  async function runThroughCache(method: "createApiKey" | "openRequestView") {
    const qc = new QueryClient();
    const parked = createWithheld<unknown>();
    const options = oversightWithheldWriteOptions(api, method, undefined, parked as never);
    const observer = new MutationObserver(qc, options as never);
    const call = input();
    await observer.mutate(call as never);
    return { qc, parked, call, options };
  }

  it("holds no secret and no named record after the call settles", async () => {
    for (const method of ["createApiKey", "openRequestView"] as const) {
      const { qc, parked, call } = await runThroughCache(method);
      const all = qc.getMutationCache().getAll();
      expect(all).toHaveLength(1);
      expect(all[0]!.state.data).toBeUndefined();
      expect(all[0]!.state.status).toBe("success");
      const dump = JSON.stringify(dehydrate(qc, { shouldDehydrateMutation: () => true }));
      expect(dump).not.toContain(SECRET);
      expect(dump).not.toContain(NAME);
      // The screen still has it, in the park, for its callbacks and promise.
      expect(parked.peek(call)).toBeDefined();
    }
  });

  it("keeps the mutation for no time once nothing observes it", async () => {
    const { qc, options } = await runThroughCache("createApiKey");
    expect(options.gcTime).toBe(0);
    expect(qc.getMutationCache().getAll()[0]!.options.gcTime).toBe(0);
  });

  it("is what an ordinary write is not: it keeps its answer for the default time", async () => {
    const qc = new QueryClient();
    const options = oversightWriteOptions(api, "createApiKey" as never, undefined);
    const observer = new MutationObserver(qc, options as never);
    await observer.mutate(input() as never);
    expect(qc.getMutationCache().getAll()[0]!.state.data).toBeDefined();
  });
});

describe("what the screen receives", () => {
  it("gives mutate's callbacks the real answer and forgets it once settled", async () => {
    const parked = createWithheld<{ secret: string }>();
    const call = input();
    await parked.withhold(async () => ({ secret: SECRET }))(call);
    const got: unknown[] = [];
    const callbacks = deliverWithheld(parked, call, {
      onSuccess: (data: { secret: string }) => got.push(["success", data.secret]),
      onSettled: (data: { secret: string } | undefined) => got.push(["settled", data?.secret]),
    });
    const fire = callbacks as unknown as {
      onSuccess: (...a: unknown[]) => void;
      onSettled: (...a: unknown[]) => void;
    };
    fire.onSuccess(undefined, call, undefined);
    expect(parked.peek(call)).toBeDefined();
    fire.onSettled(undefined, null, call, undefined);
    expect(got).toEqual([
      ["success", SECRET],
      ["settled", SECRET],
    ]);
    expect(parked.peek(call)).toBeUndefined();
  });

  it("gives mutateAsync the real answer, runs the callbacks and releases the park", async () => {
    const parked = createWithheld<{ secret: string }>();
    const call = input();
    const events: string[] = [];
    const answer = await settleWithheld(
      parked,
      call,
      parked.withhold(async () => ({ secret: SECRET }))(call),
      {
        onSuccess: (d: { secret: string }) => events.push(`success:${d.secret}`),
        onSettled: () => events.push("settled"),
      },
    );
    expect(answer.secret).toBe(SECRET);
    expect(events).toEqual([`success:${SECRET}`, "settled"]);
    expect(parked.peek(call)).toBeUndefined();
  });

  it("rejects with the failure, runs onError and leaves nothing parked", async () => {
    const parked = createWithheld<string>();
    const call = input();
    const events: string[] = [];
    await expect(
      settleWithheld(
        parked,
        call,
        parked.withhold(async () => {
          throw new Error("boom");
        })(call),
        {
          onError: (e: unknown) => events.push(`error:${(e as Error).message}`),
          onSettled: () => events.push("settled"),
        },
      ),
    ).rejects.toThrow("boom");
    expect(events).toEqual(["error:boom", "settled"]);
    expect(parked.peek(call)).toBeUndefined();
  });
});
