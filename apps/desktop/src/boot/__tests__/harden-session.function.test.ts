// Academorix file contract:
// Purpose: the session locks: every permission name denied, checks and devices denied, downloads cancelled, our CSP only.
// Boundary: tests over a fake session port.
// Runtime: node --test.
// Governing contract: boot/harden-session.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  hardenSession,
  hardenWallSession,
  withCsp,
  type SessionPort,
} from "../harden-session.function.ts";

const PERMISSIONS = [
  "clipboard-read",
  "clipboard-sanitized-write",
  "display-capture",
  "fullscreen",
  "geolocation",
  "idle-detection",
  "media",
  "mediaKeySystem",
  "midi",
  "midiSysex",
  "notifications",
  "pointerLock",
  "keyboardLock",
  "openExternal",
  "speaker-selection",
  "storage-access",
  "top-level-storage-access",
  "window-management",
  "unknown",
  "fileSystem",
  "hid",
  "serial",
  "usb",
];

function harness() {
  const handlers: {
    request?: (p: string, done: (g: boolean) => void) => void;
    check?: (p: string) => boolean;
    device?: () => boolean;
    download?: (cancel: () => void) => void;
    headers?: (h: Readonly<Record<string, readonly string[]>>) => Record<string, string[]>;
  } = {};
  const port: SessionPort = {
    setPermissionRequestHandler: (h) => {
      handlers.request = h;
    },
    setPermissionCheckHandler: (h) => {
      handlers.check = h;
    },
    setDevicePermissionHandler: (h) => {
      handlers.device = h;
    },
    onWillDownload: (h) => {
      handlers.download = h;
    },
    onDocumentHeaders: (h) => {
      handlers.headers = h;
    },
  };
  hardenSession(port, "default-src 'self'");
  return handlers;
}

test("every permission request and check is denied, and every device", () => {
  const h = harness();
  for (const p of PERMISSIONS) {
    let granted: boolean | null = null;
    h.request?.(p, (g) => {
      granted = g;
    });
    assert.equal(granted, false, p);
    assert.equal(h.check?.(p), false, p);
  }
  assert.equal(h.device?.(), false);
});

test("a download is cancelled", () => {
  let cancelled = false;
  harness().download?.(() => {
    cancelled = true;
  });
  assert.equal(cancelled, true);
});

test("document responses carry our CSP and no other", () => {
  const out = harness().headers?.({
    "content-security-policy": ["default-src *"],
    "Content-Type": ["text/html"],
  });
  assert.deepEqual(out, {
    "Content-Type": ["text/html"],
    "Content-Security-Policy": ["default-src 'self'"],
  });
  assert.deepEqual(withCsp({}, "x"), { "Content-Security-Policy": ["x"] });
});

test("the venue wall's session denies every permission and device and cancels downloads (ACA-1236)", () => {
  let request: ((p: string, done: (g: boolean) => void) => void) | undefined;
  let check: ((p: string) => boolean) | undefined;
  let device: (() => boolean) | undefined;
  let download: ((cancel: () => void) => void) | undefined;
  hardenWallSession({
    setPermissionRequestHandler: (h) => {
      request = h;
    },
    setPermissionCheckHandler: (h) => {
      check = h;
    },
    setDevicePermissionHandler: (h) => {
      device = h;
    },
    onWillDownload: (h) => {
      download = h;
    },
  });
  for (const p of PERMISSIONS) {
    let granted: boolean | null = null;
    request?.(p, (g) => {
      granted = g;
    });
    assert.equal(granted, false, p);
    assert.equal(check?.(p), false, p);
  }
  assert.equal(device?.(), false);
  let cancelled = false;
  download?.(() => {
    cancelled = true;
  });
  assert.equal(cancelled, true);
});
