// Academorix file contract:
// Purpose: the venue wall's page guard (ACA-1236): other hosts are prevented, no new window or <webview>, a page that is
//          not the wall or the sign-in sends it home, and only the closing chord closes it.
// Boundary: tests over a fake port.
// Runtime: node --test.
// Governing contract: boot/guard-wall.function.ts; README "The venue wall".

import assert from "node:assert/strict";
import { test } from "node:test";

import type { WallKey } from "../../functions/venue-wall.function.ts";
import { guardWall, type WallContentsPort } from "../guard-wall.function.ts";

const ORIGIN = "https://console.academorix.com";

function setup(platform = "darwin") {
  const heard: {
    navigate?: (url: string, prevent: () => void) => void;
    webview?: (prevent: () => void) => void;
    open?: (url: string) => void;
    settled?: (url: string) => void;
    key?: (input: WallKey, prevent: () => void) => void;
  } = {};
  const port: WallContentsPort = {
    onNavigate: (l) => {
      heard.navigate = l;
    },
    onAttachWebview: (l) => {
      heard.webview = l;
    },
    setWindowOpenHandler: (h) => {
      heard.open = h;
    },
    onSettled: (l) => {
      heard.settled = l;
    },
    onKey: (l) => {
      heard.key = l;
    },
  };
  const calls = { home: 0, close: 0 };
  guardWall(port, {
    origin: ORIGIN,
    platform,
    home: () => calls.home++,
    close: () => calls.close++,
  });
  return { heard, calls };
}

test("only the console's web host loads in the wall", () => {
  const { heard } = setup();
  let prevented = 0;
  heard.navigate?.(`${ORIGIN}/sign-in`, () => prevented++);
  assert.equal(prevented, 0);
  for (const url of ["https://evil.example/", "app://console/", "mailto:a@example.com"])
    heard.navigate?.(url, () => prevented++);
  assert.equal(prevented, 3);
});

test("no new window and no <webview>", () => {
  const { heard } = setup();
  assert.ok(heard.open, "the window-open handler is set (main always answers deny)");
  heard.open?.("https://evil.example/");
  let prevented = false;
  heard.webview?.(() => (prevented = true));
  assert.equal(prevented, true);
});

test("a page that is not the wall or the sign-in sends the wall home", () => {
  const { heard, calls } = setup();
  heard.settled?.(`${ORIGIN}/venue/wall`);
  heard.settled?.(`${ORIGIN}/sign-in`);
  assert.equal(calls.home, 0);
  heard.settled?.(`${ORIGIN}/academy/people`);
  assert.equal(calls.home, 1);
});

test("the closing chord closes the wall; any other key passes", () => {
  const { heard, calls } = setup("darwin");
  const base: WallKey = {
    type: "keyDown",
    key: "w",
    shift: true,
    control: false,
    meta: true,
    alt: false,
  };
  let prevented = 0;
  heard.key?.(base, () => prevented++);
  assert.equal(calls.close, 1);
  assert.equal(prevented, 1);
  heard.key?.({ ...base, key: "Escape", shift: false, meta: false }, () => prevented++);
  assert.equal(calls.close, 1);
  assert.equal(prevented, 1);
});
