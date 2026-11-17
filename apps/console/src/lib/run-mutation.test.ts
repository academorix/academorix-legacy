import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runMutationWith, type MutationDeps } from "./run-mutation-core";

/* Plan F23: the console's one write helper, with a fake toast helper and error reader. */

type Call = [string, unknown];

const setup = (kind: "message" | "reload" | "generic") => {
  const calls: Call[] = [];
  const remembered: unknown[] = [];
  const deps: MutationDeps<string> = {
    notifier: {
      success: (m) => calls.push(["success", m]),
      danger: (m) => calls.push(["danger", m]),
      apiError: (e) => calls.push(["apiError", e]),
    },
    describe: (e) =>
      kind === "message"
        ? { kind, message: String((e as Error).message), code: "invalid_argument" }
        : kind === "reload"
          ? { kind, key: "reload", code: "aborted" }
          : { kind, key: "generic" },
    remember: (e) => remembered.push(e),
  };
  const t = (key: string, values?: Readonly<Record<string, string | number>>) =>
    values ? `${key}:${JSON.stringify(values)}` : key;
  return { calls, remembered, deps, t };
};

describe("runMutationWith", () => {
  it("toasts the success message and returns the value", async () => {
    const { calls, deps, t } = setup("generic");
    const r = await runMutationWith(deps, t, async () => 42, { success: "saved" });
    assert.deepEqual(r, { ok: true, value: 42 });
    assert.deepEqual(calls, [["success", "saved"]]);
  });

  it("passes the values to the message", async () => {
    const { calls, deps, t } = setup("generic");
    await runMutationWith(deps, t, async () => 1, { success: "saved", params: { n: 3 } });
    assert.deepEqual(calls, [["success", 'saved:{"n":3}']]);
  });

  it("never throws: a failure resolves ok false and keeps the field errors", async () => {
    const { calls, remembered, deps, t } = setup("message");
    const error = new Error("Enter a name.");
    const r = await runMutationWith(deps, t, () => Promise.reject(error), { success: "saved" });
    assert.deepEqual(r, { ok: false, error });
    assert.deepEqual(remembered, [error]);
    assert.deepEqual(calls, [["apiError", error]]);
  });

  it("offers the reload through the shared error toast when the record changed", async () => {
    const { calls, deps, t } = setup("reload");
    const error = new Error("version");
    await runMutationWith(deps, t, () => Promise.reject(error), {
      success: "saved",
      failure: "failed",
    });
    assert.deepEqual(calls, [["apiError", error]]);
  });

  it("uses the failure key for an error that is not an API answer", async () => {
    const { calls, deps, t } = setup("generic");
    await runMutationWith(deps, t, () => Promise.reject(new TypeError("Failed to fetch")), {
      success: "saved",
      failure: "failed",
    });
    assert.deepEqual(calls, [["danger", "failed"]]);
  });

  it("falls back to the shared error toast when no failure key is given", async () => {
    const { calls, deps, t } = setup("generic");
    const error = new TypeError("Failed to fetch");
    await runMutationWith(deps, t, () => Promise.reject(error), { success: "saved" });
    assert.deepEqual(calls, [["apiError", error]]);
  });
});
