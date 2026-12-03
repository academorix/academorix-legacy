/**
 * @file print-lock.test.ts
 * @description Purpose: the browser's own print stays locked while a report or term review that
 * names people is on screen, and the Print button lifts it for one print only (ACA-3228). Runs on
 * a stand-in `document` and `window` (no DOM in node:test). Governing contract: ../print-lock.ts.
 */
import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";

import { holdPrintLock, PRINT_LOCK_ATTRIBUTE, printOnce } from "../print-lock";

const attrs = new Set<string>();
const listeners = new Map<string, () => void>();
let prints: boolean[] = [];

Object.assign(globalThis, {
  document: {
    documentElement: {
      setAttribute: (name: string) => void attrs.add(name),
      removeAttribute: (name: string) => void attrs.delete(name),
      hasAttribute: (name: string) => attrs.has(name),
    },
  },
  window: {
    // Records whether the page was locked at the moment the print window opened.
    print: () => void prints.push(attrs.has(PRINT_LOCK_ATTRIBUTE)),
    addEventListener: (name: string, fn: () => void) => void listeners.set(name, fn),
    removeEventListener: (name: string) => void listeners.delete(name),
  },
});

const locked = () => attrs.has(PRINT_LOCK_ATTRIBUTE);

describe("print lock", () => {
  beforeEach(() => {
    attrs.clear();
    listeners.clear();
    prints = [];
  });

  it("locks while held and unlocks when the last holder lets go", () => {
    const a = holdPrintLock();
    const b = holdPrintLock();
    assert.equal(locked(), true);
    a();
    a(); // a second release does nothing
    assert.equal(locked(), true);
    b();
    assert.equal(locked(), false);
  });

  it("printOnce lifts the lock for the print window, then puts it back", () => {
    const release = holdPrintLock();
    printOnce();
    assert.deepEqual(prints, [false]);
    assert.equal(locked(), false);
    listeners.get("afterprint")?.();
    assert.equal(locked(), true);
    release();
    assert.equal(locked(), false);
  });

  it("does not relock after the view that held it has gone", () => {
    const release = holdPrintLock();
    printOnce();
    release();
    listeners.get("afterprint")?.();
    assert.equal(locked(), false);
  });

  it("prints at once when nothing holds the lock", () => {
    printOnce();
    assert.deepEqual(prints, [false]);
    assert.equal(listeners.size, 0);
  });
});
