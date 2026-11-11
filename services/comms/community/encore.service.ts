import { Service } from "encore.dev/service";

import { impersonationGuard } from "../../lib/impersonation";
import { retryAfterHeader } from "../../lib/rate-limit";
import { humanOnly, readOnlyGuard } from "../../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * community (spec 055) — the academy's members-only space: a feed (posts, status posts, shares
 * inside the academy), 24-hour stories, comments with one level of replies, emoji reactions,
 * follows, report / block / moderation, and live sessions behind a video-provider interface
 * (fake provider only). Children use it, so the safeguards are the design: nothing public or
 * cross-academy, a child in media only with photo consent, no private reply, under-18 posts
 * held for approval, DSL oversight with logged reads. Off unless the `community` module flag is
 * on for the academy; rules live in `@academorix/domain` (`community/`).
 */
export default new Service("community", {
  middlewares: [retryAfterHeader, humanOnly, readOnlyGuard, impersonationGuard(supportRecorder)],
});
