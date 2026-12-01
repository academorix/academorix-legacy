import { describe, expect, it } from "vitest";

import {
  buildEndpointRegistry,
  createDefineEndpoint,
  defineEndpoint,
  encoreApiOptions,
  validateEndpoint,
} from "../endpoint";

const returnLoan = defineEndpoint(
  {
    method: "PUT",
    path: "/equipment/loans/:id/return",
    resource: "loans",
    invalidates: ["loans"],
    idempotent: true,
    permission: "equipment.loans.manage",
    audit: "loan.returned",
    tool: { expose: true, risk: "low" },
  },
  async (req: { id: string }) => ({ id: req.id, status: "returned" }),
);

const markOverdue = defineEndpoint(
  { expose: false, resource: "loans", invalidates: ["loans"] },
  async () => 3,
);

describe("defineEndpoint", () => {
  it("runs the handler with the service context and its options", async () => {
    const define = createDefineEndpoint(() => ({ auth: { userID: "usr_1" } }));
    const whoAmI = define({ method: "GET", path: "/me" }, async (_req: undefined, ctx) => ({
      user: ctx.auth.userID,
      path: ctx.options.path,
    }));
    await expect(whoAmI.run()).resolves.toEqual({ user: "usr_1", path: "/me" });
    await expect(returnLoan.run({ id: "lon_1" })).resolves.toEqual({
      id: "lon_1",
      status: "returned",
    });
    await expect(markOverdue.run()).resolves.toBe(3);
  });

  it("freezes its options", () => {
    expect(Object.isFrozen(returnLoan.options)).toBe(true);
  });
});

describe("encoreApiOptions", () => {
  it("applies Encore defaults to an exposed endpoint", () => {
    expect(encoreApiOptions(returnLoan.options)).toEqual({
      expose: true,
      auth: true,
      method: "PUT",
      path: "/equipment/loans/:id/return",
    });
  });

  it("keeps an internal endpoint to expose: false", () => {
    expect(encoreApiOptions(markOverdue.options)).toEqual({ expose: false });
  });
});

describe("validateEndpoint", () => {
  it("accepts the worked examples", () => {
    expect(validateEndpoint("equipment.returnLoan", returnLoan.options)).toEqual([]);
    expect(validateEndpoint("equipment.markOverdue", markOverdue.options)).toEqual([]);
  });

  it("requires idempotency, permission and audit on a write", () => {
    expect(validateEndpoint("x.create", { method: "POST", path: "/x" })).toEqual([
      "x.create: a write must be idempotent",
      "x.create: a write needs a permission",
      "x.create: a write needs an audit action",
    ]);
  });

  it("rejects a missing route, a non-literal option and a special-category tool", () => {
    expect(validateEndpoint("x.a", { method: "GET" })).toEqual([
      "x.a: an exposed endpoint needs method and path",
    ]);
    expect(validateEndpoint("x.b", { method: "GET", path: "x" })).toEqual([
      "x.b: path must start with /",
    ]);
    expect(
      validateEndpoint("x.c", {
        method: "GET",
        path: "/c",
        resource: (() => "c") as unknown as string,
      }),
    ).toEqual(["x.c: options must be plain literals (no functions, dates or undefined values)"]);
    expect(
      validateEndpoint("x.d", {
        method: "GET",
        path: "/d",
        specialCategory: true,
        permission: "d.read",
        tool: { expose: true, risk: "low" },
      }),
    ).toEqual(["x.d: a special-category endpoint can't be an AI/MCP tool"]);
  });
});

describe("buildEndpointRegistry", () => {
  it("lists endpoints by service.export, sorted, with defaults and ignores other exports", () => {
    const registry = buildEndpointRegistry({
      equipment: { returnLoan, markOverdue, helper: () => 1 },
    });
    expect(Object.keys(registry)).toEqual(["equipment.markOverdue", "equipment.returnLoan"]);
    expect(registry["equipment.markOverdue"]).toEqual({
      expose: false,
      auth: true,
      resource: "loans",
      invalidates: ["loans"],
    });
    expect(JSON.stringify(registry["equipment.returnLoan"])).toBe(
      JSON.stringify({
        expose: true,
        auth: true,
        method: "PUT",
        path: "/equipment/loans/:id/return",
        resource: "loans",
        invalidates: ["loans"],
        idempotent: true,
        permission: "equipment.loans.manage",
        audit: "loan.returned",
        tool: { expose: true, risk: "low" },
      }),
    );
  });

  it("throws on invalid endpoints and duplicate routes", () => {
    expect(() =>
      buildEndpointRegistry({
        a: { returnLoan },
        b: { again: returnLoan, bad: defineEndpoint({}, async () => 1) },
      }),
    ).toThrow(
      /b\.again: PUT \/equipment\/loans\/:id\/return is already a\.returnLoan[\s\S]*b\.bad: an exposed endpoint needs method and path/,
    );
  });
});
