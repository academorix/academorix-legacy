import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Money never animates (AGENTS.md rule 3; ui.md "Numbers"): CountUp takes a whole number only. This scans
 * app/ and components/ and fails if a CountUp is given a formatMoney() / money() result or an
 * amountMinor field.
 */

const ROOT = join(__dirname, "..", "..", "..", "..");
const MONEY = /\b(formatMoney|money|formatAmount|formatPrice)\s*\(|\bamountMinor\b/;

/** The text of every `<CountUp ... />` element in a source file. */
function countUpElements(source: string): string[] {
  return [...source.matchAll(/<CountUp\b[\s\S]*?\/>/g)].map((m) => m[0]);
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith(".tsx")) out.push(p);
  }
  return out;
}

describe("CountUp never receives money", () => {
  it("the scanner sees a money value", () => {
    const bad = `<CountUp value={formatMoney(invoice.total)} className="text-4xl" />`;
    const good = `<CountUp value={sessions.length} />`;
    expect(countUpElements(bad).some((e) => MONEY.test(e))).toBe(true);
    expect(countUpElements(good).some((e) => MONEY.test(e))).toBe(false);
    expect(
      countUpElements(`<CountUp value={a.amountMinor / 100} />`).some((e) => MONEY.test(e)),
    ).toBe(true);
  });

  it("no screen or component passes an amount to CountUp", () => {
    const offenders: string[] = [];
    for (const dir of ["src/app", "src/components"]) {
      for (const file of walk(join(ROOT, dir))) {
        for (const el of countUpElements(readFileSync(file, "utf8"))) {
          if (MONEY.test(el)) offenders.push(`${relative(ROOT, file)}: ${el.slice(0, 80)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
