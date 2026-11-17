import assert from "node:assert/strict";
import { test } from "node:test";

import { reportError, setErrorReporter } from "./error-reporting.ts";

test("reporting does nothing by default and hands the fault to a wired reporter", () => {
  const seen: unknown[] = [];
  assert.doesNotThrow(() => reportError(new Error("x"), { area: "route" }));
  setErrorReporter((error, context) => seen.push([error, context]));
  const error = new Error("y");
  reportError(error, { area: "app", staleChunk: true });
  assert.deepEqual(seen, [[error, { area: "app", staleChunk: true }]]);
  setErrorReporter(() => undefined);
});

test("a reporter that throws never becomes the next error of the page", () => {
  setErrorReporter(() => {
    throw new Error("sdk down");
  });
  assert.doesNotThrow(() => reportError(new Error("z"), { area: "section" }));
  setErrorReporter(() => undefined);
});
