/**
 * The About facts' text runs (ACA-2945, `components/land/sections/company/facts-text.ts`): the
 * registered name is one isolated run in every language and never breaks inside its legal form;
 * in right-to-left text each Latin name is its own run (the Arabic "و" before it stays Arabic).
 * Run: `node scripts/run-node-tests.mjs scripts/about-facts-text.test.mjs`.
 */
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  LEGAL_FORM,
  LEGAL_NAME,
} from "../../../../../packages/academorix/domain/src/core/company-facts.ts";
import { factRuns, legalNameSplit } from "../../src/components/land/sections/company/facts-text.ts";

// The registered name and its form, read from the company facts (never typed: the company-name rule).
const legal = { name: LEGAL_NAME, form: LEGAL_FORM };
const join = (runs) => runs.map((r) => r.text).join("");

describe("factRuns", () => {
  it("isolates the registered name in English, and leaves other Latin words as text", () => {
    const text = `${LEGAL_NAME}, United Arab Emirates.`;
    const runs = factRuns(text, { rtl: false, legal });
    assert.deepEqual(runs, [
      { kind: "legal", text: LEGAL_NAME },
      { kind: "text", text: ", United Arab Emirates." },
    ]);
    assert.equal(join(runs), text);
  });

  it("isolates the registered name in Arabic and keeps the Arabic around it as text", () => {
    const text = `${LEGAL_NAME}، الإمارات العربية المتحدة.`;
    const runs = factRuns(text, { rtl: true, legal });
    assert.deepEqual(runs, [
      { kind: "legal", text: LEGAL_NAME },
      { kind: "text", text: "، الإمارات العربية المتحدة." },
    ]);
  });

  it("makes each Latin name after an Arabic «و» its own run in right-to-left text", () => {
    const text = "لوحة تحكم على الويب، وMac وWindows، وiPhone وAndroid";
    const runs = factRuns(text, { rtl: true, legal });
    assert.deepEqual(
      runs.filter((r) => r.kind === "latin").map((r) => r.text),
      ["Mac", "Windows", "iPhone", "Android"],
    );
    // the «و» stays in the Arabic text run before each name
    assert.equal(runs[0].kind, "text");
    assert.ok(runs[0].text.endsWith("و"));
    assert.equal(join(runs), text);
  });

  it("keeps a Latin name of several words in one run", () => {
    const runs = factRuns("مستضافة على Google Cloud في الدوحة", { rtl: true, legal });
    assert.deepEqual(
      runs.filter((r) => r.kind === "latin").map((r) => r.text),
      ["Google Cloud"],
    );
  });

  it("returns left-to-right text with no registered name as one text run", () => {
    const text = "Web console, Mac and Windows, iPhone and Android";
    assert.deepEqual(factRuns(text, { rtl: false, legal }), [{ kind: "text", text }]);
  });

  it("returns nothing for an empty text", () => {
    assert.deepEqual(factRuns("", { rtl: true, legal }), []);
  });
});

describe("legalNameSplit", () => {
  it("splits the legal form off, so only the words before it may wrap", () => {
    assert.ok(LEGAL_NAME.endsWith(` ${LEGAL_FORM}`), "the registered name ends in its form");
    assert.deepEqual(legalNameSplit(legal), {
      head: LEGAL_NAME.slice(0, -LEGAL_FORM.length),
      form: LEGAL_FORM,
    });
  });

  it("keeps a name that does not end in its form whole", () => {
    assert.deepEqual(legalNameSplit({ name: "Example Sports", form: "Ltd" }), {
      head: "Example Sports",
      form: "",
    });
  });
});
