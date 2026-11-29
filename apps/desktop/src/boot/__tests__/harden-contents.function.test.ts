// Academorix file contract:
// Purpose: every page's guards: navigation through classify-link, no new window ever, <webview> prevented.
// Boundary: tests over a fake contents port.
// Runtime: node --test.
// Governing contract: boot/harden-contents.function.ts; ADR 0251.

import assert from "node:assert/strict";
import { test } from "node:test";

import { PRODUCTION_SCHEME } from "../../constants/origin.constant.ts";
import { consoleApexes } from "../../functions/classify-link.function.ts";
import { guardContents, type ContentsPort } from "../harden-contents.function.ts";

function harness() {
  const log: string[] = [];
  let navigate: ((url: string, prevent: () => void) => void) | null = null;
  let open: ((url: string) => void) | null = null;
  let attach: ((prevent: () => void) => void) | null = null;
  const port: ContentsPort = {
    onNavigate: (l) => {
      navigate = l;
    },
    onAttachWebview: (l) => {
      attach = l;
    },
    setWindowOpenHandler: (h) => {
      open = h;
    },
  };
  guardContents(port, {
    rules: { scheme: PRODUCTION_SCHEME, apexes: consoleApexes(null) },
    openExternal: (url) => log.push(`external:${url}`),
    route: (path) => log.push(`route:${path}`),
  });
  const nav = (url: string) => {
    let prevented = false;
    navigate?.(url, () => {
      prevented = true;
    });
    return prevented;
  };
  return {
    log,
    nav,
    open: (url: string) => open?.(url),
    attach: () => {
      let prevented = false;
      attach?.(() => {
        prevented = true;
      });
      return prevented;
    },
  };
}

test("the app's own pages load; console links route in-app; the web opens outside; the rest is dropped", () => {
  const h = harness();
  assert.equal(h.nav("app://console/people"), false);
  assert.equal(h.nav("https://console.academorix.com/teams"), true);
  assert.equal(h.nav("https://academorix.com/pricing"), true);
  assert.equal(h.nav("file:///etc/passwd"), true);
  assert.equal(h.nav("javascript:alert(1)"), true);
  assert.deepEqual(h.log, ["route:/teams", "external:https://academorix.com/pricing"]);
});

test("a new window is never opened: links are routed or opened outside", () => {
  const h = harness();
  h.open("https://console.academorix.com/finance");
  h.open("https://stripe.com/");
  h.open("app://console/other");
  h.open("file:///etc/passwd");
  assert.deepEqual(h.log, ["route:/finance", "external:https://stripe.com/"]);
});

test("a <webview> is never attached", () => {
  assert.equal(harness().attach(), true);
});
