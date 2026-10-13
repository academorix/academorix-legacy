-- calendar-sync: where the OAuth callback sends the browser back to. A named target from a
-- fixed allow-list (`app` = the mobile app's academorix:// scheme, `console` = the console's
-- Settings → Calendar page at the configured console origin), never a caller-supplied URL —
-- so the public callback can't be used as an open redirect.

ALTER TABLE calendar_oauth_states
  ADD COLUMN return_to text NOT NULL DEFAULT 'app'
  CHECK (return_to IN ('app', 'console'));
