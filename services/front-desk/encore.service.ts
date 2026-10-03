import { Service } from "encore.dev/service";

import { readOnlyGuard } from "../lib/read-only";

/**
 * frontdesk — the reception board (arrivals per session; the desk records Arrived / Checked
 * in only), walk-in lookup, the visitor log (redacted 30 days after sign-out), day passes sold
 * as commerce orders, and the approvals inbox (a read model; decisions call the owner).
 */
export default new Service("frontdesk", { middlewares: [readOnlyGuard] });
