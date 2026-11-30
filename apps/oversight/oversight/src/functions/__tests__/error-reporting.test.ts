import assert from "node:assert/strict";
import { test } from "node:test";

import {
  installGlobalErrorReporting,
  reportError,
  setErrorReporter,
} from "../error-reporting.function.ts";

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

test("faults nobody caught reach the reporter, and a failed resource does not", () => {
  const handlers: Record<string, (event: { error?: unknown; reason?: unknown }) => void> = {};
  installGlobalErrorReporting({
    addEventListener: (type, listener) => {
      handlers[type] = listener;
    },
  });
  const seen: unknown[] = [];
  setErrorReporter((error, context) => seen.push([error, context]));
  const fault = new Error("outside react");
  handlers["error"]!({ error: fault });
  handlers["error"]!({}); // a script that could not load carries no error
  handlers["unhandledrejection"]!({ reason: "refused" });
  assert.deepEqual(seen, [
    [fault, { area: "app" }],
    ["refused", { area: "app" }],
  ]);
  setErrorReporter(() => undefined);
});
