import { MutationObserver, QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import { createFixtureOversightApi } from "../core/fixture/index";
import {
  createIntentKey,
  isCancelled,
  networkError,
  type CallOptions,
  type OversightCalls,
} from "../index";
import { oversightWriteOptions, withWriteExtras } from "../core/react/hooks";

/*
 * Idempotency per intent (apps/academorix/docs/src/internal/specs/oversight-api.md, "Wire protocol", 7.4). A form makes one
 * key when it opens and every attempt sends it; a retry after an answer that never arrived
 * replays the first attempt instead of doing it twice. A caller that passes nothing still gets
 * one fresh key per call.
 */

const key = (() => {
  let n = 0;
  return () => `intent-test-${(n += 1)}`;
})();

async function setup() {
  const api = createFixtureOversightApi({ latencyMs: 0, authorityId: "auth_nysa" });
  const head = (await api.demo!.listDemoOfficials()).find((o) => o.role === "head_of_licensing")!;
  await api.demo!.signInAs({ officialId: head.id, idempotencyKey: key() });
  const elite = (await api.listAcademies({ limit: 100 })).items.find((r) =>
    /elite/.test(r.academy.id),
  )!.academy.id;
  return { api, elite };
}

/**
 * The call goes through and the server commits, but the answer is lost on the way: the caller
 * sees a network failure. `sent` lists the key of every attempt that reached the server.
 */
function lossy(api: OversightCalls, method: string, losses: number) {
  const sent: string[] = [];
  let lost = 0;
  const wrapped = {
    ...api,
    [method]: async (input: { idempotencyKey: string }, options?: CallOptions) => {
      sent.push(input.idempotencyKey);
      const answer = await (
        api as unknown as Record<string, (i: unknown, o?: CallOptions) => Promise<unknown>>
      )[method]!(input, options);
      if (lost < losses) {
        lost += 1;
        throw networkError(new TypeError("Failed to fetch"));
      }
      return answer;
    },
  } as unknown as OversightCalls;
  return { api: wrapped, sent };
}

const NOTE = "Two coaches have no valid first aid certificate on the coach register.";
const GROUNDS = "Two coaches have no valid first aid certificate on the coach register.";

describe("intent keys", () => {
  it("createIntentKey keeps its key until renewed", () => {
    const intent = createIntentKey();
    const first = intent.key;
    expect(first.length).toBeGreaterThan(8);
    expect(intent.key).toBe(first);
    const second = intent.renew();
    expect(second).not.toBe(first);
    expect(intent.key).toBe(second);
  });

  it("a retry after a lost answer reuses the form's key and the fixture does not write twice", async () => {
    const { api, elite } = await setup();
    const intent = createIntentKey();
    const first = intent.key;
    const { api: flaky, sent } = lossy(api, "openCase", 1);
    const qc = new QueryClient();
    const form = () => new MutationObserver(qc, oversightWriteOptions(flaky, "openCase", intent));
    const input = {
      academyId: elite,
      standardKey: "people.first_aid" as const,
      origin: "requirement" as const,
      grounds: GROUNDS,
    };

    // The first press: the case is opened on the server, the answer is lost.
    const lost = await form()
      .mutate(withWriteExtras(input))
      .catch((e: unknown) => e);
    expect(lost).toMatchObject({ code: "unavailable", kind: "network" });
    expect((await api.listCases({ academyId: elite })).items).toHaveLength(1);
    // Nothing renewed the key: the intent is not done.
    expect(intent.key).toBe(first);

    // The retry sends the same key and gets the first answer back.
    const retried = await form().mutate(withWriteExtras(input));
    expect(sent).toEqual([first, first]);
    const cases = (await api.listCases({ academyId: elite })).items;
    expect(cases).toHaveLength(1);
    expect(retried.id).toBe(cases[0]!.id);
    // The success ends the intent.
    expect(intent.key).not.toBe(first);
  });

  it("without an intent every call is a new intent: a retry writes again", async () => {
    const { api, elite } = await setup();
    const { api: flaky, sent } = lossy(api, "addAcademyNote", 1);
    const qc = new QueryClient();
    const press = () =>
      new MutationObserver(qc, oversightWriteOptions(flaky, "addAcademyNote", undefined)).mutate(
        withWriteExtras({ academyId: elite, note: NOTE }),
      );
    await press().catch(() => undefined);
    await press();
    expect(new Set(sent).size).toBe(2);
    const notes = (await api.getAcademy({ academyId: elite })).activity.filter(
      (a) => a.kind === "official_note",
    );
    expect(notes).toHaveLength(2);
  });

  it("a key given as a string is used as it is and never renewed; an explicit key in the input wins", async () => {
    const { api, elite } = await setup();
    const { api: spy, sent } = lossy(api, "addAcademyNote", 0);
    const qc = new QueryClient();
    const run = (hook: string | undefined, input: object, call?: { intentKey: string }) =>
      new MutationObserver(qc, oversightWriteOptions(spy, "addAcademyNote", hook)).mutate(
        withWriteExtras({ academyId: elite, note: NOTE, ...input }, call),
      );
    await run("form-key", {});
    await run("form-key", {});
    await run("form-key", { idempotencyKey: "explicit" });
    await run("hook-key", {}, { intentKey: "call-key" });
    expect(sent).toEqual(["form-key", "form-key", "explicit", "call-key"]);
    // Four presses, three keys: "form-key" twice wrote one note, so there are three.
    const notes = (await api.getAcademy({ academyId: elite })).activity.filter(
      (a) => a.kind === "official_note",
    );
    expect(notes).toHaveLength(3);
  });

  it("mutate with a signal cancels the call, nothing is written, and the intent is kept", async () => {
    const slow = createFixtureOversightApi({ latencyMs: 300, authorityId: "auth_nysa" });
    const head = (await slow.demo!.listDemoOfficials()).find(
      (o) => o.role === "head_of_licensing",
    )!;
    await slow.demo!.signInAs({ officialId: head.id, idempotencyKey: key() });
    const elite = (await slow.listAcademies({ limit: 100 })).items.find((r) =>
      /elite/.test(r.academy.id),
    )!.academy.id;
    const intent = createIntentKey();
    const first = intent.key;
    const controller = new AbortController();
    const qc = new QueryClient();
    const pending = new MutationObserver(qc, oversightWriteOptions(slow, "addAcademyNote", intent))
      .mutate(withWriteExtras({ academyId: elite, note: NOTE }, { signal: controller.signal }))
      .catch((e: unknown) => e);
    setTimeout(() => controller.abort(), 20);
    expect(isCancelled(await pending)).toBe(true);
    const notes = (await slow.getAcademy({ academyId: elite })).activity.filter(
      (a) => a.kind === "official_note",
    );
    expect(notes).toHaveLength(0);
    expect(intent.key).toBe(first);
  });
});
