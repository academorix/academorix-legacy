import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/*
 * R1-25: the settings registry's names and homes (findings N1 to N17, W7). registry.ts is read as
 * text (importing it pulls the icon packages); the catalogue is read as JSON.
 */

const dir = import.meta.dirname;
const registry = readFileSync(`${dir}/../registry.ts`, "utf-8");
const locales = `${dir}/../../../../../../../../packages/figentra/i18n/assets/lang`;
const cat = (l: string): Record<string, string> =>
  JSON.parse(readFileSync(`${locales}/${l}.json`, "utf-8"));

const blocks = registry
  .split(/\n {4}id: "/)
  .slice(1)
  .map((b) => ({
    id: b.slice(0, b.indexOf('"')),
    group: /group: "([^"]+)"/.exec(b)?.[1],
    label: /label: "([^"]+)"/.exec(b)?.[1] ?? "",
    description: /description: "([^"]+)"/.exec(b)?.[1] ?? "",
  }));

test("one name per page: no two registry items share a label", () => {
  const seen = new Map<string, string>();
  for (const b of blocks) {
    assert.ok(!seen.has(b.label), `${b.id} and ${seen.get(b.label)} are both "${b.label}"`);
    seen.set(b.label, b.id);
  }
});

test("no ampersand and none of the retired words in a label or description", () => {
  const retired = [
    /Console and app/,
    /Staff & access/,
    /Users & access/,
    /Payer wallets/,
    /Integrations & API/,
    /\bdunning\b/i,
    /\bdigest\b/i,
  ];
  for (const b of blocks)
    for (const text of [b.label, b.description]) {
      assert.ok(!text.includes("&"), `${b.id}: "${text}"`);
      for (const r of retired) assert.ok(!r.test(text), `${b.id}: "${text}" has ${r}`);
    }
});

test("the findings' names are in force", () => {
  const label = (id: string) => blocks.find((b) => b.id === id)?.label;
  assert.equal(label("organization"), "Organization"); // N12
  assert.equal(label("users"), "Roles and permissions"); // N5
  assert.equal(label("security"), "Sign-in rules"); // N4
  assert.equal(label("branding"), "Branding"); // N3
  assert.equal(label("integrations"), "Integrations"); // N1
  assert.equal(label("wallets"), "Family wallet"); // N6
  assert.equal(label("invoicing"), "Tax and currency"); // N7
  assert.equal(label("memberships"), "Membership rules"); // N17
  assert.equal(label("member-defaults"), "What members start with"); // N17
  assert.equal(label("booking-policies"), "Booking rules"); // N14
  assert.equal(label("policies"), "Legal texts"); // N14
  assert.equal(label("general"), "Academy basics"); // N15
  assert.equal(label("languages"), "Languages offered"); // N11
});

test("legal texts sit with data and privacy (W7); the security page no longer promises SSO (O9)", () => {
  assert.equal(blocks.find((b) => b.id === "policies")?.group, "data");
  assert.ok(!/sso|passkey/i.test(blocks.find((b) => b.id === "security")?.description ?? ""));
});

test("the English catalogue titles match the registry labels, and ar and ru have every r125 key", () => {
  const en = cat("en");
  for (const b of blocks) assert.equal(en[`settings.item.${b.id}`], b.label, b.id);
  assert.equal(en["settings.item.billing"], undefined); // O8: a label with no page
  for (const l of ["ar", "ru"]) {
    const c = cat(l);
    for (const key of Object.keys(en).filter((x) => x.startsWith("console.settings.r125.")))
      assert.ok(c[key], `${l} is missing ${key}`);
  }
});
