import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canOpenFile,
  fileScanState,
  fileScanTone,
  isFileScanSettled,
  type ServerFileStatus,
} from "../file-scan-model.ts";

test("maps the server lifecycle to the four words", () => {
  assert.equal(fileScanState("pending"), "uploading");
  assert.equal(fileScanState("scanning"), "scanning");
  assert.equal(fileScanState("clean"), "clean");
  assert.equal(fileScanState("infected"), "quarantined");
  assert.equal(fileScanState("unscannable"), "unscannable");
});

test("an unknown or missing status is never read as safe", () => {
  assert.equal(fileScanState(undefined), "scanning");
  assert.equal(fileScanState(null), "scanning");
  assert.equal(fileScanState("something-new" as ServerFileStatus), "scanning");
});

test("only a clean file opens", () => {
  for (const s of ["pending", "scanning", "infected", "unscannable"] as const)
    assert.equal(canOpenFile(fileScanState(s)), false, s);
  assert.equal(canOpenFile(fileScanState("clean")), true);
});

test("settled states stop the polling", () => {
  assert.equal(isFileScanSettled("uploading"), false);
  assert.equal(isFileScanSettled("scanning"), false);
  assert.equal(isFileScanSettled("clean"), true);
  assert.equal(isFileScanSettled("quarantined"), true);
  assert.equal(isFileScanSettled("unscannable"), true);
});

test("danger is reserved for quarantined", () => {
  assert.equal(fileScanTone("quarantined"), "danger");
  assert.equal(fileScanTone("clean"), "success");
  assert.equal(fileScanTone("unscannable"), "warning");
});
