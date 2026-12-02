import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/*
 * Review F4: every endpoint whose request or response carries a prompt, typed text or an AI
 * output is `sensitive: true`, so Encore redacts its payloads (and headers) from traces. A source
 * check: the endpoint's options object must carry the flag.
 */

const services = join(__dirname, "../../../..");
const ENDPOINTS: [file: string, marker: string][] = [
  ["platform/ai/src/modules/ai/actions/api.action.ts", "async (req: GenerateRequest)"],
  ["platform/ai/src/modules/ai/actions/api.action.ts", 'path: "/ai/stream"'],
  ["academorix/assistant/src/modules/capabilities/actions/run.action.ts", 'path: "/assistant/run"'],
  ["academorix/assistant/src/modules/chat/actions/chat.action.ts", 'path: "/assistant/chat"'],
  [
    "academorix/assistant/src/modules/capabilities/actions/api.action.ts",
    'path: "/assistant/interest"',
  ],
  [
    "academorix/assistant/src/modules/capabilities/actions/api.action.ts",
    'path: "/assistant/requests"',
  ],
  [
    "academorix/assistant/src/modules/drafts/actions/drafts.action.ts",
    'path: "/assistant/drafts/:id"',
  ],
  [
    "academorix/assistant/src/modules/drafts/actions/drafts.action.ts",
    'path: "/assistant/drafts/:id/feedback"',
  ],
  ["academorix/assistant/src/modules/ai_consent/functions/mcp/legacy.ts", 'path: "/assistant/mcp"'],
  ["academorix/assistant/src/modules/ai_consent/functions/mcp/endpoint.ts", 'path: "/mcp"'],
  ["studio/studio/src/modules/ai/actions/ai.action.ts", 'path: "/studio/ai/proposals"'],
  ["platform/ai/src/modules/ai/actions/step.action.ts", 'path: "/ai/step"'],
  ["platform/ai/src/modules/ai/actions/step.action.ts", 'path: "/ai/step-once"'],
  [
    "academorix/assistant/src/modules/threads/actions/threads.action.ts",
    'path: "/assistant/threads", sensitive',
  ],
  [
    "academorix/assistant/src/modules/threads/actions/threads.action.ts",
    'method: "GET", path: "/assistant/threads/:id"',
  ],
  [
    "academorix/assistant/src/modules/threads/actions/threads.action.ts",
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
