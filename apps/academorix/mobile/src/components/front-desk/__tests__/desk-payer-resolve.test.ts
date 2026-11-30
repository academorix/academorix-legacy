import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import type { Id } from "@academorix/domain";
import { describe, expect, it } from "vitest";

import { resolveDeskPayer, routeParam, type PayerRow } from "../desk-payer-resolve";

const u = (s: string) => s as Id<"user">;
const rows: PayerRow[] = [
  { userId: u("usr_1"), name: "Huda Rahman" },
  { userId: u("usr_2"), name: "Omar Said" },
];
const loaded = { data: rows, isError: false };
const loading = { data: undefined, isError: false };
const failed = { data: undefined, isError: true };

describe("resolveDeskPayer (M17)", () => {
  it("a route payer found in the server's list is selected with the server's name", () => {
    expect(resolveDeskPayer({ routePayerId: "usr_2", picked: undefined, lookup: loaded })).toEqual({
      state: "selected",
      payer: { id: "usr_2", name: "Omar Said" },
      from: "route",
    });
  });

  it("stays selected on a later render (same inputs, same payer)", () => {
    const a = resolveDeskPayer({ routePayerId: "usr_1", picked: undefined, lookup: loaded });
    const b = resolveDeskPayer({ routePayerId: "usr_1", picked: undefined, lookup: loaded });
    expect(b).toEqual(a);
  });

  it("while the list loads, the state is loading, not an empty picker", () => {
    expect(
      resolveDeskPayer({ routePayerId: "usr_1", picked: undefined, lookup: loading }).state,
    ).toBe("loading");
  });

  it("a route payer the list does not hold yields an explicit notice, never silence", () => {
    expect(resolveDeskPayer({ routePayerId: "usr_9", picked: undefined, lookup: loaded })).toEqual({
      state: "notice",
      reason: "not-listed",
    });
  });

  it("a failed lookup yields an explicit notice", () => {
    expect(resolveDeskPayer({ routePayerId: "usr_1", picked: undefined, lookup: failed })).toEqual({
      state: "notice",
      reason: "lookup-failed",
    });
  });

  it("a payer picked on the screen wins over the route", () => {
    const pick = { id: u("usr_2"), name: "Omar Said" };
    expect(resolveDeskPayer({ routePayerId: "usr_1", picked: pick, lookup: loaded })).toEqual({
      state: "selected",
      payer: pick,
      from: "pick",
    });
    // even before the route lookup has answered
    expect(resolveDeskPayer({ routePayerId: "usr_1", picked: pick, lookup: loading }).state).toBe(
      "selected",
    );
  });

  it("Change payer (a cleared pick) shows the picker and does not bring the route back", () => {
    expect(resolveDeskPayer({ routePayerId: "usr_1", picked: null, lookup: loaded })).toEqual({
      state: "picker",
    });
    expect(resolveDeskPayer({ routePayerId: "usr_9", picked: null, lookup: loaded })).toEqual({
      state: "picker",
    });
  });

  it("no route payer and no pick is the plain picker", () => {
    expect(
      resolveDeskPayer({ routePayerId: undefined, picked: undefined, lookup: loaded }),
    ).toEqual({ state: "picker" });
  });
});

describe("routeParam", () => {
  it("takes the first value, trims, and treats empty as absent", () => {
    expect(routeParam("usr_1")).toBe("usr_1");
    expect(routeParam(["usr_1", "usr_2"])).toBe("usr_1");
    expect(routeParam("  ")).toBeUndefined();
    expect(routeParam([])).toBeUndefined();
    expect(routeParam(undefined)).toBeUndefined();
  });
});

describe("the walk-in hand-off names the same params the payment screen reads", () => {
  const root = resolve(__dirname, "..", "..", "..", "..");
  const match = readFileSync(
    resolve(root, "src", "components", "front-desk", "desk-walk-in-match.tsx"),
    "utf8",
  );
  const payment = readFileSync(
    resolve(root, "src", "src", "app", "staff", "(desk)", "payment.tsx"),
    "utf8",
  );

  it("passes payerUserId and the name for the server's search", () => {
    expect(match).toMatch(/payerUserId: m\.payerUserId as string/);
    expect(match).toMatch(/name: m\.name/);
  });

  it("the payment screen reads both params and resolves through the model", () => {
    expect(payment).toMatch(/useLocalSearchParams<\{[^>]*payerUserId\?: string \| string\[\]/s);
    expect(payment).toMatch(/routeParam\(params\.payerUserId\)/);
    expect(payment).toMatch(/routeParam\(params\.name\)/);
    expect(payment).toMatch(/resolveDeskPayer\(/);
    expect(payment).toMatch(/desk\.payment\.payerNotice/);
  });
});
