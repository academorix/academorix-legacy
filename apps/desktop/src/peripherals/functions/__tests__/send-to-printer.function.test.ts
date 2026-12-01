// Academorix file contract:
// Purpose: `sendToPrinter` over fake sockets and devices, and `nodePrinterIo` against a real loopback TCP server and a
//          real temporary file: bytes arrive whole, a refused connection and a timeout reject with their code, a path
//          under /dev must be a character device, a device is always closed, and a host that is not localhost or a
//          private address is never connected to or opened.
// Boundary: loopback (127.0.0.1) and the OS temporary folder only; nothing leaves the machine; no Electron.
// Runtime: node --test.
// Governing contract: ACA-2792 (driver tests with fake sockets and files; node:net and node:fs only).

import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { fakePrinter } from "../../__tests__/fake-printer-io.fixture.ts";
import { nodePrinterIo } from "../node-printer-io.function.ts";
import { sendToPrinter } from "../send-to-printer.function.ts";

const codeOf = (error: unknown): unknown =>
  typeof error === "object" && error !== null ? Reflect.get(error, "code") : undefined;

test("tcp: the bytes go to the host and port of the address", async () => {
  const p = fakePrinter();
  await sendToPrinter("tcp://192.168.1.50:9102", Uint8Array.of(1, 2, 3), p.io);
  assert.deepEqual(p.sent, [{ host: "192.168.1.50", port: 9102, bytes: [1, 2, 3] }]);
});

test("a host that is not localhost or a private address is refused before any connection or open", async () => {
  for (const address of [
    "tcp://attacker.example.com:9100",
    "tcp://printer.local:9100",
    "tcp://8.8.8.8:9100",
    "tcp://[2001:4860:4860::8888]:9101",
    "tcp://[::ffff:8.8.8.8]:9100",
    "tcp://0x08080808:9100",
    "\\\\attacker.example.com\\x",
    "\\\\203.0.113.9\\Receipt",
    "\\\\desk-pc\\Receipt",
  ]) {
    const p = fakePrinter();
    await assert.rejects(
      sendToPrinter(address, Uint8Array.of(1), p.io),
      (e) => codeOf(e) === "ENOTLOCAL",
      address,
    );
    assert.deepEqual(p.connects, [], address);
    assert.deepEqual(p.opened, [], address);
  }
  for (const path of ["/etc/passwd", "//attacker/x", "C:\\x", "\\\\localhost"]) {
    const p = fakePrinter();
    await assert.rejects(
      sendToPrinter(path, Uint8Array.of(1), p.io),
      (e) => codeOf(e) === "ENODEV",
      path,
    );
    assert.deepEqual(p.opened, [], path);
  }
});

test("tcp: a refused connection and a timeout reject with their code", async () => {
  await assert.rejects(
    sendToPrinter(
      "tcp://10.0.0.9:9100",
      Uint8Array.of(1),
      fakePrinter({ connectError: "ECONNREFUSED" }).io,
    ),
    (e) => codeOf(e) === "ECONNREFUSED",
  );
  await assert.rejects(
    sendToPrinter("tcp://10.0.0.9:9100", Uint8Array.of(1), fakePrinter({ silent: true }).io),
    (e) => codeOf(e) === "ETIMEDOUT",
  );
});

test("device: written and closed; a path under /dev that is not a character device is refused and closed", async () => {
  const ok = fakePrinter();
  await sendToPrinter("/dev/usb/lp0", Uint8Array.of(9), ok.io);
  assert.deepEqual(ok.written, [{ path: "/dev/usb/lp0", bytes: [9] }]);
  const file = fakePrinter({ characterDevice: false });
  await assert.rejects(
    sendToPrinter("/dev/lp0", Uint8Array.of(9), file.io),
    (e) => codeOf(e) === "ENODEV",
  );
  assert.deepEqual(file.written, []);
  assert.deepEqual(file.opened, [{ path: "/dev/lp0", closed: true }]);
  // A Windows printer share on localhost or a private address is not under /dev, so it is written as it is.
  for (const path of ["\\\\localhost\\Receipt", "\\\\192.168.1.20\\Receipt"]) {
    const share = fakePrinter({ characterDevice: false });
    await sendToPrinter(path, Uint8Array.of(7), share.io);
    assert.deepEqual(share.written, [{ path, bytes: [7] }]);
  }
});

test("device: a missing device rejects with ENOENT", async () => {
  await assert.rejects(
    sendToPrinter("/dev/usb/lp9", Uint8Array.of(1), fakePrinter({ openError: "ENOENT" }).io),
    (e) => codeOf(e) === "ENOENT",
  );
});

test("node io: a real loopback printer receives every byte", async () => {
  const received: Buffer[] = [];
  const server = createServer((socket) => socket.on("data", (chunk) => received.push(chunk)));
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const port = address.port;
  const bytes = Uint8Array.from({ length: 70_000 }, (_, i) => i % 251);
  try {
    await sendToPrinter(`tcp://127.0.0.1:${port}`, bytes, nodePrinterIo);
    await new Promise<void>((done) => setTimeout(done, 50));
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }
  assert.equal(Buffer.compare(Buffer.concat(received), bytes), 0);
});

test("node io: a closed port is refused with ECONNREFUSED", async () => {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert.ok(address !== null && typeof address === "object");
  const port = address.port;
  await new Promise<void>((done) => server.close(() => done()));
  await assert.rejects(
    sendToPrinter(`tcp://127.0.0.1:${port}`, Uint8Array.of(1), nodePrinterIo),
    (e) => codeOf(e) === "ECONNREFUSED",
  );
});

test("node io: a device is opened for writing, never created", async () => {
  const dir = mkdtempSync(join(tmpdir(), "desk-printer-"));
  const existing = join(dir, "lp0");
  writeFileSync(existing, "");
  const file = await nodePrinterIo.open(existing);
  assert.equal(await file.isCharacterDevice(), false);
  await file.write(Uint8Array.of(65, 66));
  await file.close();
  assert.equal(readFileSync(existing, "utf8"), "AB");
  await assert.rejects(nodePrinterIo.open(join(dir, "missing")), (e) => codeOf(e) === "ENOENT");
});
