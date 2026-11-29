import { describe, expect, it, vi } from "vitest";

import { refusalCode, stepUpFetch } from "../step-up";

const refusal = (code: string, status = 403) =>
  new Response(
    JSON.stringify({
      code: "permission_denied",
      message: "confirm your second factor",
      details: { fields: [{ field: "code", message: code }] },
    }),
    { status, headers: { "content-type": "application/json" } },
  );
const ok = () => new Response(JSON.stringify({ done: true }), { status: 200 });

describe("stepUpFetch", () => {
  const init = {
    method: "PUT",
    headers: { "idempotency-key": "key-1", "content-type": "application/json" },
    body: JSON.stringify({ key: "earlyAccess", value: true, reason: "Pilot preview" }),
  };

  it("passes everything through without the option, and any answer that is not a step-up refusal", async () => {
    const inner = vi.fn(async () => refusal("operator_step_up_required"));
    expect((await stepUpFetch(inner, undefined)("/x", init)).status).toBe(403);
    const confirm = vi.fn(async () => true);
    for (const res of [ok(), refusal("support_not_found", 404), refusal("missing_permission")]) {
      const f = stepUpFetch(async () => res, { confirm });
      expect(await f("/x", init)).toBe(res);
    }
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks once, then sends the same request again: same URL, body and Idempotency-Key", async () => {
    const calls: [string, RequestInit | undefined][] = [];
    const answers = [refusal("operator_step_up_required"), ok()];
    const inner = vi.fn(async (url: string, i?: RequestInit) => {
      calls.push([url, i]);
      return answers.shift()!;
    });
    const confirm = vi.fn(async () => true);
    const res = await stepUpFetch(inner, { confirm })("/support/operator/flags", init);
    expect(res.status).toBe(200);
    expect(confirm).toHaveBeenCalledExactlyOnceWith("step_up");
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(new Headers(calls[1]![1]!.headers).get("idempotency-key")).toBe("key-1");
  });

  it("gives the refusal back, still readable, when the person closes the dialog", async () => {
    const inner = vi.fn(async () => refusal("operator_step_up_required"));
    const res = await stepUpFetch(inner, { confirm: async () => false })("/x", init);
    expect(inner).toHaveBeenCalledTimes(1);
    expect(res.status).toBe(403);
    expect((await res.json()).details.fields[0].message).toBe("operator_step_up_required");
  });

  it("retries once only: a second refusal goes back to the caller", async () => {
    const inner = vi.fn(async () => refusal("operator_step_up_required"));
    const confirm = vi.fn(async () => true);
    const res = await stepUpFetch(inner, { confirm })("/x", init);
    expect(res.status).toBe(403);
    expect(inner).toHaveBeenCalledTimes(2);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("requests refused while the dialog is open share one confirmation", async () => {
    let release!: (v: boolean) => void;
    const confirm = vi.fn(() => new Promise<boolean>((r) => (release = r)));
    const seen = new Map<string, number>();
    const inner = async (url: string) => {
      const n = (seen.get(url) ?? 0) + 1;
      seen.set(url, n);
      return n === 1 ? refusal("operator_step_up_required") : ok();
    };
    const f = stepUpFetch(inner, { confirm });
    const both = Promise.all([f("/a", init), f("/b", init)]);
    await vi.waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 5));
    release(true);
    expect((await both).map((r) => r.status)).toEqual([200, 200]);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("a locked operator session asks too (as `locked`); an expired one only reports", async () => {
    const answers = [refusal("operator_session_locked"), ok()];
    const confirm = vi.fn(async () => true);
    const onExpired = vi.fn();
    const f = stepUpFetch(async () => answers.shift()!, { confirm, onExpired });
    expect((await f("/x", { method: "GET" })).status).toBe(200);
    expect(confirm).toHaveBeenCalledExactlyOnceWith("locked");

    const g = stepUpFetch(async () => refusal("operator_session_expired"), { confirm, onExpired });
    expect((await g("/x", { method: "GET" })).status).toBe(403);
    expect(onExpired).toHaveBeenCalledTimes(1);
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("a confirm that throws is a no", async () => {
    const inner = vi.fn(async () => refusal("operator_step_up_required"));
    const res = await stepUpFetch(inner, {
      confirm: async () => {
        throw new Error("dialog failed");
      },
    })("/x", init);
    expect(res.status).toBe(403);
    expect(inner).toHaveBeenCalledTimes(1);
  });

  it("refusalCode reads only a 403's stable code and leaves the body unread", async () => {
    const res = refusal("operator_step_up_required");
    expect(await refusalCode(res)).toBe("operator_step_up_required");
    expect(res.bodyUsed).toBe(false);
    expect(await refusalCode(ok())).toBeUndefined();
    expect(await refusalCode(new Response("not json", { status: 403 }))).toBeUndefined();
  });
});
