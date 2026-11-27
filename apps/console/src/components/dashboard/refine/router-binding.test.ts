/*
 * ACA-2381: the console runs React Router 8 (catalog) while @refinedev/react-router 2.0.4, the newest release, asks
 * for react-router ^7. The peer is widened in pnpm-workspace.yaml (`peerDependencyRules.allowedVersions`) on the
 * strength of this test: it pins the part of React Router the binding touches, so a React Router or Refine upgrade
 * that breaks the binding fails here instead of on a page. The console only uses the default export
 * (`routerProvider` in refine-provider.tsx: go / back / parse / Link).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test } from "node:test";

import { ResourceContext } from "@refinedev/core";
import routerProvider from "@refinedev/react-router";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as ReactRouter from "react-router";
import { MemoryRouter, Route, Routes } from "react-router";

const require = createRequire(import.meta.url);

function bindingSource(): string {
  const entry = require.resolve("@refinedev/react-router");
  return readFileSync(join(dirname(entry), "index.mjs"), "utf8");
}

test("every name the Refine binding imports from react-router exists in the installed version", () => {
  const src = bindingSource();
  const names = new Set<string>();
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"react-router"/g)) {
    for (const part of m[1]!.split(",")) {
      const name = part
        .trim()
        .split(/\s+as\s+/)[0]!
        .trim();
      if (name) names.add(name);
    }
  }
  assert.ok(names.has("useNavigate") && names.has("matchPath"), "binding imports were not found");
  const exports = ReactRouter as Record<string, unknown>;
  for (const name of names)
    assert.ok(exports[name] !== undefined, `react-router no longer exports ${name}`);
});

test("parse() reads route params, the matched resource route and the query string", () => {
  let parsed: ReturnType<ReturnType<NonNullable<typeof routerProvider.parse>>> | undefined;
  function Probe(): ReactElement {
    parsed = routerProvider.parse!()();
    return createElement("span", null, "ok");
  }
  renderToStaticMarkup(
    createElement(
      MemoryRouter,
      { initialEntries: ["/athletes/show/42?currentPage=2&pageSize=20"] },
      createElement(
        Routes,
        null,
        createElement(Route, { path: "/athletes/show/:id", element: createElement(Probe) }),
      ),
    ),
  );
  assert.ok(parsed, "the probe did not render");
  assert.equal(parsed.pathname, "/athletes/show/42");
  assert.equal(parsed.id, "42");
  assert.equal(parsed.params?.currentPage, 2);
  assert.equal(parsed.params?.pageSize, 20);
});

test("parse() falls back to matchPath on the resource's route when no <Route> supplies params", () => {
  let parsed: ReturnType<ReturnType<NonNullable<typeof routerProvider.parse>>> | undefined;
  function Probe(): ReactElement {
    parsed = routerProvider.parse!()();
    return createElement("span");
  }
  renderToStaticMarkup(
    createElement(
      ResourceContext.Provider,
      {
        value: { resources: [{ name: "athletes", list: "/athletes", show: "/athletes/show/:id" }] },
      },
      createElement(MemoryRouter, { initialEntries: ["/athletes/show/7"] }, createElement(Probe)),
    ),
  );
  assert.ok(parsed, "the probe did not render");
  assert.equal(parsed.resource?.name, "athletes");
  assert.equal(parsed.action, "show");
  assert.equal(parsed.id, "7");
});

test("Link renders an anchor to the target path", () => {
  const Link = routerProvider.Link!;
  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(Link, { to: "/athletes?current=1" }, "Athletes"),
    ),
  );
  assert.match(html, /<a[^>]*href="\/athletes\?current=1"[^>]*>Athletes<\/a>/);
});

test("go() and back() are hooks that hand back navigation functions", () => {
  let go: unknown;
  let back: unknown;
  function Probe(): ReactElement {
    go = routerProvider.go!();
    back = routerProvider.back!();
    return createElement("span");
  }
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Probe)));
  assert.equal(typeof go, "function");
  assert.equal(typeof back, "function");
  assert.equal(
    typeof (go as (c: { to: string; type: "path" }) => unknown)({ to: "/x", type: "path" }),
    "string",
  );
});
