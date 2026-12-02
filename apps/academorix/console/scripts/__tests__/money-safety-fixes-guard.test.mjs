#!/usr/bin/env node
/*
 * Source guards for nine console fixes that lived only inside components (console follow-ups finance 155,
 * commerce 171 / 175 / 176 / 182 / 187 / 189, safety 140). Each test reads the component text and fails when
 * the fix is removed or the broken pattern comes back. The pure rules these fixes use have their own model tests.
 *
 *   node --test scripts/__tests__/money-safety-fixes-guard.test.mjs    (part of `pnpm --filter @academorix/console test`)
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const dash = "../../src/components/dashboard/";
const read = (rel) => readFileSync(fileURLToPath(new URL(dash + rel, import.meta.url)), "utf8");

/** The text from `start` up to (not including) the next `end` after it. */
function between(src, start, end) {
  const i = src.indexOf(start);
  assert.ok(i >= 0, `missing: ${start}`);
  const j = src.indexOf(end, i + start.length);
  assert.ok(j > i, `missing end: ${end}`);
  return src.slice(i, j);
}

describe("finance 155: the invoice footer", () => {
  const src = read("finance-view.tsx");
  test("Amount due counts only open invoices", () => {
    const due = between(src, 'id: "due"', "onView");
    assert.match(
      due,
      /rows\.filter\(\(r\) => OPEN\.has\(r\.status\)\)\.map\(\(r\) => r\.amountDue\)/,
    );
  });
  test("the household cap note is built from the server's page size", () => {
    assert.match(src, /listCut\(everyInvoice\.data\?\.length \?\? 0, INVOICE_LIST_CAP\)/);
    assert.match(src, /<ListCutNote cut=\{listCut\(/);
  });
});

describe("commerce 171: the family total says when the list was cut", () => {
  const src = read("commerce/invoice-plan.tsx");
  test("both branches show the cut note from familyOf, with no copied 200", () => {
    assert.equal(src.match(/<ListCutNote cut=\{f\.cut\} \/>/g)?.length, 2);
    assert.doesNotMatch(src, /\b200\b/);
    assert.match(src, /familyOf\(rows, invoice\)/);
  });
});

describe("commerce 175 / 176: the discount words step reads the saved eligibility", () => {
  const src = read("commerce/discounts-view.tsx");
  const call = between(src, "discountSentences(", "weekday: (n)");
  test("weekdays come from the form's pay-as-you-go weekdays only when payg applies", () => {
    assert.match(
      call,
      /weekdays: v\.appliesTo\.includes\("payg"\) \? v\.paygWeekdays\.map\(Number\) : \[\]/,
    );
  });
  test("moreRules comes from the saved record's eligibility", () => {
    assert.match(call, /moreRules: hasOtherEligibility\(d\.existing\?\.sessionEligibility\)/);
  });
});

describe("commerce 182: the refund flow forgets the last order and waits for the next", () => {
  const src = read("commerce/refund-flow.tsx");
  test("switching order clears the old figures", () => {
    const eff = between(src, "const lastOrder = useRef(orderId)", "[orderId]");
    assert.match(eff, /lastOrder\.current === orderId\) return/);
    for (const k of ["refundableMinor", "amountMinor", "currency"])
      assert.match(eff, new RegExp(`set\\("${k}", null\\)`));
  });
  test("the amount step is not valid until the order has loaded", () => {
    assert.match(src, /if \(!orderLoaded\(v\.orderId, v\.refundableMinor\)\)\s+e\.amountMinor = /);
  });
  test("a cancelled money dialog throws the cancelled code, nothing is sent", () => {
    const i = src.indexOf("if (!ok) throw refundCancelled(");
    assert.ok(i >= 0);
    assert.ok(i < src.indexOf("issue.mutateAsync", i), "cancel must come before the send");
  });
});

describe("commerce 187 / 189: the exceptions confirm prints no browser-summed invoice amount (Y7)", () => {
  const src = read("commerce/exceptions-view.tsx");
  const body = between(src, "function pendingBody(", "/** Who is affected");
  test("pendingBody does not use the old dialog amount line", () => {
    assert.doesNotMatch(body, /r164\.dialog\.amount/);
    assert.doesNotMatch(src, /r164\.dialog\.amount/);
  });
  test("pendingBody sums only for a waive, never for invoicing", () => {
    const sums = body.match(/sumAmounts\(/g) ?? [];
    assert.equal(sums.length, 1);
    assert.match(body, /p\.resolution === "waive" \? sumAmounts\(rows\) : \[\]/);
    assert.doesNotMatch(body, /"invoice" \? sumAmounts/);
  });
  test("the panel total is labelled as before VAT", () => {
    const panel = between(src, "function KindSummary(", "/** One sentence per row");
    assert.match(panel, /holdsAmountBeforeVat/);
  });
});

describe("CM-7 / lead N6: the extras row actions follow the server's answer", () => {
  const src = read("commerce/exceptions-view.tsx");
  const actions = between(src, 'id: "actions"', "getRowId");
  test("Set price is drawn only when the server says canDecide", () => {
    assert.match(actions, /x\.amount \|\| !canDecide \? null :/);
    assert.match(src, /priceFor && canDecide \? <PriceForm/);
  });
  test("Adjust is drawn only when the server says canResolve", () => {
    assert.match(actions, /\{canResolve \? \(/);
    assert.match(src, /adjustFor && canResolve \? <AdjustForm/);
  });
  test("no row action is drawn unconditionally", () => {
    assert.doesNotMatch(
      actions,
      /\n\s+<Button size="sm" variant="ghost" onPress=\{\(\) => setAdjustFor/,
    );
  });
});

describe("safety 140: reporting an incident is offered on the server's answer only (Y3)", () => {
  const src = read("safety/incidents-view.tsx");
  test("canReport is the server's flag, strictly true", () => {
    assert.match(
      src,
      /const canReport = useAdminIncidentReporting\(\)\.data\?\.canReport === true/,
    );
  });
  test("the button, the offline notice and the drawer all sit behind it", () => {
    assert.match(
      src,
      /canReport\s*\?\s*\{\s*label: t\("console\.care\.safety\.incidentReport\.open"\)/,
    );
    assert.match(src, /online \|\| !canReport \? null/);
    assert.match(src, /\{canReport \? <IncidentReportDrawer/);
  });
});
