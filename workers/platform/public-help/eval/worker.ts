/**
 * The retrieval eval's Worker entry (ADR 0083, S4 addendum A2), the `main` of eval/wrangler.jsonc.
 * Run only under `wrangler dev`; never deployed. The routes and limits are in eval/handler.ts.
 *
 * A Worker's main module may export ONLY handlers (a default ExportedHandler, or classes such as
 * Durable Objects): workerd refuses to boot one that exports a constant ("Incorrect type for map
 * entry 'MAX_TEXTS'", ACA-2942). Keep every other export in eval/handler.ts;
 * __tests__/entrypoints.test.ts enforces it.
 */

import { handleEval } from "./handler.ts";

export default { fetch: handleEval };
