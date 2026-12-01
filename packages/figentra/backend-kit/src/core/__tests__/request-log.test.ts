import { describe, expect, it } from "vitest";

import { requestLog, type RequestLogFields } from "../request-log";

const recorder = () => {
  const calls: RequestLogFields[] = [];
  const log = {
    with: (f: RequestLogFields) => {
      calls.push(f);
      return "child";
    },
  };
  return { calls, log };
};

describe("requestLog", () => {
  it("stamps service, tenant and active scope from auth", () => {
    const { calls, log } = recorder();
    expect(
      requestLog(log, "documents", { tenantID: "ten_1", activeScopePath: "root.branch_a" }),
    ).toBe("child");
    expect(calls).toEqual([
      { service: "documents", tenantID: "ten_1", activeScopePath: "root.branch_a" },
    ]);
  });

  it("logs nulls without auth (a system job)", () => {
    const { calls, log } = recorder();
    requestLog(log, "documents", undefined);
    expect(calls).toEqual([{ service: "documents", tenantID: null, activeScopePath: null }]);
  });
});
