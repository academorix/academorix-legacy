/**
 * @file document-open-gate.test.ts
 * @description Purpose: the generic signed download's refusal of a child's document to a reader
 * whose only right is `documents.manage` (ACA-3225): a stored OFF of `documents.openWithReason`
 * keeps the old route; ON, the catalogue default (store unreadable) or a failed read refuses. The
 * granted readers (the child's guardians) are never refused; the uploader only until the file is
 * attached to a document (p2: a staff uploader opens an attached document from its record, reason
 * first); other purposes are untouched.
 * Boundary: plain Vitest, no Encore runtime and no database.
 * Runtime: node (services).
 * Governing contract: Linear ACA-3225; functions/document-open-gate.function.ts.
 */
import { describe, expect, it } from "vitest";

import {
  documentNeedsItsRecord,
  DOCUMENTS_OPEN_WITH_REASON_FLAG,
  oldRouteKept,
  readsWithoutPermission,
  type DocumentOpenFlagRead,
} from "../functions/document-open-gate.function";

const STAFF = "usr_staff";
const GUARDIAN = "usr_guardian";
const UPLOADER = "usr_uploader";
const doc = { purpose: "document", uploadedBy: UPLOADER, readers: [GUARDIAN], ownerId: "doc_1" };
const unattached = { ...doc, readers: [], ownerId: null };

const storeOn: DocumentOpenFlagRead = { ok: true, on: true, source: "store" };
const storeOff: DocumentOpenFlagRead = { ok: true, on: false, source: "store" };
const defaultsOff: DocumentOpenFlagRead = { ok: true, on: false, source: "defaults" };
const failed: DocumentOpenFlagRead = { ok: false };

describe("documents.openWithReason gate", () => {
  it("names the catalogue key", () => {
    expect(DOCUMENTS_OPEN_WITH_REASON_FLAG).toBe("documents.openWithReason");
  });

  it("refuses staff on a child's document when the flag is on", () => {
    expect(documentNeedsItsRecord(doc, STAFF, storeOn)).toBe(true);
  });

  it("fails closed: an unreadable store or a failed read refuses too", () => {
    expect(documentNeedsItsRecord(doc, STAFF, defaultsOff)).toBe(true);
    expect(documentNeedsItsRecord(doc, STAFF, failed)).toBe(true);
    expect(oldRouteKept(defaultsOff)).toBe(false);
    expect(oldRouteKept(failed)).toBe(false);
  });

  it("keeps the old route only for a stored OFF", () => {
    expect(oldRouteKept(storeOff)).toBe(true);
    expect(documentNeedsItsRecord(doc, STAFF, storeOff)).toBe(false);
  });

  it("never refuses a granted reader", () => {
    for (const flag of [storeOn, storeOff, defaultsOff, failed])
      expect(documentNeedsItsRecord(doc, GUARDIAN, flag)).toBe(false);
  });

  // p2: the staff uploader's generic link went round the reason step. Once the file is attached
  // to a document, uploading it is no right to read it: the uploader opens it from its record.
  it("refuses the uploader of an attached document unless the flag is a stored OFF", () => {
    expect(readsWithoutPermission(doc, UPLOADER)).toBe(false);
    for (const flag of [storeOn, defaultsOff, failed])
      expect(documentNeedsItsRecord(doc, UPLOADER, flag)).toBe(true);
    expect(documentNeedsItsRecord(doc, UPLOADER, storeOff)).toBe(false);
  });

  it("an uploader who is also a granted reader (the guardian) keeps the file once attached", () => {
    const own = { ...doc, uploadedBy: GUARDIAN };
    expect(readsWithoutPermission(own, GUARDIAN)).toBe(true);
    expect(documentNeedsItsRecord(own, GUARDIAN, storeOn)).toBe(false);
  });

  it("the uploader still reads an upload attached to nothing (its own preview), staff never", () => {
    expect(readsWithoutPermission(unattached, UPLOADER)).toBe(true);
    for (const flag of [storeOn, storeOff, defaultsOff, failed])
      expect(documentNeedsItsRecord(unattached, UPLOADER, flag)).toBe(false);
    expect(documentNeedsItsRecord(unattached, STAFF, storeOn)).toBe(true);
  });

  it("leaves every other purpose alone", () => {
    for (const purpose of ["expense_receipt", "message", "staff_document", "medical_media"])
      expect(documentNeedsItsRecord({ ...doc, purpose }, STAFF, storeOn)).toBe(false);
  });
});
