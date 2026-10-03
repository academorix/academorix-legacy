import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * audit — the append-only, hash-chained audit log. Other services publish
 * `audit.recorded` (v1, events.ts); this service seals each event onto its tenant's chain.
 */
export default new Service("audit", { middlewares: [readOnlyGuard] });
