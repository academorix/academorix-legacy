import { Service } from "encore.dev/service";

/**
 * finance — expenses (four eyes, VAT reclaim), vendors and categories, pay profiles, pay runs
 * (delivered sessions → payslips), bank CSV / UAE WPS exports, and the P&L read from the one
 * ledger (commerce). Money postings go to commerce's ledger through its internal postLedger.
 */
export default new Service("finance");
