#!/usr/bin/env node
/*
 * Backlog 3D.8, printing: the print-job queue, paper sizes and titles, the builders that turn
 * invoices / visitors / pickups into documents (and drop what never goes on paper), and the
 * catalog keys the documents and actions read.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  amountReceived,
  badgeDoc,
  canPrintBadge,
  canPrintReceipt,
  invoiceDoc,
  pickupSlipDoc,
  receiptDoc,
} from "../src/lib/print-builders.ts";
import {
  PAGE,
  clearPrintJob,
  getPrintJob,
  pageRule,
  printDocument,
  printTitle,
  subscribePrintJob,
} from "../src/lib/print-job.ts";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const aed = (amountMinor) => ({ amountMinor, currency: "AED" });

const invoice = (over = {}) => ({
  id: "inv_1",
  number: "INV-2026-0042",
  membershipId: null,
  athleteId: "ath_1",
  payerUserId: "usr_1",
  status: "partially_paid",
  issuedOn: "2026-10-01",
  dueOn: "2026-10-15",
  lines: [{ description: "October fees", quantity: 1, total: aed(30000) }],
  subtotal: aed(28571),
  discount: aed(0),
  tax: aed(1429),
  total: aed(30000),
  amountDue: aed(12000),
  paidOn: null,
  athleteName: "Layla Haddad",
  payerName: "Omar Haddad",
  teamName: null,
  ...over,
});

const visitor = (over = {}) => ({
  id: "vis_1",
  name: "Sam K.",
  company: "Kit Co",
  purpose: "delivery",
  hostName: "Front office",
  hostUserId: null,
  badge: "V-014",
  area: "Office",
  nearMinors: false,
  escortUserId: null,
  escortName: null,
  inAt: "2026-10-16T08:30:00Z",
  outAt: null,
  checkedInBy: "usr_9",
  redactedAt: null,
  flags: [],
  retainUntil: null,
  checkedInByName: "Desk",
  ...over,
});

test("a job is queued, replaced by the next one, and cleared by id", () => {
  let notified = 0;
  const off = subscribePrintJob(() => (notified += 1));
  assert.equal(getPrintJob(), null);
  printDocument({
    kind: "pickup",
    athlete: "A",
    collector: "B",
    relationship: null,
    session: null,
    at: "2026-10-16T09:00:00Z",
    verifiedBy: "C",
  });
  const first = getPrintJob();
  assert.equal(first.doc.kind, "pickup");
  printDocument({ kind: "board", dataUrl: "data:,", title: "T", lines: [] });
  const second = getPrintJob();
  assert.notEqual(second.id, first.id, "asking again prints again");
  clearPrintJob(first.id);
  assert.equal(getPrintJob(), second, "a stale id clears nothing");
  clearPrintJob(second.id);
  assert.equal(getPrintJob(), null);
  clearPrintJob();
  assert.equal(notified, 3, "queue, queue, clear");
  off();
});

test("every document kind has paper, and the rule is a CSS @page", () => {
  for (const kind of ["receipt", "invoice", "badge", "athleteBadge", "pickup", "board"]) {
    assert.ok(PAGE[kind], kind);
    assert.match(pageRule(kind), /^@page \{ size: [^;]+; margin: [^;]+; \}$/);
  }
  assert.match(pageRule("badge"), /86mm 54mm/);
  assert.match(pageRule("athleteBadge"), /86mm 54mm/);
  assert.match(pageRule("board"), /landscape/);
  assert.match(pageRule("receipt"), /size: 80mm /);
  assert.match(pageRule("invoice"), /size: A4;/);
});

test("the window title (the suggested PDF name) is file-safe and says what it is", () => {
  assert.equal(printTitle(receiptDoc(invoice())), "receipt-INV-2026-0042");
  assert.equal(printTitle(invoiceDoc(invoice(), "Issued")), "invoice-INV-2026-0042");
  assert.equal(printTitle(badgeDoc(visitor(), "Delivery")), "visitor-badge-V-014");
  assert.equal(
    printTitle({ kind: "board", dataUrl: "", title: "U12 / 4-3-3 *plan*", lines: [] }),
    "U12-4-3-3-plan",
  );
  assert.equal(printTitle({ kind: "board", dataUrl: "", title: "///", lines: [] }), "board");
  const athleteBadge = { kind: "athleteBadge", name: "A", detail: "", qrDataUrl: "data:," };
  assert.equal(printTitle({ ...athleteBadge, displayId: "ATH-000123" }), "badge-ATH-000123");
  assert.equal(printTitle({ ...athleteBadge, displayId: "///" }), "badge-athlete");
});

test("a receipt acknowledges what was received; from the list that is everything so far", () => {
  const inv = invoice();
  assert.deepEqual(amountReceived(inv), aed(18000));
  assert.equal(canPrintReceipt(inv), true);
  assert.equal(canPrintReceipt(invoice({ amountDue: aed(30000), status: "issued" })), false);
  assert.equal(canPrintReceipt(invoice({ status: "void" })), false);
  assert.equal(amountReceived(invoice({ amountDue: aed(31000) })).amountMinor, 0, "never negative");

  const list = receiptDoc(inv);
  assert.deepEqual(list.received, aed(18000));
  assert.deepEqual(list.balance, aed(12000));
  assert.equal(list.method, null);
  assert.equal(list.reference, null);

  const just = receiptDoc(inv, {
    received: aed(6000),
    method: "cash",
    reference: "  R-77 ",
    paidOn: "2026-10-16T10:00:00Z",
  });
  assert.deepEqual(just.received, aed(6000));
  assert.equal(just.method, "cash");
  assert.equal(just.reference, "R-77");
  assert.equal(just.paidOn, "2026-10-16T10:00:00Z");
  assert.equal(
    receiptDoc(inv, { received: aed(1), method: "transfer", reference: "  " }).reference,
    null,
  );
});

test("money stays integer minor units end to end", () => {
  const doc = invoiceDoc(invoice(), "Part paid");
  for (const m of [doc.total, doc.tax, doc.discount, doc.amountDue, doc.lines[0].total])
    assert.ok(Number.isInteger(m.amountMinor));
  assert.equal(doc.status, "Part paid");
  assert.equal(doc.lines[0].quantity, 1);
});

test("a badge is for someone on site; escort need follows the visitor", () => {
  assert.equal(canPrintBadge(visitor()), true);
  assert.equal(canPrintBadge(visitor({ outAt: "2026-10-16T11:00:00Z" })), false);
  assert.equal(canPrintBadge(visitor({ redactedAt: "2026-11-20T00:00:00Z" })), false);
  const b = badgeDoc(visitor({ nearMinors: true, escortName: "Coach Rana" }), "Delivery");
  assert.equal(b.escortRequired, true);
  assert.equal(b.escortName, "Coach Rana");
  assert.equal(b.purpose, "Delivery");
  assert.equal(b.badge, "V-014");
});

test("a pickup slip exists only for a released, recorded pickup — and carries no code or photo", () => {
  const released = {
    outcome: "released",
    reason: "On the list",
    athleteId: "ath_1",
    athleteName: "Layla Haddad",
    collector: { name: "Omar Haddad", relationship: "parent", photoRef: "file_secret" },
    pickupEvent: {
      id: "pke_1",
      athleteId: "ath_1",
      eventId: "evt_1",
      outcome: "released",
      method: "code",
      collectorName: "Omar Haddad",
      authorisationId: null,
      code: "482913",
      verifiedBy: "usr_9",
      at: "2026-10-16T17:05:00Z",
      reason: "ok",
      verifiedByName: "Dana (desk)",
      eventTitle: "U12 training",
    },
    alerted: false,
  };
  const slip = pickupSlipDoc(released, null, "parent");
  assert.equal(slip.kind, "pickup");
  assert.equal(slip.athlete, "Layla Haddad");
  assert.equal(slip.collector, "Omar Haddad");
  assert.equal(slip.session, "U12 training");
  assert.equal(slip.verifiedBy, "Dana (desk)");
  const text = JSON.stringify(slip);
  assert.ok(!text.includes("482913"), "the pickup code never reaches paper");
  assert.ok(!text.includes("file_secret"), "nor the collector's photo reference");

  assert.equal(pickupSlipDoc({ ...released, outcome: "blocked" }, null, null), null);
  assert.equal(pickupSlipDoc({ ...released, pickupEvent: null }, null, null), null);
  assert.equal(pickupSlipDoc({ ...released, athleteName: null }, null, null), null);
  assert.equal(pickupSlipDoc(released, "Desk session", null).session, "Desk session");
});

test("every console.print key is in all three catalogs, and every key the code reads exists", () => {
  const catalogs = ["en", "ar", "ru"].map((l) =>
    JSON.parse(read(`../../../packages/figentra/i18n/locales/${l}.json`)),
  );
  const sources = [
    "../src/components/platform/print/print-documents.tsx",
    "../src/components/dashboard/commerce/invoice-actions.tsx",
    "../src/components/dashboard/finance-view.tsx",
    "../src/components/dashboard/front-desk/visitors-view.tsx",
    "../src/components/dashboard/front-desk/reception-view.tsx",
  ].map(read);
  const used = new Set();
  for (const src of sources)
    for (const m of src.matchAll(/"(console\.print\.[A-Za-z.]+)"/g)) used.add(m[1]);
  assert.ok(used.size > 30);
  for (const key of used)
    for (const [i, c] of catalogs.entries()) assert.ok(c[key], `locale #${i} lacks ${key}`);
  const declared = Object.keys(catalogs[0]).filter((k) => k.startsWith("console.print."));
  for (const key of declared) assert.ok(used.has(key), `${key} is declared but unused`);
  for (const c of catalogs) {
    assert.equal(
      Object.keys(c).filter((k) => k.startsWith("console.print.")).length,
      declared.length,
    );
  }
});

test("the shell mounts the print host and the stylesheet only hides the page for a document job", () => {
  assert.match(read("../src/components/dashboard/shell.tsx"), /<PrintHost \/>/);
  const css = read("../src/styles.css");
  assert.match(css, /html\[data-print-job\] body > \*:not\(\.print-root\)/);
  assert.match(css, /\.print-root \{\s*display: none;/);
});

test("documents use logical sides only (Arabic prints right to left)", () => {
  const src = read("../src/components/platform/print/print-documents.tsx");
  assert.doesNotMatch(src, /\b(?:text-left|text-right|ml-|mr-|pl-|pr-|left-|right-)/);
});
