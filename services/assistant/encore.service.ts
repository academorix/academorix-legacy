import { Service } from "encore.dev/service";

import { impersonationGuard } from "../lib/impersonation";
import { readOnlyGuard } from "../lib/read-only";
import { supportRecorder } from "./support-recorder";

/**
 * assistant — interest capture for the ✨ assistant before any engine exists: who asked, from
 * which page (route + record kind + id), what they typed, and the "tell me when it's live" list.
 * It never answers a prompt and never receives safeguarding or medical records. The engine's
 * home is `os/ai` when it is built; this service is product-agnostic demand capture.
 */
export default new Service("assistant", {
  middlewares: [readOnlyGuard, impersonationGuard(supportRecorder)],
});
