/**
 * The platform flag behind passwordless sign-in to Ops (identity's operator-sign-in plugin and support's invite /
 * enrolment window). ON everywhere from day 1, a platform kill switch (ACA-1976); read per request through `config.platformCapabilityFlag`
 * by each service (the generated client belongs to the calling service, so the reader sits in each one).
 * Audit: handover/reports/operator-signin-audit-2026-11-17.md.
 */
export const OPERATOR_SIGN_IN_FLAG = "identity.operatorSignIn";
