/*
 * Register athlete against the RegisterAthlete board (ACA-2646): the "When you finish" aside says
 * what the last press does, from what is entered so far, and the drawer's head reads
 * "<name> · draft saved 10:14" once the local draft is kept.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { finishLines, type FinishInput } from "../register-finish-model.ts";

const base: FinishInput = {
  name: "Aisha Al Zaabi",
  teamName: "U12 Girls",
  newGuardians: 1,
  linkedGuardians: 1,
  planPrice: "AED 1,350.00",
  payerName: "Fatima Al Zaabi",
};
const keys = (input: FinishInput) => finishLines(input, "The athlete").map((l) => l.key);

describe("When you finish", () => {
  it("names who is registered, where, what the guardians get and where the invoice goes", () => {
    assert.deepEqual(finishLines(base, "The athlete"), [
      {
        key: "console.athletes.register.finish.registeredInTeam",
        values: { name: "Aisha Al Zaabi", team: "U12 Girls" },
      },
      { key: "console.athletes.register.finish.invites", values: { count: 1 } },
      { key: "console.athletes.register.finish.linked", values: { count: 1 } },
      {
        key: "console.athletes.register.finish.invoice",
        values: { amount: "AED 1,350.00", payer: "Fatima Al Zaabi" },
      },
    ]);
  });

  it("says the athlete before a name is typed, and no team when none is chosen", () => {
    const [first] = finishLines({ ...base, name: "  ", teamName: null }, "The athlete");
    assert.deepEqual(first, {
      key: "console.athletes.register.finish.registered",
      values: { name: "The athlete" },
    });
  });

  it("promises the invitation for guardians still to be added", () => {
    assert.deepEqual(keys({ ...base, newGuardians: 0, linkedGuardians: 0 }), [
      "console.athletes.register.finish.registeredInTeam",
      "console.athletes.register.finish.guardiansLater",
      "console.athletes.register.finish.invoice",
    ]);
  });

  it("only invites guardians typed in; an existing family account is linked", () => {
    assert.deepEqual(keys({ ...base, newGuardians: 0, linkedGuardians: 2 }).slice(1, 2), [
      "console.athletes.register.finish.linked",
    ]);
    assert.deepEqual(keys({ ...base, newGuardians: 2, linkedGuardians: 0 }).slice(1, 2), [
      "console.athletes.register.finish.invites",
    ]);
  });

  it("sends no invoice without a plan, and waits for the payer when none is chosen", () => {
    assert.equal(
      keys({ ...base, planPrice: null }).at(-1),
      "console.athletes.register.finish.noInvoice",
    );
    const [last] = finishLines({ ...base, payerName: null }, "The athlete").slice(-1);
    assert.deepEqual(last, {
      key: "console.athletes.register.finish.invoicePayerLater",
      values: { amount: "AED 1,350.00" },
    });
  });

  it("never runs longer than four lines", () => {
    for (const newGuardians of [0, 1, 3])
      for (const linkedGuardians of [0, 2])
        for (const planPrice of [null, "AED 100.00"])
          assert.ok(
            finishLines({ ...base, newGuardians, linkedGuardians, planPrice }, "x").length <= 4,
          );
  });

  it("has every line in en, ar and ru", () => {
    const keysAll = [
      "registered",
      "registeredInTeam",
      "invites",
      "linked",
      "guardiansLater",
      "invoice",
      "invoicePayerLater",
      "noInvoice",
      "theAthlete",
    ].map((k) => `console.athletes.register.finish.${k}`);
    for (const locale of ["en", "ar", "ru"]) {
      const catalog = JSON.parse(
        readFileSync(
          new URL(
            `../../../../../../../../packages/figentra/i18n/assets/lang/${locale}.json`,
            import.meta.url,
          ),
          "utf8",
        ),
      );
      for (const k of [...keysAll, "console.flow.whenYouFinish", "console.flow.draftSavedNamed"])
        assert.ok(typeof catalog[k] === "string" && catalog[k].length > 0, `${locale}: ${k}`);
    }
  });
});

describe("the drawer's head and aside (CreateFlow)", () => {
  const flow = readFileSync(new URL("../../flows/create-flow.tsx", import.meta.url), "utf8");
  const register = readFileSync(new URL("../register-flow.tsx", import.meta.url), "utf8");

  it("reads '<name> · draft saved <time>' once a draft is kept, else the description", () => {
    assert.match(flow, /subtitle=\{subtitle \?\? draftLine \?\? flow\.description\}/);
    assert.match(flow, /console\.flow\.draftSavedNamed/);
    assert.match(flow, /setSavedAt\(keep \? at\.toISOString\(\) : null\)/);
  });

  it("puts the aside beside the fields as a labelled complementary region", () => {
    assert.match(flow, /<aside\s+aria-labelledby=\{`\$\{formId\}-when-you-finish`\}/);
    assert.match(flow, /@2xl:grid-cols-\[minmax\(0,1fr\)_minmax\(0,14rem\)\]/);
  });

  it("is wired into Register athlete with the athlete's name as the draft's name", () => {
    assert.match(register, /draftName: \(v\) => `\$\{v\.firstName\} \$\{v\.lastName\}`/);
    assert.match(register, /aside: \(v, d\) => <WhenYouFinish/);
  });
});
