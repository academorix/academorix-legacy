import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

import { describe, expect, it } from "vitest";

import { FAMILY_ORDER_ENDPOINTS_AVAILABLE, familyOrderLines } from "../family-orders";

// HIGH RISK money (verdict M12): a family screen never calls the staff order endpoints and no family
// request carries a payer id (AGENTS.md rule 10). Source test, so a new import fails here.

const ROOT = join(__dirname, "..", "..", "..", "..");
const STAFF_DIRS = [
  join("src", "app", "staff"),
  join("src", "components", "staff"),
  join("src", "components", "front-desk"),
];
const ADMIN_ORDER_HOOKS =
  /\b(useCreateOrder|useOrderQuote|useAdminOrders|useTransitionOrders|useAdminPayers|useAdminProducts)\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts")) out.push(p);
  }
  return out;
}

/** The code of a file without its comments (the explanations may name what they forbid). */
function code(file: string): string {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const familyFiles = [
  ...walk(join(ROOT, "src", "app")),
  ...walk(join(ROOT, "src", "components")),
].filter((f) => !STAFF_DIRS.some((d) => relative(ROOT, f).startsWith(d + sep)));

describe("family orders never use the staff order endpoints", () => {
  it("scans the family sources", () => {
    expect(familyFiles.length).toBeGreaterThan(100);
    expect(familyFiles.some((f) => f.endsWith(join("src", "app", "shop", "checkout.tsx")))).toBe(
      true,
    );
  });

  it("no family screen or component imports a staff order hook", () => {
    const offenders = familyFiles.filter((f) => ADMIN_ORDER_HOOKS.test(code(f)));
    expect(offenders.map((f) => relative(ROOT, f))).toEqual([]);
  });

  it("no shop or order source sends a payer id", () => {
    const shop = familyFiles.filter((f) => {
      const r = relative(ROOT, f);
      return (
        r.startsWith(join("src", "components", "shop") + sep) ||
        r.startsWith(join("src", "app", "shop") + sep) ||
        r.startsWith(join("src", "app", "orders") + sep)
      );
    });
    expect(shop.length).toBeGreaterThan(10);
    const offenders = shop.filter((f) => /\bpayerUserId\b/.test(code(f)));
    expect(offenders.map((f) => relative(ROOT, f))).toEqual([]);
  });

  it("a family request line is ids and a quantity: no payer, no price, no free-form line", () => {
    const lines = familyOrderLines([
      { productId: "prd_1", variant: "M", athleteId: null, quantity: 2 },
    ]);
    expect(lines).toEqual([{ productId: "prd_1", variant: "M", athleteId: null, quantity: 2 }]);
    expect(Object.keys(lines?.[0] ?? {}).sort()).toEqual([
      "athleteId",
      "productId",
      "quantity",
      "variant",
    ]);
    expect(familyOrderLines([])).toBeNull();
  });

  it("check-out places nothing until the server has the family endpoints", () => {
    expect(FAMILY_ORDER_ENDPOINTS_AVAILABLE).toBe(false);
    const route = code(join(ROOT, "src", "src", "app", "shop", "checkout.tsx"));
    expect(route).toContain("ShopUnavailable");
    expect(route).not.toMatch(/mutateAsync|useCreateOrder|useOrderQuote/);
  });
});
