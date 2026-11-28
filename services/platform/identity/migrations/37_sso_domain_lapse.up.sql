-- Sign-in by realm, auth realm r4 (CTO ruling, 28 Nov 2026): when a lapsed single sign-on domain is
-- kept verified so no owner or admin is locked out (`lapsed_protected`, sso.ts recheckDomains), the
-- start of that lapse is kept: Ops gets a high alert once it has lasted 14 days. Cleared when the
-- domain is proved again or dropped. Never input; set only by the daily re-check.
ALTER TABLE sso_domains ADD COLUMN IF NOT EXISTS lapse_protected_at timestamptz NULL;
