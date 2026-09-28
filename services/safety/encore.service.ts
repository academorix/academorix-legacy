import { Service } from "encore.dev/service";

/**
 * safety — guardian safety & compliance: safe pickup (authorisations, one-time codes stored as
 * hashes, the gate decision), the live session timeline, the consent center, the "who viewed my
 * child's data" access log, restricted safeguarding cases (DSL rota only), staff credentials
 * (daily expiry cron + assignment blocking), ratio rules (with an internal check for
 * scheduling), graduated autonomy, incidents + return-to-play, and emergency broadcasts with a
 * roll-call. It also keeps the care read model (athletes, guardians, teams, staff) that
 * medical, messaging and documents read through its internal endpoints.
 */
export default new Service("safety");
