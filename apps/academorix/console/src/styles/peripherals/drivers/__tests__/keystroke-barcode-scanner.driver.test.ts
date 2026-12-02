/**
 * Purpose: unit tests of `KeystrokeBarcodeScannerDriver`: burst timing (a fast burst ended by Enter is a scan; a person
 *          typing, a pause, a short or overlong burst, held keys, IME composition, shortcuts and control characters are
 *          not; Enter ends a scan), the config check, the key stream and election lifecycle, leader election (only the
 *          leader tab acts on a scan; when it closes the next tab takes over; a leadership change mid-burst never cuts a
 *          code), and the shared port test (`portContractCases`).
 * Boundary: test only; keys come from `fakeKeys`, the election is the memory method (one name per test).
 * Runtime: node (node:test)
 * Governing contract: ACA-2792 wave h3 (required tests: burst-timing detection, leader election).
 */
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { portContractCases } from "@academorix/peripherals/testing";

import { fakeKeys, keyDown, typeBurst } from "../../__tests__/fake-keys.fixture";
import { ElectionMethod, electLeader } from "../../coordinator";
import { MEMORY_ELECTIONS } from "../../coordinator/elect-in-memory.function";
import { KeystrokeBarcodeScannerDriver } from "../keystroke-barcode-scanner.driver";

const KEYSTROKE = { enabled: true, driver: "keystroke" };

let elections = 0;

/** Joins a memory election of its own name (shared by the tabs of one test). */
function memoryElection(name = `tabs-${(elections += 1)}`): () => ReturnType<typeof electLeader> {
  return () => electLeader(name, { method: ElectionMethod.Memory });
}

/** A scanner tab: its driver, its key stream and the codes its listener heard. */
function tab(config: unknown = KEYSTROKE, elect = memoryElection()) {
  const keys = fakeKeys();
  const scanner = new KeystrokeBarcodeScannerDriver(config, keys.source, elect);
  const heard: string[] = [];
  const stop = scanner.onScan((code) => heard.push(code));
  return { keys, scanner, heard, stop };
}

describe("KeystrokeBarcodeScannerDriver: burst timing", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("takes a fast burst ended by Enter as one scan", () => {
    const desk = tab();
    typeBurst(desk.keys.send, "PK-7F3Q-91", 1000);
    assert.deepEqual(desk.heard, ["PK-7F3Q-91"]);
  });

  it("does not take a person typing as a scan", () => {
    const desk = tab();
    typeBurst(desk.keys.send, "123456", 1000, { gapMs: 120 });
    typeBurst(desk.keys.send, "ath_7f3q", 5000, { gapMs: 60 });
    assert.deepEqual(desk.heard, []);
  });

  it("follows the desk's key gap setting", () => {
    const slow = tab({ ...KEYSTROKE, keyGapMs: 100 });
    typeBurst(slow.keys.send, "4006381333931", 1000, { gapMs: 80 });
    const strict = tab({ ...KEYSTROKE, keyGapMs: 20 });
    typeBurst(strict.keys.send, "4006381333931", 1000, { gapMs: 30 });
    assert.deepEqual(slow.heard, ["4006381333931"]);
    assert.deepEqual(strict.heard, []);
  });

  it("ends a scan at Enter: the next keys start the next code", () => {
    const desk = tab();
    const enterAt = typeBurst(desk.keys.send, "1234", 1000);
    typeBurst(desk.keys.send, "5678", enterAt + 5);
    assert.deepEqual(desk.heard, ["1234", "5678"]);
  });

  it("takes nothing without Enter, and a late Enter does not rescue a burst", () => {
    const desk = tab();
    const at = typeBurst(desk.keys.send, "123456", 1000, { enter: false });
    desk.keys.send(keyDown("Enter", at + 200));
    typeBurst(desk.keys.send, "654321", 5000, { enter: false });
    assert.deepEqual(desk.heard, []);
  });

  it("does not take a burst shorter than minLength", () => {
    const desk = tab({ ...KEYSTROKE, minLength: 4 });
    typeBurst(desk.keys.send, "abc", 1000);
    typeBurst(desk.keys.send, "abcd", 2000);
    assert.deepEqual(desk.heard, ["abcd"]);
  });

  it("does not take a burst longer than maxLength, and the next burst counts", () => {
    const desk = tab({ ...KEYSTROKE, maxLength: 8 });
    typeBurst(desk.keys.send, "123456789", 1000);
    typeBurst(desk.keys.send, "12345678", 2000);
    assert.deepEqual(desk.heard, ["12345678"]);
  });

  it("breaks a burst on a held key, an IME composition or a shortcut", () => {
    const desk = tab();
    for (const [index, flags] of [
      { repeat: true },
      { composing: true },
      { modified: true },
    ].entries()) {
      const start = 1000 * (index + 1);
      desk.keys.send(keyDown("1", start));
      desk.keys.send(keyDown("2", start + 5));
      desk.keys.send(keyDown("3", start + 10, flags));
      desk.keys.send(keyDown("4", start + 15));
      desk.keys.send(keyDown("5", start + 20));
      desk.keys.send(keyDown("Enter", start + 25));
    }
    assert.deepEqual(desk.heard, []);
  });

  it("forgets a half-typed burst when the tab loses the keyboard", () => {
    const desk = tab();
    typeBurst(desk.keys.send, "123", 1000, { enter: false });
    desk.keys.send({ type: "leave" });
    typeBurst(desk.keys.send, "4567", 1020);
    assert.deepEqual(desk.heard, ["4567"]);
  });

  it("skips keys that are not characters, such as Shift", () => {
    const desk = tab();
    desk.keys.send(keyDown("Shift", 1000));
    desk.keys.send(keyDown("A", 1005));
    desk.keys.send(keyDown("Shift", 1010));
    desk.keys.send(keyDown("B", 1015));
    desk.keys.send(keyDown("7", 1020));
    desk.keys.send(keyDown("Enter", 1025));
    assert.deepEqual(desk.heard, ["AB7"]);
  });

  it("refuses a code that holds a control character, and takes Arabic text", () => {
    const desk = tab();
    typeBurst(desk.keys.send, "12\u00073456", 1000);
    typeBurst(desk.keys.send, "كود-123", 2000);
    assert.deepEqual(desk.heard, ["كود-123"]);
  });
});

describe("KeystrokeBarcodeScannerDriver: config and lifecycle", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("answers its probe for a keystroke config and refuses another driver or a bad config", async () => {
    const keys = fakeKeys();
    const elect = memoryElection();
    assert.deepEqual(
      await new KeystrokeBarcodeScannerDriver(KEYSTROKE, keys.source, elect).probe(),
      {
        ok: true,
        data: undefined,
      },
    );
    const refused = { ok: false, error: { code: "unavailable", capability: "scanner" } };
    for (const config of [
      { enabled: true, driver: "hid" },
      { ...KEYSTROKE, keyGapMs: 5 },
      { ...KEYSTROKE, minLength: 9, maxLength: 8 },
      { ...KEYSTROKE, sneaky: true },
      null,
      "keystroke",
    ]) {
      const scanner = new KeystrokeBarcodeScannerDriver(config, keys.source, elect);
      assert.deepEqual(await scanner.probe(), refused);
      scanner.onScan(() => assert.fail("a refused scanner heard a code"))();
    }
    assert.equal(keys.starts(), 0, "a refused scanner never listened to a key");
  });

  it("starts the keys and joins the election with the first listener, and leaves both after the last", () => {
    const keys = fakeKeys();
    let joined = 0;
    const name = "lifecycle";
    const scanner = new KeystrokeBarcodeScannerDriver(KEYSTROKE, keys.source, () => {
      joined += 1;
      return electLeader(name, { method: ElectionMethod.Memory });
    });
    assert.equal(keys.isListening(), false);
    const stopFirst = scanner.onScan(() => undefined);
    const stopSecond = scanner.onScan(() => undefined);
    assert.deepEqual([keys.starts(), joined, keys.isListening()], [1, 1, true]);
    stopFirst();
    stopFirst();
    assert.equal(keys.isListening(), true);
    stopSecond();
    assert.equal(keys.isListening(), false);
    assert.equal(MEMORY_ELECTIONS.has(name), false, "the election was left");
  });
});

describe("KeystrokeBarcodeScannerDriver: one tab owns the scanner (leader election)", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  it("acts on a scan only in the leader tab", () => {
    const elect = memoryElection("devices");
    const first = tab(KEYSTROKE, elect);
    const second = tab(KEYSTROKE, elect);
    typeBurst(first.keys.send, "PK-7F3Q-91", 1000);
    typeBurst(second.keys.send, "PK-7F3Q-91", 1000);
    assert.deepEqual(first.heard, ["PK-7F3Q-91"]);
    assert.deepEqual(second.heard, []);
  });

  it("passes the scanner on when the leader tab closes", () => {
    const elect = memoryElection("devices");
    const first = tab(KEYSTROKE, elect);
    const second = tab(KEYSTROKE, elect);
    first.stop();
    typeBurst(second.keys.send, "4006381333931", 2000);
    typeBurst(first.keys.send, "4006381333931", 2000);
    assert.deepEqual(second.heard, ["4006381333931"]);
    assert.deepEqual(first.heard, []);
  });

  it("hands on the whole code when leadership arrives in the middle of a burst", () => {
    const elect = memoryElection("devices");
    const first = tab(KEYSTROKE, elect);
    const second = tab(KEYSTROKE, elect);
    const at = typeBurst(second.keys.send, "ath_7f3q", 1000, { enter: false });
    first.stop();
    second.keys.send(keyDown("Enter", at));
    assert.deepEqual(second.heard, ["ath_7f3q"]);
  });
});

describe("KeystrokeBarcodeScannerDriver: the shared port test", () => {
  afterEach(() => {
    MEMORY_ELECTIONS.clear();
  });

  const scannerTab = (config: unknown) => {
    const keys = fakeKeys();
    const scanner = new KeystrokeBarcodeScannerDriver(config, keys.source, memoryElection());
    let at = 1000;
    return {
      scanner,
      emit: (code: string) => {
        at = typeBurst(keys.send, code, at) + 1000;
      },
    };
  };

  const cases = portContractCases({
    barcodeScanner: {
      make: () => scannerTab(KEYSTROKE),
      makeAbsent: () => scannerTab({ enabled: true, driver: "hid" }),
    },
  });
  for (const { name, run } of cases) it(name, run);
});
