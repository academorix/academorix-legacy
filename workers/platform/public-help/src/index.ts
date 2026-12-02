/**
 * The public help Worker (ACA-2942 S4, ADR 0083 section 6 and the S4 addendum): signed-out answers
 * from public pages only, on Cloudflare AI Search and Claude through AI Gateway. Off unless
 * `ai.publicHelp`, `ai.publicHelp.turnstile` and `ai.widget.publicSearch` are all on in the flag
 * mirror (R2); `ai.publicHelp.turnstile` is off everywhere until Turnstile is live, so the
 * effective state is off. Requests: handler.ts. Counters: counters.ts. Config: wrangler.jsonc.
 */

import type { Env } from "./env.ts";
import { handle } from "./handler.ts";

export { PublicHelpCounters } from "./counters.ts";

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    return handle(request, {
      env,
      fetch: (input, init) => fetch(input, init),
      now: () => new Date(),
    });
  },
};
