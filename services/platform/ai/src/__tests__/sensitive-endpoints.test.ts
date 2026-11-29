import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Review F4: every endpoint whose request or response carries a prompt, typed text or an AI
 * output is `sensitive: true`, so Encore redacts its payloads (and headers) from traces. A source
 * check: the endpoint's options object must carry the flag.
 */

const services = join(__dirname, "../../../activity/src/module", "../../../activity/src/module");
const ENDPOINTS: [file: string, marker: string][] = [
  ["platform/ai/src/modules/ai/actions/api.ts", "async (req: GenerateRequest)"],
  ["platform/ai/src/modules/ai/actions/api.ts", 'path: "/ai/stream"'],
  ["insights/assistant/src/modules/capabilities/actions/run.ts", 'path: "/assistant/run"'],
  ["insights/assistant/src/modules/chat/actions/chat.ts", 'path: "/assistant/chat"'],
  ["insights/assistant/src/modules/capabilities/actions/api.ts", 'path: "/assistant/interest"'],
  ["insights/assistant/src/modules/capabilities/actions/api.ts", 'path: "/assistant/requests"'],
  ["insights/assistant/src/modules/drafts/actions/drafts.ts", 'path: "/assistant/drafts/:id"'],
  [
    "insights/assistant/src/modules/drafts/actions/drafts.ts",
    'path: "/assistant/drafts/:id/feedback"',
  ],
  ["insights/assistant/src/modules/connectors/actions/mcp.ts", 'path: "/assistant/mcp"'],
  ["coaching/studio/src/modules/ai/actions/ai.ts", 'path: "/studio/ai/proposals"'],
  ["platform/ai/src/modules/ai/actions/step.ts", 'path: "/ai/step"'],
  ["platform/ai/src/modules/ai/actions/step.ts", 'path: "/ai/step-once"'],
  [
    "insights/assistant/src/modules/threads/actions/threads.ts",
    'path: "/assistant/threads", sensitive',
  ],
  [
    "insights/assistant/src/modules/threads/actions/threads.ts",
    'method: "GET", path: "/assistant/threads/:id"',
  ],
  [
    "insights/assistant/src/modules/threads/actions/threads.ts",
    'method: "PATCH", path: "/assistant/threads/:id"',
  ],
];

/** The options object (`{ … }`) of the api(…) call that contains `marker`. */
function optionsAround(source: string, marker: string): string {
  const at = source.indexOf(marker);
  if (at < 0) throw new Error(`marker not found: ${marker}`);
  const open = source.lastIndexOf("api", at);
  const close = source.indexOf("}", source.lastIndexOf("{", at));
  return source.slice(open, Math.max(close, at) + 1);
}

describe("AI endpoints are sensitive (no payloads in traces)", () => {
  for (const [file, marker] of ENDPOINTS)
    it(`${file} ${marker}`, () => {
      const src = readFileSync(join(services, file), "utf8");
      expect(optionsAround(src, marker)).toContain("sensitive: true");
    });
});
