import { Service } from "encore.dev/service";

/**
 * reports — attendance analytics and the report catalog (revenue, arrears, retention, coach
 * utilisation, occupancy, enrollment funnel) over read models built from the owners' events,
 * CSV export (audited), saved reports, and scheduled e-mail digests (a cron that emits
 * `report-digest-requested` for the notifications service).
 */
export default new Service("reports");
