-- identity: desktop sign-in for the Electron app (ACA-2854, the server half of ACA-1201). Every
-- code is bound at the mint to this environment's callback address (`academorix://auth/callback`
-- in production, `academorix-staging://auth/callback` elsewhere; desktop-sign-in-rule.ts), the one
-- the console page opens. An app that names its callback at the exchange (the Electron app always
-- does) must name this one, so another environment's app is refused. NULL only for a code minted
-- before this migration (codes live 60 seconds). Not personal data: one of two fixed strings.
ALTER TABLE desktop_sign_in_codes ADD COLUMN IF NOT EXISTS redirect_uri text NULL;
