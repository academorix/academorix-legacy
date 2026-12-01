import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";

import {
  applyThemeColour,
  NIGHT_THEME_COLOUR,
  registerWorker,
  themeColourOf,
  workerUrl,
} from "../pwa.function.ts";

// The worker's own rules, loaded from the file the browser gets (`public/sw.js`), in a sandbox with no
// `self`: only its pure functions are exported.
const source = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
const sandbox: { module: { exports: Record<string, unknown> }; URL: typeof URL } = {
  module: { exports: {} },
  URL,
};
runInNewContext(source, sandbox);
const sw = sandbox.module.exports as {
  cacheName: (v: string) => string;
  routeOf: (r: { method: string; mode?: string; url: string }, origin: string) => string;
  assetsOf: (html: string) => string[];
  keepable: (r: { status: number; redirected: boolean } | null) => boolean;
};
const ORIGIN = "https://oversight.nysa.example";
const route = (url: string, extra: { method?: string; mode?: string } = {}) =>
  sw.routeOf({ method: "GET", url: `${ORIGIN}${url}`, ...extra }, ORIGIN);

test("the worker never touches an API answer, a sign-in address, a write or another host", () => {
  assert.equal(route("/api/oversight/home"), "network");
  assert.equal(route("/api"), "network");
  assert.equal(route("/auth/callback?code=1&state=2", { mode: "navigate" }), "network");
  assert.equal(route("/inspector", { method: "POST", mode: "navigate" }), "network");
  assert.equal(
    sw.routeOf({ method: "GET", url: "https://objects.example/f/1.jpg" }, ORIGIN),
    "network",
  );
});

test("a signed link or a secret in the query is never kept, even from this host", () => {
  assert.equal(route("/assets/a.js?X-Amz-Signature=abc"), "network");
  assert.equal(route("/icons/icon-192.png?token=1"), "network");
  assert.equal(route("/request-access/invitation?code=abc", { mode: "navigate" }), "network");
});

test("a page is the shell, a hashed file is cache-first, a font or icon is stale-while-revalidate", () => {
  assert.equal(route("/inspector/visits/v1", { mode: "navigate" }), "shell");
  assert.equal(route("/assets/index-abc123.js"), "asset");
  assert.equal(route("/fonts/kit-arabic.css"), "static");
  assert.equal(route("/icons/icon-512.png"), "static");
  assert.equal(route("/crests/nysa-crest-light.svg"), "static");
  assert.equal(route("/manifest.webmanifest"), "static");
  assert.equal(route("/something-else.json"), "network");
});

test("the worker's own file and the build file are always asked of the network", () => {
  assert.equal(route("/sw.js?v=abc"), "network");
  assert.equal(route("/build.json"), "network");
});

test("a build has its own cache name, and the shell names its files", () => {
  assert.equal(sw.cacheName("b1"), "oversight-b1");
  // `Array.from`: the worker's arrays belong to the sandbox's realm, the comparison is by prototype too.
  assert.deepEqual(
    Array.from(
      sw.assetsOf(
        '<script type="module" src="/assets/index-1.js"></script><link href="/assets/index-2.css" rel="stylesheet"><link rel="icon" href="/favicon.svg">',
      ),
    ),
    ["/assets/index-1.js", "/assets/index-2.css"],
  );
  assert.equal(sw.keepable({ status: 200, redirected: false }), true);
  assert.equal(sw.keepable({ status: 200, redirected: true }), false);
  assert.equal(sw.keepable({ status: 404, redirected: false }), false);
  assert.equal(sw.keepable(null), false);
});

test("the worker is registered only by a production build in a secure browser, and a refusal is not an error", async () => {
  const calls: string[] = [];
  const navigator = {
    serviceWorker: {
      register: async (url: string) => {
        calls.push(url);
        return {} as never;
      },
    },
  } as unknown as Pick<Navigator, "serviceWorker">;
  assert.equal(
    await registerWorker({ production: false, buildId: "b", navigator, secure: true }),
    false,
  );
  assert.equal(
    await registerWorker({ production: true, buildId: "b", navigator, secure: false }),
    false,
  );
  assert.equal(
    await registerWorker({ production: true, buildId: "b", navigator: {}, secure: true }),
    false,
  );
  assert.deepEqual(calls, []);
  assert.equal(
    await registerWorker({ production: true, buildId: "b 1", navigator, secure: true }),
    true,
  );
  assert.deepEqual(calls, ["/sw.js?v=b%201"]);
  const refusing = {
    serviceWorker: {
      register: async () => {
        throw new Error("no");
      },
    },
  } as unknown as Pick<Navigator, "serviceWorker">;
  assert.equal(
    await registerWorker({ production: true, buildId: "b", navigator: refusing, secure: true }),
    false,
  );
  assert.equal(workerUrl(""), "/sw.js?v=dev");
});

test("the browser's bar takes the authority's accent only when it is a colour", () => {
  assert.equal(themeColourOf("#B5FF56"), "#b5ff56");
  assert.equal(themeColourOf("red"), null);
  assert.equal(themeColourOf(undefined), null);
  const attributes = new Map<string, string>();
  const doc = {
    querySelector: () => ({ setAttribute: (k: string, v: string) => attributes.set(k, v) }),
  } as unknown as Pick<Document, "querySelector">;
  applyThemeColour(doc, "#112233");
  assert.equal(attributes.get("content"), "#112233");
  applyThemeColour(doc, null);
  assert.equal(attributes.get("content"), NIGHT_THEME_COLOUR);
});

test("the static files carry the same dark as the constant the code names", () => {
  const manifest = JSON.parse(
    readFileSync(new URL("../../../public/manifest.webmanifest", import.meta.url), "utf8"),
  ) as { theme_color: string; background_color: string };
  const page = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");
  assert.equal(manifest.theme_color, NIGHT_THEME_COLOUR);
  assert.equal(manifest.background_color, NIGHT_THEME_COLOUR);
  assert.match(page, new RegExp(`<meta name="theme-color" content="${NIGHT_THEME_COLOUR}"`));
});
