import { Service } from "encore.dev/service";

/**
 * documents — the document review queue (over people's records, which people owns), reject
 * (through people), file slots (through the files service), the daily expiry-reminder cron, the
 * versioned template library and e-signature requests with immutable signature records.
 */
export default new Service("documents");
