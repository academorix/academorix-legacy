import { defaultFlags, FLAG_CATALOGUE, MODULE_SERVER_GATES } from "@academorix/api";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * ACA-1495: the gates of use and money by space, read from the source (pure, runs without Encore). Every exposed
 * endpoint of space-money.ts checks, in this order and before any transaction or replay: the flag
 * (`requireSpaceMoneyOn`), the money gate (`payments`, ACA-2235), then a manager (`requireSpaceManager`). The flag is
 * off in every environment, takes an operator's tenant override only, and the file is listed under the `payments` row
 * of the module gates (packages/academorix/cli/src/core/scripts/check/module-gates.script.mjs).
 */

const source = readFileSync(join(__dirname, "../modules/venues/functions/space-money.ts"), "utf8");

/** Each `export const <name> = api(` block of the file, up to the next top-level declaration. */
function endpoints(): { name: string; exposed: boolean; body: string }[] {
  const lines = source.split("\n");
  const out: { name: string; exposed: boolean; body: string }[] = [];
  lines.forEach((line, i) => {
    const m = /^export const (\w+) = api\(/.exec(line);
    const name = m?.[1];
    if (name === undefined) return;
    let end = lines.length;
    for (let j = i + 1; j < lines.length; j += 1)
      if (
        /^(export |const |let |function |async function |interface |type )/.test(lines[j] ?? "")
      ) {
        end = j;
        break;
      }
    const body = lines.slice(i, end).join("\n");
    out.push({ name, exposed: /expose:\s*true/.test(body.slice(0, body.indexOf("}") + 1)), body });
  });
  return out;
}

describe("space money gates (source)", () => {
  const list = endpoints();

  it("declares the eight endpoints, all exposed and authenticated", () => {
    expect(list.map((e) => e.name).sort()).toEqual(
      [
        "approvePriceChange",
        "dismissPriceSuggestion",
        "priceSuggestions",
        "proposePriceChange",
        "rejectPriceChange",
        "runPriceSuggestions",
        "spaceUse",
        "withdrawPriceChange",
      ].sort(),
    );
    for (const e of list) {
      expect(e.exposed, e.name).toBe(true);
      expect(e.body, e.name).toMatch(/auth:\s*true/);
    }
  });

  it("every endpoint checks the flag, then the money gate, then a manager, before any read, replay or write", () => {
    for (const e of list) {
      const at = (needle: string) => e.body.indexOf(needle);
      const flag = at("await requireSpaceMoneyOn(a);");
      const money = at('await moneyGate.requireModule("payments", a.tenantID);');
      const manager = at("requireSpaceManager(a)");
      const firstWork = Math.min(
        ...["withTenant(", "idempotent(", "loadCtx("].map((n) => at(n)).filter((n) => n >= 0),
      );
      expect(at("tenantCaller()"), e.name).toBeGreaterThan(0);
      expect(flag, e.name).toBeGreaterThan(at("tenantCaller()"));
      expect(money, e.name).toBeGreaterThan(flag);
      expect(manager, e.name).toBeGreaterThan(money);
      expect(firstWork, e.name).toBeGreaterThan(manager);
    }
  });

  it("propose, approve and reject refuse a support session before the replay; approve and reject check the proposer", () => {
    for (const name of ["proposePriceChange", "approvePriceChange", "rejectPriceChange"]) {
      const e = list.find((x) => x.name === name);
      expect(e?.body.indexOf("refuseSupportSession(a);"), name).toBeLessThan(
        e?.body.indexOf("idempotent(") ?? 0,
      );
    }
    for (const name of ["approvePriceChange", "rejectPriceChange"])
      expect(list.find((x) => x.name === name)?.body, name).toContain("deciderProblem(actor");
    // Every move on a suggestion needs a person (no API key, no system job), checked before the replay.
    for (const name of [
      "proposePriceChange",
      "approvePriceChange",
      "rejectPriceChange",
      "withdrawPriceChange",
      "dismissPriceSuggestion",
    ]) {
      const body = list.find((x) => x.name === name)?.body ?? "";
      const person = body.indexOf("refuseNonPerson(a);");
      expect(person, name).toBeGreaterThan(body.indexOf("requireSpaceManager(a)"));
      expect(person, name).toBeLessThan(body.indexOf("idempotent("));
    }
    // The approval names the proposed price, or it is refused (tampering).
    expect(list.find((x) => x.name === "approvePriceChange")?.body).toContain(
      "proposedMinor !== req.priceMinor",
    );
  });

  it("no request carries a tenant, a scope or a current price", () => {
    for (const field of ["tenantId", "tenantID:", "scopePath:", "currentMinor:"]) {
      const requests = source
        .split("\n")
        .filter((l) => /^export interface \w+Request/.test(l))
        .map((l) => l.split(" ")[2] ?? "");
      for (const r of requests) {
        const start = source.indexOf(`export interface ${r}`);
        const body = source.slice(start, source.indexOf("}", start));
        expect(body.includes(field), `${r} has ${field}`).toBe(false);
      }
    }
  });

  it("the flag is off in every environment, operator-overridable per academy only, and the file is money-gated", () => {
    const envs: Parameters<typeof defaultFlags>[0][] = ["development", "staging", "production"];
    for (const env of envs) expect(defaultFlags(env)["facilities.spaceMoney"], env).toBe(false);
    const def = FLAG_CATALOGUE["facilities.spaceMoney"];
    expect(def.kind).toBe("capability");
    expect(def.tenantOverridable).toBe(true);
    expect(def.userOverridable).toBe(false);
    const row = MODULE_SERVER_GATES.payments;
    expect(row.gate).toBe("server");
    expect("paths" in row ? row.paths : []).toContain(
      "venue/facilities/src/modules/venues/functions/space-money.ts",
    );
  });
});
